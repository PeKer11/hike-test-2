"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AttractionCategory, Coordinates } from "@/lib/types";
import { isAffirm, isDecline } from "@/lib/walk/chat/affirm";
import { asksWhatRemembered, MEMORY_COPY, type ProposedMemory } from "@/lib/preferences/memory-proposal";
import { durationOnlyFromText, headingBackNow, keepSameFromText, loopFromText, noRetraceFromText } from "@/lib/walk/chat/constraints";
import { estimatePreview, proposalLines, type ProposalPreview } from "@/lib/walk/chat/proposal";
import { CHAT_COPY, noMatchText } from "@/lib/walk/chat/chat-copy";
import { requestedAddCount } from "@/lib/walk/chat/count";
import { isExploreRequest } from "@/lib/walk/chat/explore";
import { parseIntent, radiusFromText, type ParsedIntent } from "@/lib/walk/chat/intent";
import {
  CHAT_HELP_TEXT,
  plannerHandoff,
  resolveChat,
  type ChatAction,
  type ChatContext,
  type ChatLang,
  type ProposalRoute,
} from "@/lib/walk/chat/reply";

export const MAX_CHAT_LLM_PER_WALK = 15;
export const CHAT_REQUEST_TIMEOUT_MS = 10_000;
const FREE_CHAT_TIMEOUT_MS = 30_000;
const MAX_MESSAGES = 200;
const STORE_PREFIX = "traike-walk-chat:";

const isMemoryCard = (m: { actions: ChatAction[] }) => m.actions.some((a) => a.kind === "memory");
/** New route buttons make older ones stale. A memory card is its own thing: it neither stales a card nor goes stale. */
const stales = (actions: ChatAction[], older: ChatMessage) => actions.length > 0 && !isMemoryCard({ actions }) && older.actions.length > 0 && !isMemoryCard(older) && !older.used;

/** The walk's conversation from this tab's session (a reload or a discarded tab mid-walk); cards that were open come back closed. */
function readStored(walkKey: string): ChatMessage[] {
  try {
    const raw = sessionStorage.getItem(STORE_PREFIX + walkKey);
    const list = raw ? (JSON.parse(raw) as ChatMessage[]) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((m) => m && typeof m.id === "number" && (m.role === "user" || m.role === "app") && typeof m.text === "string" && Array.isArray(m.actions))
      .slice(-MAX_MESSAGES)
      // Its route preview was in flight and is gone: an open card cannot be approved after a reload.
      .map((m) => {
        // A memory card needs no route. One whose save was in flight is offered again: its answer is unknown, and a
        // second tap writes the same thing.
        if (isMemoryCard(m)) return !m.used || m.outcome === "pending" ? { ...m, used: false, outcome: undefined } : m;
        return m.actions.length && !m.used ? { ...m, superseded: true, preview: undefined } : m.outcome === "pending" ? { ...m, outcome: undefined } : m;
      });
  } catch {
    return [];
  }
}
const MAX_TEXT = 200;
/** How long a card waits for its real route before it shows a rough estimate. */
export const PREVIEW_TIMEOUT_MS = 6_000;
/** A card fitted to a time may need three routes. */
export const FIT_PREVIEW_TIMEOUT_MS = 20_000;

type ProposalAction = Extract<ChatAction, { kind: "proposal" }>;
// "take me to X" is a command, not a question: a single detour offer runs without another tap.
const GO_WORDS = /take (me|us)|bring (me|us)|go to|lead (me|us)|קח|תיקח|קחו|תקח|נלך|לך |סע |תוביל|הובל/i;

export interface ChatMessage {
  id: number;
  role: "user" | "app";
  text: string;
  actions: ChatAction[];
  /** True once the walker tapped one of the actions; the buttons are then gone. */
  used: boolean;
  /** A newer reply brought its own buttons: these ones are stale and are hidden. */
  superseded?: boolean;
  /** The walker said no to the proposal: it is closed and nothing ran. */
  declined?: boolean;
  /** The numbers under a proposal card; set by the planner's dry-run, absent for plain replies. */
  preview?: ProposalPreview;
  /** What became of an approved proposal: still building, built, or not. */
  outcome?: "pending" | "applied" | "failed";
  /** With the outcome: the new walk's numbers, or why nothing changed. */
  note?: string;
}

