// "עגלה" is also a coffee or shopping cart: only a stroller may count.
import { describe, expect, it } from "vitest";

import { ACCESS_WORDS, accessAllowed } from "@/lib/walk/access-words";

describe("stroller words", () => {
  it.each(["יש לנו עגלה", "עם העגלה", "מסלול לעגלה", "עגלת תינוק", "שתי עגלות", "with a stroller"])("names a stroller: %s", (text) => {
    expect(ACCESS_WORDS.stroller.test(text)).toBe(true);
  });
  it.each(["רוצה לעבור בעגלת קפה", "עגלות קפה בדרך", "עגלת הגלידה", "עגלת קניות", "מסלול מעגלי", "הליכה מעגלית"])("does not: %s", (text) => {
    expect(ACCESS_WORDS.stroller.test(text)).toBe(false);
    expect(accessAllowed([], text, false)).toBe(false);
  });
});
