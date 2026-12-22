"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";

import { R58Icon, type R58IconName } from "@/components/ui/r58-icons";
import { ThinkingDots } from "@/components/ui/ThinkingDots";
import { ChatIcon, ChevronDownIcon } from "@/components/ui/icons";
import type { WalkChat } from "@/lib/hooks/useWalkChat";
import { CHAT_COPY } from "@/lib/walk/chat/chat-copy";
import { MEMORY_COPY } from "@/lib/preferences/memory-proposal";
import { textLang, useSpeechInput } from "@/lib/speech/recognition";
import { proposalLines, violationButtons } from "@/lib/walk/chat/proposal";
import type { ChatLang } from "@/lib/walk/chat/reply";

const NEAR_BOTTOM_PX = 48;

/** Numbers and clock times each keep their own direction inside a Hebrew line. */
function Isolated({ text }: { text: string }) {
  return text.split(/(\d+(?:[.:]\d+)*)/).map((part, i) => (i % 2 ? <bdi key={i}>{part}</bdi> : part));
}

/**
 * The in-walk "Ask" pill: expands to one input and the replies. With `open` / `onOpenChange` the HUD owns the open state
 * and draws the open chat full screen (`fill`); without them the box keeps its own.
 */
export function WalkChatBox({ chat, lang, open: openProp, onOpenChange, fill = false, draft, mapLineKey }: { /** The card whose measured route the map can show. */ mapLineKey?: string; chat: WalkChat; lang: ChatLang; open?: boolean; onOpenChange?: (open: boolean) => void; /** Full screen: the box takes all of it, the list is the one scroller and the input is pinned below. */ fill?: boolean; draft?: { current: string } }) {
  const copy = CHAT_COPY[lang];
  const [localOpen, setLocalOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : localOpen;
  const setOpen = (next: boolean) => (controlled ? onOpenChange?.(next) : setLocalOpen(next));
  const [text, setTextState] = useState(draft?.current ?? "");
  const setText = (next: string) => {
    if (draft) draft.current = next;
    setTextState(next);
  };
  const hintId = useId();
  // Dictation into the input (the browser's own speech service, free; it starts only on a tap). The walker still taps Send.
  const mic = useSpeechInput((said) => setText(said.slice(0, 200)), () => (text ? textLang(text) : lang));
  // A controlled box is mounted fresh each time the sheet comes up, so only a tick that arrives while it is mounted counts.
  const seenTick = useRef(chat.openTick);
  useEffect(() => {
    if (controlled) {
      if (chat.openTick === seenTick.current) return;
      seenTick.current = chat.openTick;
      onOpenChange?.(true);
    } else if (chat.openTick > 0) setLocalOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.openTick]);

  const listRef = useRef<HTMLUListElement>(null);
  const atBottomRef = useRef(true);
  const wasOpenRef = useRef(false);
  const [showNewest, setShowNewest] = useState(false);
  const last = chat.messages[chat.messages.length - 1];
  const hasList = chat.messages.length > 0;
  // Scroll only when a message arrives or changes, never on a plain re-render: the walker may be reading up the list.
  useLayoutEffect(() => {
    const list = listRef.current;
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!list) return;
    if (justOpened || last?.role === "user" || atBottomRef.current) {
      list.scrollTop = list.scrollHeight;
      atBottomRef.current = true;
      setShowNewest(false);
    } else if (last?.role === "app") {
      setShowNewest(true);
    }
    // The preview's status too: a card that just got its numbers grew, and its buttons must stay in view.
  }, [open, hasList, last?.id, last?.text, last?.actions.length, last?.role, last?.preview?.status]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || chat.pending) return;
    chat.send(text);
    setText("");
  };

  if (!open) {
    return (
      <div className="flex min-w-0 flex-1">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="tk-btn tk-btn-primary w-full"
        >
          <ChatIcon />
          {copy.ask}
        </button>
      </div>
    );
  }

  const icons: R58IconName[] = ["coffee", "water", "wc", "shorten"];
  const actionButtons = (m: (typeof chat.messages)[number]) =>
    !m.used && !m.superseded && m.actions.length > 0 ? (
      <div className="r59-actions">
        {m.actions.map((action, i) => {
          const soft = m.actions.some((a) => a.kind === "apply-changes") && action.kind !== "apply-changes";
          return (
            <button key={i} type="button" onClick={() => chat.runAction(m.id, i)} className={soft ? "r59-soft" : "r59-solid"}>
              {action.label}
            </button>
          );
        })}
      </div>
    ) : null;

  return (
    <div
      data-testid="walk-chat"
      className={`r59-chatbox ${fill ? "flex min-h-0 flex-1 flex-col" : "basis-full space-y-2 rounded-2xl bg-forest/5 p-3"}`}
    >
      {fill ? null : <div className="flex flex-none justify-end">
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Minimize"
          className="flex min-h-9 min-w-9 items-center justify-center rounded-full px-2 text-forest/70 hover:bg-forest/10"
        >
          <ChevronDownIcon />
        </button>
      </div>}
      {fill && !hasList && (
        <div className="r59-convo">
          <div className="r59-empty">
            <div className="r59-lead">
              <R58Icon name="chat" size="lg" />
              <h2>{copy.lead}</h2>
            </div>
            <p>{copy.empty}</p>
            <div className="r58-group r59-cmds">
              {copy.quick.map((word, i) => (
                <button key={word} type="button" data-testid="walk-chat-quick" aria-label={word} aria-describedby={`${hintId}-${i}`} disabled={chat.pending} onClick={() => chat.send(word)} className="r59-cmd">
                  <span className="r59-iconc"><R58Icon name={icons[i] ?? "chat"} /></span>
                  <span className="grow">
                    <strong>{word}</strong>
                    <span id={`${hintId}-${i}`} className="quiet">{copy.quickHint[i]}</span>
                  </span>
                  <R58Icon name="next" className="r58-fwd" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {chat.messages.length > 0 && (
        <div className={`relative ${fill ? "flex min-h-0 flex-1 flex-col" : ""}`}>
        <ul
          ref={listRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
            if (atBottomRef.current) setShowNewest(false);
          }}
          data-sheet-scroll className={`${fill ? "r59-convo r59-list min-h-0 flex-1" : "max-h-[min(15rem,32dvh)] space-y-1.5"} overflow-y-auto overscroll-contain touch-pan-y`}
          aria-live="polite"
        >
          {chat.messages.map((m) => {
            const memory = m.actions.find((a) => a.kind === "memory");
            if (memory?.kind === "memory") {
              const mc = MEMORY_COPY[lang];
              const closed = m.used || m.superseded;
              return (
                <li key={m.id} dir="auto" className="r59-card text-start">
                  <div className="r59-head">
                    <span className="r59-iconc"><R58Icon name="save" /></span>
                    <div className="grow">
                      <p className="quiet">{mc.title}</p>
                      <h3>
                        «<bdi>{memory.memory.text}</bdi>»
                      </h3>
                    </div>
                  </div>
                  {memory.memory.kind === "fact" && memory.memory.replaces ? (
                    <p className="r59-desc">
                      {mc.instead}: «<bdi>{memory.memory.replaces}</bdi>»
                    </p>
                  ) : null}
                  {closed ? (
                    <p className="r59-outcome" role="status">
                      {m.declined || (!m.used && m.superseded) ? mc.declined : m.outcome === "applied" ? mc.saved : m.outcome === "failed" ? [mc.notSaved, m.note].filter(Boolean).join(": ") : "…"}
                    </p>
                  ) : (
                    <div className="r59-choice">
                      <button type="button" onClick={() => chat.runAction(m.id, m.actions.indexOf(memory))} className="r59-solid">
                        <R58Icon name="check" size="sm" />
                        {mc.yes}
                      </button>
                      <button type="button" onClick={() => chat.decline(m.id)} className="r59-soft">
                        {mc.no}
                      </button>
                    </div>
                  )}
                </li>
              );
            }
            const proposal = m.actions.find((a) => a.kind === "proposal");
            if (proposal?.kind === "proposal") {
              const closed = m.used || m.superseded;
              const lines = proposalLines(proposal, m.preview, lang);
              const numbered = m.preview?.status === "ready" || m.preview?.status === "estimate";
              const textDir = lang === "he" ? "rtl" : "ltr";
              // What the change does, for the small line over its name (round 59).
              const adds = proposal.adds.length > 0;
              const drops = proposal.dropNames.length > 0;
              const kind = proposal.headBack ? copy.kindBack : proposal.route ? copy.kindRoute : adds && drops ? copy.kindReplace : adds ? copy.kindAdd : copy.kindShorter;
              const glyph: R58IconName = proposal.headBack || proposal.route || (adds && drops) ? "route" : adds ? "pin" : "shorten";
              // A tap is not a result: the line says what the build really did.
              const outcome = m.declined
                ? copy.cancelled
                : !m.used
                  ? copy.replaced
                  : m.outcome === "applied"
                    ? [copy.updated, m.note].filter(Boolean).join(", ")
                    : m.outcome === "failed"
                      ? [copy.notUpdated, m.note].filter(Boolean).join(": ")
                      : copy.updating;
              return (
                <li key={m.id} dir="auto" className="r59-card text-start">
                  <div className="r59-head">
                    <span className="r59-iconc"><R58Icon name={glyph} /></span>
                    <div className="grow">
                      <p className="quiet">{kind}</p>
                      <h3 dir="auto">{lines.line1}</h3>
                    </div>
                  </div>
                  {lines.line2 && (
                    <p dir={textDir} className="r59-desc">
                      {numbered ? <Isolated text={lines.line2} /> : lines.line2}
                    </p>
                  )}
                  {!closed && fill && mapLineKey === proposal.key && (numbered || m.preview?.status === "violates") ? (
                    <button type="button" onClick={() => setOpen(false)} className="r59-link">
                      <R58Icon name="map" size="sm" />
                      {copy.showOnMap}
                    </button>
                  ) : null}
                  {closed ? (
                    <p className="r59-outcome" role="status">{outcome}</p>
                  ) : null}
                  {!closed && m.preview?.status === "violates" && (() => {
                    const ways = violationButtons(m.preview, lang);
                    return (
                      <div className="r59-actions r59-gap">
                        {ways.drop && (
                          <button type="button" onClick={() => chat.repair(m.id)} className="r59-solid">
                            {ways.drop}
                          </button>
                        )}
                        {ways.retry && (
                          <button type="button" onClick={() => chat.retryPreview(m.id)} className="r59-solid">
                            {ways.retry}
                          </button>
                        )}
                        {ways.over && (
                          <button type="button" onClick={() => chat.approveOver(m.id)} className="r59-soft">
                            {ways.over}
                          </button>
                        )}
                        <button type="button" onClick={() => chat.decline(m.id)} className="r59-soft">
                          {copy.no}
                        </button>
                      </div>
                    );
                  })()}
                  {!closed && (lines.actionable || m.preview?.status === "computing" || !m.preview) && (
                    <div className="r59-choice">
                      <button
                        type="button"
                        disabled={!lines.actionable}
                        onClick={() => chat.runAction(m.id, m.actions.indexOf(proposal))}
                        className="r59-solid"
                      >
                        <R58Icon name="check" size="sm" />
                        {copy.approve}
                      </button>
                      <button type="button" onClick={() => chat.decline(m.id)} className="r59-soft">
                        {copy.no}
                      </button>
                    </div>
                  )}
                </li>
              );
            }
            if (m.role === "user") {
              return (
                <li key={m.id} dir="auto" className="r59-mine">
                  {m.text}
                </li>
              );
            }
            return (
            <li key={m.id} dir="auto" className="r59-reply">
              <p className="r59-answer">
                <R58Icon name="spark" />
                <span className="grow">{m.text === copy.thinking ? <ThinkingDots label={m.text} /> : m.text}</span>
              </p>
              {actionButtons(m)}
            </li>
            );
          })}
        </ul>
        {showNewest && (
          <button
            type="button"
            aria-label={copy.newest}
            onClick={() => {
              const list = listRef.current;
              if (list) list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
              atBottomRef.current = true;
              setShowNewest(false);
            }}
            className="absolute bottom-1 end-1 flex size-11 items-center justify-center rounded-full bg-forest text-on-accent shadow-tk-soft"
          >
            <ChevronDownIcon />
          </button>
        )}
        </div>
      )}
      {mic.error ? (
        <p className="r59-calm" role="status">
          <R58Icon name="info" size="sm" />
          {mic.error}
        </p>
      ) : null}
      <form onSubmit={submit} className="r59-speak">
        {mic.supported ? (
          <button
            type="button"
            onClick={() => (mic.listening ? mic.stop() : mic.start())}
            aria-label={mic.listening ? copy.stopDictation : copy.dictate}
            aria-pressed={mic.listening}
            className="r59-mic"
          >
            <R58Icon name="mic" />
          </button>
        ) : null}
        <input
          type="text"
          dir="auto"
          value={text}
          maxLength={200}
          onChange={(event) => setText(event.target.value)}
          placeholder={copy.placeholder}
          aria-label={copy.ask}
        />
        <button
          type="submit"
          aria-label={copy.send}
          disabled={chat.pending}
          className="r59-send"
        >
          <R58Icon name="up" />
        </button>
      </form>
    </div>
  );
}
