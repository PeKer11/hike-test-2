import type { Access } from "./access";

/** The words that name each access mode, in a walker's message or a remembered fact. */
export const ACCESS_WORDS: Record<Access, RegExp> = {
  stroller: /stroller|pram|buggy|pushchair|עגלה|עגלת/i,
  wheelchair: /wheelchair|כיסא גלגלים|כסא גלגלים/i,
};

export type AccessFrom = "memory" | "words";

/** Where a mode the model just set came from: "memory" only when this chat never named it and a remembered fact does. */
export function accessSource(access: Access, chatTexts: string[], facts: string[]): AccessFrom {
  const word = ACCESS_WORDS[access];
  if (chatTexts.some((text) => word.test(text))) return "words";
  return facts.some((fact) => word.test(fact)) ? "memory" : "words";
}
