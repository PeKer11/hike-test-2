import { describe, expect, it } from "vitest";
import { MAX_PLAN_VERSIONS, emptyVersions, recordVersion, replaceCurrentVersion, selectVersion, showsVersionBar, versionKey, versionLabel } from "@/lib/walk/plan-versions";

const entry = (key: string, stops = 3, minutes = 45) => ({ key, stops, minutes, data: key });

describe("plan versions", () => {
  it("records each new walk and makes it current; the bar needs two", () => {
    let s = recordVersion(emptyVersions<string>(), entry("a"));
    expect(showsVersionBar(s)).toBe(false);
    s = recordVersion(s, entry("b"));
    expect(showsVersionBar(s)).toBe(true);
    expect(s.items.map((v) => v.data)).toEqual(["a", "b"]);
    expect(s.items.find((v) => v.id === s.currentId)?.data).toBe("b");
  });

  it("does not add the same walk twice: it just becomes current", () => {
    let s = recordVersion(recordVersion(emptyVersions<string>(), entry("a")), entry("b"));
    s = recordVersion(s, entry("a"));
    expect(s.items).toHaveLength(2);
    expect(s.items.find((v) => v.id === s.currentId)?.data).toBe("a");
  });

  it("keeps ten, dropping the oldest", () => {
    let s = emptyVersions<string>();
    for (let i = 0; i < 12; i += 1) s = recordVersion(s, entry(`k${i}`));
    expect(s.items).toHaveLength(MAX_PLAN_VERSIONS);
    expect(s.items[0].data).toBe("k2");
    expect(s.items[9].data).toBe("k11");
  });

  it("selects a version by id and ignores an unknown id", () => {
    const s = recordVersion(recordVersion(emptyVersions<string>(), entry("a")), entry("b"));
    expect(selectVersion(s, s.items[0].id).currentId).toBe(s.items[0].id);
    expect(selectVersion(s, 999)).toBe(s);
  });

  it("tells walks apart by stops, order and line", () => {
    const g = [{ lat: 1, lng: 1 }, { lat: 1.1, lng: 1.1 }];
    expect(versionKey(["a", "b"], g)).not.toBe(versionKey(["b", "a"], g));
    expect(versionKey(["a"], g)).not.toBe(versionKey(["a"], [...g, { lat: 1.2, lng: 1.2 }]));
    expect(versionKey(["a"], g)).toBe(versionKey(["a"], [...g]));
  });

  it("labels in Hebrew and English", () => {
    expect(versionLabel({ stops: 3, minutes: 44.6 }, "he")).toBe("3 תחנות · 45 דק׳");
    expect(versionLabel({ stops: 3, minutes: 45 }, "en")).toBe("3 stops · 45 min");
    expect(versionLabel({ stops: 1, minutes: 20 }, "en")).toBe("1 stop · 20 min");
  });
  it("a line changed in place (the back-way swap) replaces the current version, adds none", () => {
    let s = recordVersion(emptyVersions<string>(), entry("a"));
    s = recordVersion(s, entry("b"));
    s = selectVersion(s, s.items[0].id);
    s = replaceCurrentVersion(s, entry("a-swapped", 3, 47));
    expect(s.items.map((v) => v.data)).toEqual(["a-swapped", "b"]);
    expect(s.currentId).toBe(s.items[0].id);
    expect(replaceCurrentVersion(emptyVersions<string>(), entry("x")).items).toEqual([]);
  });
});
