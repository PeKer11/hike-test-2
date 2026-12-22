"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ThinkingDots } from "@/components/ui/ThinkingDots";
import { ChatIcon, ChevronDownIcon } from "@/components/ui/icons";
import type { WalkChat } from "@/lib/hooks/useWalkChat";
import { CHAT_COPY } from "@/lib/walk/chat/chat-copy";
import { MEMORY_COPY } from "@/lib/preferences/memory-proposal";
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

  return (
    <div
      data-testid="walk-chat"
      className={fill ? "flex min-h-0 flex-1 flex-col gap-2" : "basis-full space-y-2 rounded-2xl bg-forest/5 p-3"}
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
        <div className="flex min-h-0 flex-1 flex-col items-center justify-end gap-3 pb-2 text-center">
          <p className="text-[15px] text-charcoal/70">{copy.empty}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {copy.quick.map((word) => (
              <Button key={word} type="button" variant="secondary" disabled={chat.pending} onClick={() => chat.send(word)} className="min-h-11 px-4 text-[15px]">
                {word}
              </Button>
            ))}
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
          data-sheet-scroll className={`${fill ? "min-h-0 flex-1" : "max-h-[min(15rem,32dvh)]"} space-y-1.5 overflow-y-auto overscroll-contain touch-pan-y`}
          aria-live="polite"
        >
          {chat.messages.map((m) => {
            const memory = m.actions.find((a) => a.kind === "memory");
            if (memory?.kind === "memory") {
              const mc = MEMORY_COPY[lang];
              const closed = m.used || m.superseded;
              return (
                <li key={m.id} dir="auto" className="text-start">
                  <Card className="space-y-1 p-3 text-[15px] text-charcoal">
                    <p className="font-semibold">{mc.title}</p>
                    <p>
                      «<bdi>{memory.memory.text}</bdi>»
                    </p>
                    {memory.memory.kind === "fact" && memory.memory.replaces ? (
                      <p className="text-[13px] text-charcoal/70">
                        {mc.instead}: «<bdi>{memory.memory.replaces}</bdi>»
                      </p>
                    ) : null}
                    {closed ? (
                      <p className="text-[13px] text-charcoal/60">
                        {m.declined || (!m.used && m.superseded) ? mc.declined : m.outcome === "applied" ? mc.saved : m.outcome === "failed" ? [mc.notSaved, m.note].filter(Boolean).join(": ") : "…"}
                      </p>
                    ) : (
                      <div className="flex gap-2 pt-1">
                        <Button type="button" onClick={() => chat.runAction(m.id, m.actions.indexOf(memory))} className="min-h-9 px-4 text-[13px]">
                          {mc.yes}
                        </Button>
                        <Button type="button" variant="secondary" onClick={() => chat.decline(m.id)} className="min-h-9 px-4 text-[13px]">
                          {mc.no}
                        </Button>
                      </div>
                    )}
                  </Card>
                </li>
              );
            }
            const proposal = m.actions.find((a) => a.kind === "proposal");
            if (proposal?.kind === "proposal") {
              const closed = m.used || m.superseded;
              if (closed) {
                return (
                  <li key={m.id} dir="auto" className="text-start text-[13px] text-charcoal/50">
                    {/* A tap is not a result: the line says what the build really did. */}
                    {m.declined
                      ? copy.cancelled
                      : !m.used
                        ? copy.replaced
                        : m.outcome === "applied"
                          ? [copy.updated, m.note].filter(Boolean).join(", ")
                          : m.outcome === "failed"
                            ? [copy.notUpdated, m.note].filter(Boolean).join(": ")
                            : copy.updating}
                  </li>
                );
              }
              const lines = proposalLines(proposal, m.preview, lang);
              const numbered = m.preview?.status === "ready" || m.preview?.status === "estimate";
              const textDir = lang === "he" ? "rtl" : "ltr";
              return (
                <li key={m.id} dir="auto" className="text-start">
                  <Card className="space-y-1 p-3 text-[15px] text-charcoal">
                    <p className="font-semibold">{lines.line1}</p>
                    {lines.line2 && (
                      <p dir={textDir} className="text-charcoal/70">
                        {numbered ? <Isolated text={lines.line2} /> : lines.line2}
                      </p>
                    )}
                    {fill && mapLineKey === proposal.key && (numbered || m.preview?.status === "violates") ? (
                      <button type="button" onClick={() => setOpen(false)} className="min-h-9 text-[14px] font-semibold text-terra underline underline-offset-2">
                        {copy.showOnMap}
                      </button>
                    ) : null}
                    {m.preview?.status === "violates" && (() => {
                      const ways = violationButtons(m.preview, lang);
                      return (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {ways.drop && (
                            <Button type="button" onClick={() => chat.repair(m.id)} className="min-h-9 px-4 text-[13px]">
                              {ways.drop}
                            </Button>
                          )}
                          {ways.retry && (
                            <Button type="button" onClick={() => chat.retryPreview(m.id)} className="min-h-9 px-4 text-[13px]">
                              {ways.retry}
                            </Button>
                          )}
                          {ways.over && (
                            <Button type="button" variant="secondary" onClick={() => chat.approveOver(m.id)} className="min-h-9 px-4 text-[13px]">
                              {ways.over}
                            </Button>
                          )}
                          <Button type="button" variant="secondary" onClick={() => chat.decline(m.id)} className="min-h-9 px-4 text-[13px]">
                            {copy.no}
                          </Button>
                        </div>
                      );
                    })()}
                    {(lines.actionable || m.preview?.status === "computing" || !m.preview) && (
                      <div className="flex gap-2 pt-1">
                        <Button
                          type="button"
                          disabled={!lines.actionable}
                          onClick={() => chat.runAction(m.id, m.actions.indexOf(proposal))}
                          className="min-h-9 px-4 text-[13px]"
                        >
                          {copy.approve}
                        </Button>
                        <Button type="button" variant="secondary" onClick={() => chat.decline(m.id)} className="min-h-9 px-4 text-[13px]">
                          {copy.no}
                        </Button>
                      </div>
                    )}
                  </Card>
                </li>
              );
            }
            return (
            <li key={m.id} dir="auto" className={m.role === "user" ? "text-end" : "text-start"}>
              <p
                className={`inline-block rounded-xl px-3 py-1.5 text-[15px] ${
                  m.role === "user" ? "bg-forest/10 text-forest" : "bg-paper text-charcoal/80"
                }`}
              >
                {m.role === "app" && m.text === copy.thinking ? <ThinkingDots label={m.text} /> : m.text}
              </p>
              {!m.used && !m.superseded && m.actions.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-2">
                  {m.actions.map((action, i) => (
                    <Button
                      key={i}
                      type="button"
                      variant={m.actions.some((a) => a.kind === "apply-changes") && action.kind !== "apply-changes" ? "secondary" : "primary"}
                      onClick={() => chat.runAction(m.id, i)}
                      className="min-h-9 px-3 text-[13px]"
                    >
                      {action.label}
                    </Button>
                  ))}
                </div>
              )}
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
            className="absolute bottom-1 end-1 flex size-9 items-center justify-center rounded-full bg-forest text-on-accent shadow-tk-soft"
          >
            <ChevronDownIcon />
          </button>
        )}
        </div>
      )}
      <form onSubmit={submit} className="flex flex-none gap-2">
        <input
          type="text"
          dir="auto"
          value={text}
          maxLength={200}
          onChange={(event) => setText(event.target.value)}
          placeholder={copy.placeholder}
          aria-label={copy.ask}
          className="min-h-11 min-w-0 flex-1 rounded-full bg-paper px-4 text-base shadow-tk-soft focus:outline-none focus:ring-2 focus:ring-terra/30"
        />
        <button
          type="submit"
          disabled={chat.pending || text.trim().length === 0}
          className="r58-chatsend min-h-11 rounded-full bg-forest px-4 text-[15px] font-semibold text-on-accent disabled:opacity-50"
        >
          {copy.send}
        </button>
      </form>
    </div>
  );
}
