import type { Access } from "./access";

/** The words that name each access mode, in a walker's message or a remembered fact. */
export const ACCESS_WORDS: Record<Access, RegExp> = {
  // A coffee, ice-cream, food or shopping cart is also "עגלה" in Hebrew, and "מעגלה" style words contain it: neither is a stroller.
  stroller: /stroller|pram|buggy|pushchair|(?<![א-ת])[ושמהלבכ]{0,3}עגל(?:ה|ת|ות)(?![א-ת])(?!\s+ה?(?:קפה|גלידה|אוכל|קניות|מזון|משקאות|שוק))/i,
  wheelchair: /wheelchair|כיסא גלגלים|כסא גלגלים/i,
};

export type AccessFrom = "memory" | "words";

const namesAccess = (text: string) => Object.values(ACCESS_WORDS).some((word) => word.test(text));

/**
 * May the assistant turn stroller / wheelchair routing on in this turn? Only from this chat: the walker's newest
 * message names it, or answers the assistant's last message that asked about it, or (unless they turned the mode off
 * in this chat) an earlier message of theirs named it. A remembered fact alone never turns it on.
 */
export function accessAllowed(earlier: { role: string; content: string }[], current: string, turnedOff: boolean): boolean {
  if (namesAccess(current)) return true;
  const lastAssistant = [...earlier].reverse().find((m) => m.role === "assistant");
  if (lastAssistant && namesAccess(lastAssistant.content)) return true;
  return !turnedOff && earlier.some((m) => m.role === "user" && namesAccess(m.content));
}

/** Where a mode the model just set came from: "memory" only when this chat never named it and a remembered fact does. */
export function accessSource(access: Access, chatTexts: string[], facts: string[]): AccessFrom {
  const word = ACCESS_WORDS[access];
  if (chatTexts.some((text) => word.test(text))) return "words";
  return facts.some((fact) => word.test(fact)) ? "memory" : "words";
}