/** A keyword reply with exactly one route change (skip one stop, head back) is the same card the model's proposals are. */
function cardFor(actions: ChatAction[], stops: ChatContext["stops"], key: string): ProposalAction | null {
  const only = actions.length === 1 ? actions[0] : null;
  if (only?.kind === "drop") {
    const stop = stops.find((x) => x.id === only.stopId);
    return stop ? { kind: "proposal", key, adds: [], dropStopIds: [stop.id], dropNames: [stop.name], headBack: false, label: "" } : null;
  }
  if (only?.kind === "head-back") return { kind: "proposal", key, adds: [], dropStopIds: [], dropNames: [], headBack: true, label: "" };
  return null;
}

/** The walker's words ask to be taken back, not for a loop: no loop word, and either "now / tired…" or a way-home phrase. */
const asksToHeadBack = (text: string) => loopFromText(text, { walking: true }) === null && (headingBackNow(text) || parseIntent(text, []).intent === "head-back");

/**
 * A loop, "the same places as before" or "no street twice", in the walker's words (read on the device, so a model that
 * misreads them cannot lose them) or in the model's card: the card re-walks the walk's own stops, never new ones.
 */
function routeFor(text: string, ctx: ChatContext, model?: { loop?: boolean; sameStops?: boolean }): ProposalRoute | null {
  const said = loopFromText(text, { walking: true });
  // "Not the same street there and back" alone changes how the stops ahead are walked, not where the walk ends.
  const noRetrace = noRetraceFromText(text);
  const loop = said === true || (model?.loop === true && !asksToHeadBack(text));
  const same = keepSameFromText(text) || model?.sameStops === true;
  if (!loop && !same && !(noRetrace && ctx.stops.length > 0)) return null;
  const stops = same && ctx.plan ? ctx.plan.sameStops : ctx.stops;
  return { stopIds: stops.map((s) => s.id), names: stops.map((s) => s.name), loop: said !== false && (loop || ctx.plan?.wire.loop === true), same };
}

/** The card for a route change; with no stops left and nothing to add, a loop is the way back to the start. */
function routeCard(key: string, route: ProposalRoute, adds: ProposalAction["adds"], drops: ChatContext["stops"]): ProposalAction {
  const left = route.stopIds.filter((id) => !drops.some((d) => d.id === id));
  if (left.length === 0 && adds.length === 0) return { kind: "proposal", key, adds: [], dropStopIds: [], dropNames: [], headBack: true, label: "" };
  return { kind: "proposal", key, adds, dropStopIds: drops.map((d) => d.id), dropNames: drops.map((d) => d.name), headBack: false, label: "", route };
}

const EXCLUDED_ACK = { he: "הבנתי, בלי מקומות כאלה.", en: "Got it, none of those." } as const;

export interface WalkChatDeps {
  lang: ChatLang;
  isSignedIn: boolean;
  /** Stops ahead, nearby amenities and position, read at send time. Null when no walk is on. */
  getContext: () => ChatContext | null;
  /**
   * Runs a tapped action (the planner owns what each one does). A proposal may answer "busy" (an update is
   * running: the card stays open) or "recheck" (the route changed since the numbers: show new ones, ask again).
   */
  onAction: (action: ChatAction) => void | "busy" | "recheck";
  /**
   * Dry-run route for a proposal card: resolves with the card's numbers, rejects when no route could be built.
   * `soFar`: a card that already holds while better routes are still being asked for.
   */
  previewProposal?: (action: ProposalAction, signal: AbortSignal, soFar: (preview: ProposalPreview) => void) => Promise<ProposalPreview>;
  /** The walker's words, as sent (the planner reads hard constraints from them). */
  onWalkerText?: (text: string) => void;
  /** Try the free-form model chat first (the server decides who may); falls back to keywords. */
  freeChat?: boolean;
  doFetch?: typeof fetch;
  /** The walk this conversation belongs to (its start time): kept in sessionStorage under it, so a reload keeps the chat. */
  walkKey?: string | null;
}

export interface WalkChat {
  messages: ChatMessage[];
  pending: boolean;
  llmUsed: number;
  send: (text: string) => void;
  /** Bumps each time something outside asks for the chat box to open. */
  openTick: number;
  open: () => void;
  /** Open the chat box and send `text` as the walker's first words. */
  openWith: (text: string) => void;
  runAction: (messageId: number, actionIndex: number) => "started" | "busy" | "recheck" | "noop";
  /** Close a proposal with no change (the card's No, or a typed no). */
  decline: (messageId: number) => void;
  /** A card over the walker's stated time: offer the same change with its suggested stop dropped (a new card). */
  repair: (messageId: number) => void;
  /** The planner's answer on an approved proposal, once its build is over. */
  settle: (key: string, result: { ok: boolean; note?: string }) => void;
  /** A card over the walker's stated time, or retracing a street: approve it anyway (the walker drops that limit). */
  approveOver: (messageId: number) => void;
  /** Measures an open card again, after a check that did not finish. */
  retryPreview: (messageId: number) => void;
  /** Clear the conversation and the per-walk question count (call when a walk ends). */
  reset: () => void;
  /** One add-stop card for a place picked outside the chat (What's around): Approve / No, nothing changes before. */
  propose: (place: { name: string; coordinates: Coordinates; category?: AttractionCategory; placeId?: string }) => void;
}

