import { describe, expect, it } from "vitest";

import { CC_BY_URL, PHOTO_CREDITS } from "@/lib/photo-credits";
import { THEMES } from "@/components/assistant/AssistantChat";
import { VIBES } from "@/components/route/plan-copy";

describe("photo credits", () => {
  it("every tile photo has a credit, and every credit is used", () => {
    for (const v of VIBES) {
      const c = PHOTO_CREDITS.find((p) => p.id === v.id);
      expect(c, v.id).toBeTruthy();
      expect(v.image).toContain("/vibes-r23/");
    }
    expect(PHOTO_CREDITS.map((p) => p.id).sort()).toEqual(VIBES.map((v) => v.id).sort());
  });
  it("the Home tiles and Plan cards (THEMES) show the same photos", () => {
    expect(THEMES.map((t) => t.image)).toEqual(VIBES.map((v) => v.image));
  });
  it("has the fields the licence needs, with https links", () => {
    for (const c of PHOTO_CREDITS) {
      expect(c.title && c.author).toBeTruthy();
      expect(c.source).toMatch(/^https:\/\/www\.flickr\.com\/photos\//);
    }
    expect(CC_BY_URL).toMatch(/^https:\/\/creativecommons\.org\//);
  });
});
