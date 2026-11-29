import { describe, expect, it } from "vitest";

import { budgetFromText, durationOnlyFromText, excludedCategoriesFromText, keepSameFromText, loopFromText, noRetraceFromText, opsFromText, routeShapeFromText } from "@/lib/walk/chat/constraints";
import { parseIntent } from "@/lib/walk/chat/intent";

describe("budgetFromText", () => {
  it.each([
    ["יש לי חצי שעה", 30],
    ["חצי שעה", 30],
    ["רק 20 דק׳", 20],
    ["20 דקות", 20],
    ["יש לי שעה", 60],
    ["נשארה לי שעה וחצי", 90],
    ["יש לי שעתיים", 120],
    ["I have half an hour", 30],
    ["only 45 minutes left", 45],
    ["within an hour", 60],
    ["half an hour", 30],
  ])("%s → %i", (text, minutes) => expect(budgetFromText(text)).toBe(minutes));

  it.each(["באיזו שעה זה נסגר?", "what time does it close", "the museum is 10 min away and nice", "שלום"])("not a limit: %s", (text) =>
    expect(budgetFromText(text)).toBeNull(),
  );
});

describe("loopFromText", () => {
  it.each(["אפשר שהמסלול יהיה מעגלי אני", "תעשה את זה מעגלי", "אני רוצה את אותם מקומות כמו קודם, רק מעגלי", "make it a loop", "circular please", "I want to end where I started"])(
    "loop: %s",
    (text) => expect(loopFromText(text)).toBe(true),
  );
  it.each(["לא מעגלי", "not a loop"])("not a loop: %s", (text) => expect(loopFromText(text)).toBe(false));
  it.each(["תוסיף עוד עצירה", "add a cafe"])("nothing said: %s", (text) => expect(loopFromText(text)).toBeNull());
});

describe("keepSameFromText", () => {
  it("hears 'the same places'", () => {
    expect(keepSameFromText("אני רוצה את אותם מקומות כמו קודם, רק מעגלי")).toBe(true);
    expect(keepSameFromText("keep the same places, just a loop")).toBe(true);
    expect(keepSameFromText("תוסיף מקום")).toBe(false);
  });
});

describe("excludedCategoriesFromText", () => {
  it.each([
    ["לא בא לי גן בעצם", ["park"]],
    ["בלי גנים ומוזיאונים", ["park", "museum"]],
    ["לא רוצה מוזיאון", ["museum"]],
    ["לא רוצה ללכת לגן", ["park"]],
    ["no parks please", ["park"]],
    ["I don't want a garden", ["park"]],
    ["no more museums", ["museum"]],
  ])("%s", (text, kinds) => expect(excludedCategoriesFromText(text)).toEqual(kinds));

  it.each([
    "קח אותי לגן העיר", // a name, and no negation
    "לא בא לי גן העיר", // a negated name is a place, not a kind
    "יש פה גן יפה", // no negation
    "no, take me to the park", // the no answers something else
    "add a garden",
    "not the Rose Garden",
  ])("not a kind: %s", (text) => expect(excludedCategoriesFromText(text)).toEqual([]));
});

describe("opsFromText", () => {
  it("reads every constraint in one message", () => {
    expect(opsFromText("אותם מקומות, רק מעגלי, ויש לי חצי שעה")).toEqual([
      { op: "set_budget", minutes: 30 },
      { op: "keep_same_places" },
      { op: "set_loop", on: true },
    ]);
    expect(opsFromText("לא בא לי גן בעצם")).toEqual([{ op: "exclude_category", category: "park" }]);
    expect(opsFromText("what is this building?")).toEqual([]);
  });
});

describe("not the same street there and back", () => {
  it.each([
    "אני לא רוצה אבל ללכת באותו רחוב הלוך וחזור",
    "בלי הלוך ושוב",
    "לא באותה דרך חזרה",
    "I don't want to walk the same street twice",
    "not the same way back please",
    "no out and back",
  ])("asks for a loop with no retracing: %s", (text) => {
    expect(noRetraceFromText(text)).toBe(true);
    expect(opsFromText(text).filter((o) => o.op === "set_loop" || o.op === "set_no_repeat")).toEqual([
      { op: "set_loop", on: true },
      { op: "set_no_repeat", on: true },
    ]);
  });

  it.each(["הלכתי הלוך וחזור, היה כיף", "is it on the same street?", "I don't want a garden", "לא בא לי גן"])("is not that: %s", (text) => {
    expect(noRetraceFromText(text)).toBe(false);
    expect(opsFromText(text).some((o) => o.op === "set_no_repeat")).toBe(false);
  });
});