/**
 * The in-walk chat. Keyword commands are answered on the device; only an
 * unrecognised sentence from a signed-in walker goes to /api/walk-chat, and
 * that request carries the typed words and the remaining stop names only.
 * Every outcome ends in a visible reply.
 */
export function useWalkChat(deps: WalkChatDeps): WalkChat {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const walkKey = deps.walkKey ?? null;
  const [messages, setMessages] = useState<ChatMessage[]>(() => (walkKey ? readStored(walkKey) : []));
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  const restoredKey = useRef(walkKey);
  const keyRef = useRef(walkKey);
  keyRef.current = walkKey;
  const usedIds = useRef(new Set<number>());
  // The "On it…" reply of the last typed yes: while it is the newest reply, another yes is a no-op.
  const affirmReplyId = useRef<number | null>(null);
  const [pending, setPending] = useState(false);
  const [llmUsed, setLlmUsed] = useState(0);
  const llmUsedRef = useRef(0);
  const nextId = useRef(messages.reduce((max, m) => Math.max(max, m.id), 0) + 1);

  // A walk that starts (or resumes) after the chat was mounted: bring back what this tab already said in it.
  useEffect(() => {
    if (!walkKey || restoredKey.current === walkKey) return;
    restoredKey.current = walkKey;
    const stored = readStored(walkKey);
    if (!stored.length) return;
    nextId.current = Math.max(nextId.current, stored.reduce((max, m) => Math.max(max, m.id), 0) + 1);
    setMessages((cur) => (cur.length ? cur : stored));
  }, [walkKey]);
  useEffect(() => {
    if (!walkKey || messages.length === 0) return;
    try {
      sessionStorage.setItem(STORE_PREFIX + walkKey, JSON.stringify(messages));
    } catch {
      // Storage full or blocked: the chat still works, it just does not survive a reload.
    }
  }, [walkKey, messages]);
  const freeChatOff = useRef(false);
  const [openTick, setOpenTick] = useState(0);
  const requestId = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const previewRef = useRef<{ controller: AbortController; messageId: number } | null>(null);

  const setPreview = useCallback((id: number, preview: ProposalPreview | undefined) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, preview } : m)));
  }, []);

  // One card is live at a time: starting a preview for it ends the one for any older card.
  const startPreview = useCallback(
    (messageId: number, action: ProposalAction) => {
      const preview = depsRef.current.previewProposal;
      if (!preview) return;
      previewRef.current?.controller.abort();
      const controller = new AbortController();
      const mine = { controller, messageId };
      previewRef.current = mine;
      let settled = false;
      const settle = (value: ProposalPreview | undefined) => {
        if (settled || previewRef.current !== mine) return;
        settled = true;
        clearTimeout(timer);
        setPreview(messageId, value);
      };
      const timeoutMs = action.fitMinutes !== undefined ? FIT_PREVIEW_TIMEOUT_MS : PREVIEW_TIMEOUT_MS;
      let best: ProposalPreview | null = null;
      const timer = setTimeout(() => {
        // No route in time: a rough figure beats a card that never opens.
        const t = depsRef.current.getContext()?.timing;
        const rough = estimatePreview({
          addDistancesM: action.adds.map((a) => a.distM ?? 0),
          dropCount: action.dropStopIds.length,
          plannedMinPerKm: t?.plannedKmh ? 60 / t.plannedKmh : 12,
          nowMs: Date.now(),
          remainingMin: t?.remainingMin ?? null,
          allowedRemainingMin: t ? t.availableMin - t.elapsedMin : null,
        });
        const live = !settled && previewRef.current === mine;
        // A card fitted to a time is only its route: the best one so far, or nothing to approve.
        settle(best ?? (action.fitMinutes !== undefined ? { status: "failed", uncalculated: true } : (rough ?? undefined)));
        if (live) controller.abort();
      }, timeoutMs);
      setPreview(messageId, { status: "computing" });
      preview(action, controller.signal, (value) => (best = value)).then(
        (value) => settle(value),
        () => settle({ status: "failed" }),
      );
    },
    [setPreview],
  );

  const push = useCallback((role: ChatMessage["role"], text: string, actions: ChatAction[] = []) => {
    const id = nextId.current++;
    setMessages((prev) =>
      [...prev.map((m) => (stales(actions, m) ? { ...m, superseded: true } : m)), { id, role, text, actions, used: false }].slice(-MAX_MESSAGES),
    );
    return id;
  }, []);

  const replace = useCallback((id: number, text: string, actions: ChatAction[] = []) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, text, actions } : stales(actions, m) ? { ...m, superseded: true } : m)),
    );
  }, []);

  const runAction = useCallback(
    (messageId: number, actionIndex: number): "started" | "busy" | "recheck" | "noop" => {
      const message = messagesRef.current.find((m) => m.id === messageId);
      const action = message?.actions[actionIndex];
      if (!message || message.used || !action || usedIds.current.has(messageId)) return "noop";
      // A memory card is the chat's own: the tap is the walker's consent to this one write, and the line says what happened.
      if (action.kind === "memory") {
        usedIds.current.add(messageId);
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, used: true, outcome: "pending" } : m)));
        const mcopy = MEMORY_COPY[depsRef.current.lang];
        const m = action.memory;
        const body = m.kind === "fact" ? { kind: "fact", text: m.text, ...(m.replaces ? { replaces: m.replaces } : {}) } : { kind: "walked", source: m.source, placeRef: m.placeRef, ...(m.source === "google" ? {} : { label: m.text }), ...(m.walkedOn ? { walkedOn: m.walkedOn } : {}), origin: "chat" };
        void (depsRef.current.doFetch ?? fetch)("/api/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
          .then((res) => (res.ok ? { outcome: "applied" as const } : { outcome: "failed" as const, note: res.status === 403 ? mcopy.needConsent : undefined }))
          .catch(() => ({ outcome: "failed" as const, note: undefined }))
          .then((r) => setMessages((prev) => prev.map((x) => (x.id === messageId ? { ...x, outcome: r.outcome, note: r.note } : x))));
        return "started";
      }
      // A card that breaks what the walker asked for has no Approve: only its own two ways out (repair, approveOver).
      if (action.kind === "proposal" && message.preview?.status === "violates") return "noop";
      if (action.kind === "proposal" && action.fitMinutes !== undefined && message.preview?.status !== "ready") return "noop";
      usedIds.current.add(messageId);
      // "pending" first: the planner may settle the card before onAction returns.
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, used: true, outcome: "pending" } : m)));
      const result = depsRef.current.onAction(action);
      if (result === "busy" || result === "recheck") {
        // Nothing started: the card stays open for another tap.
        usedIds.current.delete(messageId);
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, used: false, outcome: undefined } : m)));
        if (result === "recheck" && action.kind === "proposal") startPreview(messageId, action);
        return result;
      }
      return "started";
    },
    [startPreview],
  );

  const decline = useCallback((messageId: number) => {
    const message = messagesRef.current.find((m) => m.id === messageId);
    if (!message || message.used || usedIds.current.has(messageId)) return;
    usedIds.current.add(messageId);
    if (previewRef.current?.messageId === messageId) previewRef.current.controller.abort();
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, used: true, declined: true } : m)));
  }, []);

  const repair = useCallback(
    (messageId: number) => {
      const message = messagesRef.current.find((m) => m.id === messageId);
      const action = message?.actions.find((a) => a.kind === "proposal");
      const fix = message?.preview?.status === "violates" ? message.preview.repair : undefined;
      if (!message || message.used || action?.kind !== "proposal" || !fix) return;
      const id = nextId.current;
      const next: ProposalAction = { ...action, key: String(id), dropStopIds: [...action.dropStopIds, fix.id], dropNames: [...action.dropNames, fix.name] };
      push("app", "", [next]);
      startPreview(id, next);
    },
    [push, startPreview],
  );

  const approveOver = useCallback(
    (messageId: number) => {
      const message = messagesRef.current.find((m) => m.id === messageId);
      const action = message?.actions.find((a) => a.kind === "proposal");
      if (!message || message.used || usedIds.current.has(messageId) || action?.kind !== "proposal") return;
      usedIds.current.add(messageId);
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, used: true, outcome: "pending" } : m)));
      // Only what this card broke is given up.
      const violations = message.preview?.status === "violates" ? message.preview.violations : [];
      const retrace = violations.some((v) => v.kind === "retrace");
      const overTime = violations.length === 0 || violations.some((v) => v.kind === "budget");
      const result = depsRef.current.onAction({ ...action, ...(overTime ? { relaxBudget: true } : {}), ...(retrace ? { relaxNoRepeat: true } : {}) });
      if (result === "busy" || result === "recheck") {
        usedIds.current.delete(messageId);
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, used: false, outcome: undefined } : m)));
        if (result === "recheck") startPreview(messageId, action);
      }
    },
    [startPreview],
  );

  const retryPreview = useCallback(
    (messageId: number) => {
      const message = messagesRef.current.find((m) => m.id === messageId);
      const action = message?.actions.find((a) => a.kind === "proposal");
      if (!message || message.used || usedIds.current.has(messageId) || action?.kind !== "proposal") return;
      startPreview(messageId, action);
    },
    [startPreview],
  );

  const settle = useCallback((key: string, result: { ok: boolean; note?: string }) => {
    setMessages((prev) =>
      prev.map((m) => (m.actions.some((a) => a.kind === "proposal" && a.key === key) && m.used && !m.declined ? { ...m, outcome: result.ok ? "applied" : "failed", note: result.note } : m)),
    );
  }, []);

  const autoRun = (id: number, text: string, actions: ChatAction[]) => {
    if (actions.length !== 1 || actions[0].kind !== "detour" || !GO_WORDS.test(text)) return;
    usedIds.current.add(id);
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, used: true } : m)));
    depsRef.current.onAction(actions[0]);
  };

  /** One public toilet from Google for this tap; `none` is what to say when there is none or the search cannot run. */
  const searchToilet = useCallback(
    (ctx: ChatContext, none: string) => {
      const { lang, doFetch } = depsRef.current;
      const id = push("app", CHAT_COPY[lang].thinking);
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), CHAT_REQUEST_TIMEOUT_MS);
      void (async () => {
        try {
          const res = await (doFetch ?? fetch)("/api/walk-toilets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ position: ctx.position }), signal: abort.signal });
          const data = res.ok ? ((await res.json().catch(() => null)) as { toilet?: { id: string; name: string; coordinates: Coordinates } | null } | null) : null;
          if (!data?.toilet) return replace(id, none);
          const item = { id: data.toilet.id, kind: "toilets" as const, name: data.toilet.name, coordinates: data.toilet.coordinates };
          const reply = resolveChat({ intent: "find", amenity: "toilets" }, { ...ctx, amenities: [item] }, lang);
          replace(id, reply.text, reply.actions);
        } catch {
          replace(id, none);
        } finally {
          clearTimeout(timer);
        }
      })();
    },
    [push, replace],
  );

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim().slice(0, MAX_TEXT);
      if (!text) return;
      const { lang, isSignedIn, getContext, doFetch, freeChat } = depsRef.current;
      const copy = CHAT_COPY[lang];
      push("user", text);
      // "What do you remember about me?" is answered on the device, never by a model.
      if (asksWhatRemembered(text)) {
        push("app", MEMORY_COPY[lang].whatRemembered);
        return;
      }
      depsRef.current.onWalkerText?.(text);

      const ctx = getContext();
      if (!ctx) {
        push("app", copy.noWalk);
        return;
      }
      // A typed "yes" confirms the proposal in the newest app reply, on the device, with no model call.
      // Only the newest reply counts (an older proposal is not what "ok" answers), and a reply still
      // being fetched is newest too, so nothing older runs while it is pending.
      if (isDecline(text)) {
        const newest = [...messagesRef.current].reverse().find((m) => m.role === "app");
        if (newest && !newest.used && !newest.superseded && !usedIds.current.has(newest.id) && newest.actions.length > 0) {
          decline(newest.id);
          return;
        }
      }
      if (isAffirm(text)) {
        const newest = [...messagesRef.current].reverse().find((m) => m.role === "app");
        // A yes to a card that breaks the walker's own limits approves nothing: the card's buttons say what can.
        if (newest && !newest.used && !newest.superseded && newest.preview?.status === "violates") {
          push("app", lang === "he" ? "בחרו באחת האפשרויות בכרטיס." : "Pick one of the options on the card.");
          return;
        }
        const unfitted = newest && !newest.used && newest.actions.some((a) => a.kind === "proposal" && a.fitMinutes !== undefined) && newest.preview?.status !== "ready" ? newest : null;
        if (unfitted) {
          const proposal = unfitted.actions.find((a) => a.kind === "proposal");
          const lines = proposal?.kind === "proposal" ? proposalLines(proposal, unfitted.preview, lang) : null;
          push("app", lines?.line2 ?? lines?.line1 ?? "");
          return;
        }
        if (newest && newest.id === affirmReplyId.current) {
          // A second yes while (or just after) the first one ran: nothing to do, and no model turn.
          affirmReplyId.current = push("app", lang === "he" ? "כבר על זה" : "Already on it");
          return;
        }
        if (newest && !newest.used && !newest.superseded && !usedIds.current.has(newest.id) && newest.actions.length > 0) {
          const index = newest.actions.length === 1 ? 0 : -1;
          if (index >= 0) {
            const onIt = push("app", lang === "he" ? "מטפלים בזה…" : "On it…");
            affirmReplyId.current = onIt;
            if (runAction(newest.id, index) === "busy") {
              // Not started (an update is running): the card is still open, so "yes" must work again.
              setMessages((prev) => prev.filter((m) => m.id !== onIt));
              affirmReplyId.current = null;
            }
            return;
          }
        }
      }
      // Only a time ("I need half an hour"): the walk's own stops, re-timed on the device. No model call.
      const fitMinutes = durationOnlyFromText(text);
      if (fitMinutes !== null && ctx.stops.length > 0 && depsRef.current.previewProposal) {
        const loop = loopFromText(text, { walking: true });
        const same = keepSameFromText(text);
        const stops = same && ctx.plan ? ctx.plan.sameStops : ctx.stops;
        const card: ProposalAction = {
          kind: "proposal", key: String(nextId.current), adds: [], dropStopIds: [], dropNames: [], headBack: false, label: "", fitMinutes,
          route: { stopIds: stops.map((s) => s.id), names: stops.map((s) => s.name), loop: loop ?? ctx.plan?.wire.loop === true, same },
        };
        startPreview(push("app", "", [card]), card);
        return;
      }

      const legacy = (modelDown = false) => {
      const route = routeFor(text, ctx);
      if (route) {
        const card = routeCard(String(nextId.current), route, [], []);
        const id = push("app", "", [card]);
        if (!card.headBack) startPreview(id, card);
        return;
      }
      const parsed = parseIntent(text, ctx.stops);
      if (parsed.intent !== "unknown") {
        const reply = resolveChat(parsed, ctx, lang);
        // The map data on the phone shows no toilet nearby: one search for a public one, then the same answer shape.
        if (parsed.intent === "find" && parsed.amenity === "toilets" && reply.actions.length === 0 && isSignedIn) {
          searchToilet(ctx, reply.text);
          return;
        }
        const radius = radiusFromText(text);
        const actions = radius ? reply.actions.map((a) => (a.kind === "add-stop" ? { ...a, radiusM: radius } : a)) : reply.actions;
        const card = cardFor(actions, ctx.stops, String(nextId.current));
        const id = push("app", card ? "" : reply.text, card ? [card] : actions);
        if (card) {
          if (!card.headBack) startPreview(id, card);
        } else autoRun(id, text, actions);
        return;
      }
      if (!isSignedIn) {
        push("app", `${CHAT_HELP_TEXT[lang]} ${copy.signIn}`);
        return;
      }
      // The free chat just found the model unavailable: a second model call would fail the same way.
      if (modelDown) {
        push("app", copy.aiDown);
        return;
      }
      if (llmUsedRef.current >= MAX_CHAT_LLM_PER_WALK) {
        push("app", copy.capReached);
        return;
      }

      llmUsedRef.current += 1;
      setLlmUsed(llmUsedRef.current);
      const myRequest = ++requestId.current;
      const thinkingId = push("app", copy.thinking);
      setPending(true);

      const controller = new AbortController();
      abortRef.current = controller;
      const timer = setTimeout(() => controller.abort(), CHAT_REQUEST_TIMEOUT_MS);
      const stale = () => myRequest !== requestId.current;
      const fail = (message: string) => {
        if (!stale()) replace(thinkingId, message);
      };

      void (async () => {
        try {
          const res = await (doFetch ?? fetch)("/api/walk-chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, stops: ctx.stops.map((s) => s.name.slice(0, 80)).slice(0, 12), lang }),
            signal: controller.signal,
          });
          const data = (await res.json().catch(() => ({}))) as {
            intent?: ParsedIntent["intent"];
            amenity?: ParsedIntent["amenity"] | null;
            stopIndex?: number | null;
            code?: string;
          };
          if (stale()) return;
          if (res.status === 401) return fail(copy.signIn);
          if (res.status === 429) return fail(data.code === "budget" ? copy.budget : copy.tooFast);
          if (data.code === "llm_unavailable") return fail(copy.aiDown);
          if (!res.ok || typeof data.intent !== "string") return fail(copy.network);

          const stopId =
            typeof data.stopIndex === "number" ? ctx.stops[data.stopIndex]?.id : undefined;
          const intent: ParsedIntent = {
            intent: data.intent,
            ...(data.amenity ? { amenity: data.amenity } : {}),
            ...(stopId ? { stopId } : {}),
          };
          const fresh = getContext() ?? ctx;
          // Signed in and still not understood: the planner chat (Sol) can take it, so offer that instead of a hint.
          const reply = intent.intent === "unknown" ? plannerHandoff(text, lang) : resolveChat(intent, fresh, lang);
          const card = cardFor(reply.actions, fresh.stops, String(thinkingId));
          replace(thinkingId, card ? "" : reply.text, card ? [card] : reply.actions);
          if (card) {
            if (!card.headBack) startPreview(thinkingId, card);
          } else autoRun(thinkingId, text, reply.actions);
        } catch {
          fail(controller.signal.aborted ? copy.timeout : copy.network);
        } finally {
          clearTimeout(timer);
          if (!stale()) {
            abortRef.current = null;
            setPending(false);
          }
        }
      })();
      };

      // The quick buttons are fixed questions: answered on the device for everyone, with no model call.
      const quick = CHAT_COPY[lang].quick.includes(text);
      if (quick || !isSignedIn || !freeChat || freeChatOff.current) return legacy();
      // Free-form model chat first (owner only for now); anything else falls back to the keyword chat.
      const myRequest = ++requestId.current;
      const thinkingId = push("app", copy.thinking);
      setPending(true);
      const controller = new AbortController();
      abortRef.current = controller;
      const timer = setTimeout(() => controller.abort(), FREE_CHAT_TIMEOUT_MS);
      const stale = () => myRequest !== requestId.current;
      const radiusM = radiusFromText(text);
      const maxAdds = requestedAddCount(text);
      const explore = isExploreRequest(text);
      // The card the walker has not answered yet: the model's next proposal replaces it, so it must know what is in it.
      const openCard = [...messagesRef.current].reverse().find((m) => m.role === "app" && !m.used && !m.superseded && m.actions.some((a) => a.kind === "proposal"));
      const openAction = openCard?.actions.find((a) => a.kind === "proposal");
      const pendingCard = openAction?.kind === "proposal" ? { adds: openAction.adds.map((a) => a.name), drops: openAction.dropNames, headBack: openAction.headBack } : null;
      const history = messagesRef.current
        .filter((m) => m.id !== thinkingId && m.text !== copy.thinking && m.text !== "")
        .slice(-6)
        .map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.text }));
      if (history[history.length - 1]?.content !== text) history.push({ role: "user", content: text });
      void (async () => {
        let fellBack = false;
        let modelDown = false;
        try {
          const res = await (doFetch ?? fetch)("/api/walk-assistant", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ history, position: ctx.position, stops: ctx.stops.map((s) => s.name), stopPoints: ctx.stops.map((s) => s.coordinates ?? null), timing: ctx.timing, ...(ctx.plan ? { plan: ctx.plan.wire } : {}), ...(pendingCard ? { pending: pendingCard } : {}), ...(radiusM ? { radiusM } : {}), ...(maxAdds ? { maxAdds } : {}), ...(explore ? { explore: true } : {}) }),
            signal: controller.signal,
          });
          if (stale()) return;
          if (res.status === 403) {
            freeChatOff.current = true;
            fellBack = true;
            return;
          }
          const data = (await res.json().catch(() => ({}))) as {
            reply?: string;
            proposal?: { adds?: Array<{ name: string; coordinates: Coordinates; distM?: number; category?: AttractionCategory; placeId?: string }>; skipStopIndexes?: number[]; headBack?: boolean; loop?: boolean; sameStops?: boolean };
            noMatch?: "none_near" | "outside_radius" | "search_limit";
            proposedMemory?: ProposedMemory[];
            code?: string;
          };
          if (res.status === 429) {
            replace(thinkingId, data.code === "budget" ? copy.budget : copy.tooFast);
            return;
          }
          if (!res.ok || typeof data.reply !== "string") {
            fellBack = true;
            modelDown = data.code === "llm_unavailable";
            return;
          }
          const fresh = getContext() ?? ctx;
          const p = data.proposal;
          const route = routeFor(text, fresh, p);
          if (data.noMatch && !route) {
            replace(thinkingId, noMatchText(lang, data.noMatch, radiusM ?? undefined));
            return;
          }
          // A kind of place the walker said no to never reaches a card, whatever the model proposed.
          const excluded = new Set(fresh.plan?.wire.excludedCategories ?? []);
          const offered = (p?.adds ?? []).filter((a) => a.name && a.coordinates);
          if (p || route) {
            const adds = offered.filter((a) => !a.category || !excluded.has(a.category));
            // The index points into the stops sent with the message; a stop reached meanwhile must not shift it.
            const drops = (p?.skipStopIndexes ?? []).flatMap((i) => {
              const sent = ctx.stops[i];
              const st = sent && fresh.stops.find((x) => x.id === sent.id);
              return st ? [st] : [];
            });
            if (route && !p?.headBack) {
              const card = routeCard(String(thinkingId), route, adds, drops);
              replace(thinkingId, "", [card]);
              if (!card.headBack) startPreview(thinkingId, card);
              return;
            }
            // A "loop" the model read into "take me back" is the way back.
            const home = p?.headBack === true || (p?.loop === true && asksToHeadBack(text) && adds.length + drops.length === 0);
            if (p && (home || adds.length + drops.length > 0)) {
              const action: ProposalAction = { kind: "proposal", key: String(thinkingId), adds, dropStopIds: drops.map((d) => d.id), dropNames: drops.map((d) => d.name), headBack: home, label: "" };
              replace(thinkingId, "", [action]);
              if (!action.headBack) startPreview(thinkingId, action);
              return;
            }
            if (offered.length > adds.length) {
              replace(thinkingId, EXCLUDED_ACK[lang]);
              return;
            }
          }
          replace(thinkingId, data.reply || (lang === "he" ? "לא הצלחתי לענות, נסו שוב." : "I couldn't answer, try again."));
          // One card at a time: a memory offer comes only with a plain reply, as its own card under it.
          const memory = (data.proposedMemory ?? [])[0];
          if (memory && data.reply) push("app", "", [{ kind: "memory", memory, label: MEMORY_COPY[lang].yes }]);
        } catch {
          if (controller.signal.aborted) replace(thinkingId, copy.timeout);
          else fellBack = true;
        } finally {
          clearTimeout(timer);
          if (!stale()) {
            abortRef.current = null;
            setPending(false);
          }
          if (fellBack && !stale()) {
            setMessages((prev) => prev.filter((m) => m.id !== thinkingId));
            legacy(modelDown);
          }
        }
      })();
    },
    [push, replace, runAction, decline, startPreview, searchToilet],
  );

  const openWith = useCallback(
    (text: string) => {
      setOpenTick((n) => n + 1);
      send(text);
    },
    [send],
  );

  /** Opens the chat sheet with nothing sent (the details sheet's Ask). */
  const open = useCallback(() => setOpenTick((n) => n + 1), []);

  // A place picked outside the chat ("What's around" during a walk): the same one card, approved or not in the chat.
  const propose = useCallback(
    (place: { name: string; coordinates: Coordinates; category?: AttractionCategory; placeId?: string }) => {
      const ctx = depsRef.current.getContext();
      const distM = ctx ? Math.round(Math.hypot((place.coordinates.lat - ctx.position.lat) * 111_320, (place.coordinates.lng - ctx.position.lng) * 111_320 * Math.cos((ctx.position.lat * Math.PI) / 180))) : undefined;
      const id = nextId.current;
      const action: ProposalAction = { kind: "proposal", key: `explore-${id}`, adds: [{ name: place.name, coordinates: place.coordinates, ...(distM !== undefined ? { distM } : {}), ...(place.category ? { category: place.category } : {}), ...(place.placeId ? { placeId: place.placeId } : {}) }], dropStopIds: [], dropNames: [], headBack: false, label: "" };
      push("app", "", [action]);
      setOpenTick((n) => n + 1);
      startPreview(id, action);
    },
    [push, startPreview],
  );

  const reset = useCallback(() => {
    requestId.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    previewRef.current?.controller.abort();
    previewRef.current = null;
    llmUsedRef.current = 0;
    setLlmUsed(0);
    setPending(false);
    usedIds.current.clear();
    affirmReplyId.current = null;
    setMessages([]);
    try {
      if (keyRef.current) sessionStorage.removeItem(STORE_PREFIX + keyRef.current);
    } catch {
      // nothing stored
    }
  }, []);

  useEffect(() => () => {
    abortRef.current?.abort();
    previewRef.current?.controller.abort();
  }, []);

  return { messages, pending, llmUsed, send, openTick, open, openWith, runAction, decline, repair, approveOver, retryPreview, settle, reset, propose };
}