describe("a time the walker needs or wants", () => {
  it.each([
    ["צריך חצי שעה", 30],
    ["אני רוצה שעה", 60],
    ["בא לי 20 דקות", 20],
    ["I need 30 minutes", 30],
    ["make it half an hour", 30],
  ])("is a limit: %s", (text, minutes) => expect(budgetFromText(text)).toBe(minutes));

  it.each(["צריך לדעת באיזו שעה נסגר", "רוצה לדעת מתי בעוד שעה", "מתי בא לי שעה", "what time do I need to be there in an hour", "I want to see the hour hand"])("is not: %s", (text) =>
    expect(budgetFromText(text)).toBeNull(),
  );

  it.each([
    ["צריך חצי שעה", 30],
    ["יש לי רק חצי שעה", 30],
    ["חצי שעה, מעגלי", 30],
    ["אני רוצה עכשיו רק חצי שעה", 30],
    ["same places, I have 40 minutes", 40],
  ])("the whole message is the time: %s", (text, minutes) => expect(durationOnlyFromText(text)).toBe(minutes));

  it.each(["יש לי חצי שעה, תוסיף קיוסק", "צריך חצי שעה בלי גנים", "I have half an hour and want coffee", "מעגלי"])("says more than the time: %s", (text) =>
    expect(durationOnlyFromText(text)).toBeNull(),
  );
});

describe("the refusal has to be about the retracing itself", () => {
  it.each([
    "לא משנה לי, נחזור באותה דרך",
    "אני לא בטוח, אפשר לחזור באותו רחוב",
    "לא יודע. נחזור באותו רחוב",
    "I don't mind, we can go back the same way",
    "not sure, maybe the same street back",
    "no problem, same way back is fine",
  ])("does not make a rule: %s", (text) => {
    expect(noRetraceFromText(text)).toBe(false);
    expect(opsFromText(text).some((o) => o.op === "set_no_repeat" || o.op === "set_loop")).toBe(false);
  });

  it.each(["אני לא רוצה לחזור באותה דרך", "בלי ללכת שוב באותו רחוב", "don't walk back along the same street", "I don't want to retrace my steps"])("still does: %s", (text) =>
    expect(noRetraceFromText(text)).toBe(true),
  );
});

describe("more ways to refuse, and answers that start with no", () => {
  it.each(["לא רוצה לחזור על אותו רחוב", "לא רוצה ללכת פעמיים באותו רחוב", "please don't make me walk the same street again", "אני לא רוצה אבל ללכת באותו רחוב הלוך וחזור"])(
    "refuses retracing: %s",
    (text) => expect(noRetraceFromText(text)).toBe(true),
  );
  it.each(["לא אבל נחזור באותה דרך", "לא אני רוצה לחזור באותה דרך", "no i want the same way back", "no we can take the same way back"])("is a no to something else: %s", (text) =>
    expect(noRetraceFromText(text)).toBe(false),
  );
});

describe("routeShapeFromText (R6-1)", () => {
  it("'make it circular' alone is a shape-only message, and a loop means no street twice", () =>
    expect(routeShapeFromText("עכשיו אני רוצה שיהיה מעגלי")).toEqual({ loop: true, noRepeat: true, only: true }));
  it("a loop with something else is not shape-only", () => expect(routeShapeFromText("מעגלי עם בית קפה").only).toBe(false));
  it("'take me back to the start' is heading back, not a loop", () => expect(routeShapeFromText("תחזיר אותי להתחלה").loop).toBeNull());
  it("a loop with a time is not shape-only", () => expect(routeShapeFromText("מעגלי של חצי שעה").only).toBe(false));
});

describe("loop phrases where the route is the subject (R6-2)", () => {
  it.each(["תעשה שהמסלול יחזור לאותו מקום שהתחלתי", "שיחזור לנקודת ההתחלה", "לחזור למקום שהתחלתי", "שהמסלול יסתיים בנקודת ההתחלה", "a walk that comes back to where i started", "let's end where we started"])(
    "loop: %s",
    (text) => expect(loopFromText(text)).toBe(true),
  );
  it.each(["תחזיר אותי להתחלה", "קח אותי להתחלה"])("heading back, not a loop: %s", (text) => expect(loopFromText(text)).toBeNull());
});

describe("'חזור להתחלה' is heading back now, not a loop (review M1)", () => {
  it.each(["חזור להתחלה", "חזור לנקודת ההתחלה"])("%s", (text) => {
    expect(loopFromText(text)).toBeNull();
    expect(parseIntent(text, []).intent).toBe("head-back");
  });
  it.each(["תעשה שהמסלול יחזור לאותו מקום שהתחלתי וגם שלא נחזור על אותו רחוב פעמיים", "עכשיו אני רוצה שיהיה מעגלי", "שהמסלול שיחזור להתחלה"])("still a loop: %s", (text) =>
    expect(loopFromText(text)).toBe(true),
  );
});

describe("in the planner, 'no street twice' alone is not a loop (review M2)", () => {
  it("says no_repeat and nothing about a loop", () =>
    expect(routeShapeFromText("בלי לחזור על אותו רחוב פעמיים")).toMatchObject({ loop: null, noRepeat: true }));
});
