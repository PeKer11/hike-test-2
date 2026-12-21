import { describe, expect, it } from "vitest";

import { decideSwipe, swipeDestination, swipeStartAllowed } from "@/lib/shell/tab-swipe";

describe("decideSwipe", () => {
  it("finger left is next, finger right is previous", () => {
    expect(decideSwipe({ dx: -80, dy: 5, ms: 200, touches: 1 })).toBe("next");
    expect(decideSwipe({ dx: 80, dy: -5, ms: 200, touches: 1 })).toBe("prev");
  });
  it("needs at least 64px", () => {
    expect(decideSwipe({ dx: -63, dy: 0, ms: 100, touches: 1 })).toBe("none");
    expect(decideSwipe({ dx: -64, dy: 0, ms: 100, touches: 1 })).toBe("next");
  });
  it("needs to be clearly horizontal (dx > 1.6 dy)", () => {
    expect(decideSwipe({ dx: -100, dy: 70, ms: 100, touches: 1 })).toBe("none");
    expect(decideSwipe({ dx: -100, dy: 62, ms: 100, touches: 1 })).toBe("next");
    expect(decideSwipe({ dx: -100, dy: 62.5, ms: 100, touches: 1 })).toBe("none");
  });
  it("must be quick (under 700ms) and a single touch", () => {
    expect(decideSwipe({ dx: -100, dy: 0, ms: 700, touches: 1 })).toBe("none");
    expect(decideSwipe({ dx: -100, dy: 0, ms: 699, touches: 1 })).toBe("next");
    expect(decideSwipe({ dx: -100, dy: 0, ms: 100, touches: 2 })).toBe("none");
  });
});

describe("decideSwipe in Hebrew", () => {
  it("mirrors: the bar runs right to left, so a swipe right brings the next tab and a swipe left the previous one", () => {
    expect(decideSwipe({ dx: 80, dy: 5, ms: 200, touches: 1 }, true)).toBe("next");
    expect(decideSwipe({ dx: -80, dy: 5, ms: 200, touches: 1 }, true)).toBe("prev");
    expect(decideSwipe({ dx: 40, dy: 0, ms: 200, touches: 1 }, true)).toBe("none");
  });
});

describe("swipeDestination", () => {
  it("walks the five tabs in bar order, with no wrap-around", () => {
    expect(swipeDestination("home", "next", true)).toBe("plan");
    expect(swipeDestination("plan", "prev", true)).toBe("home");
    expect(swipeDestination("home", "prev", true)).toBeNull();
    expect(swipeDestination("me", "next", true)).toBeNull();
    expect(swipeDestination("plan", "next", true)).toBe("walk");
    expect(swipeDestination("walks", "next", true)).toBe("me");
  });
  it("skips Walk when no walk is live", () => {
    expect(swipeDestination("plan", "next", false)).toBe("walks");
    expect(swipeDestination("walks", "prev", false)).toBe("plan");
  });
  it("treats Friends as part of Walks", () => {
    expect(swipeDestination("social", "next", false)).toBe("me");
    expect(swipeDestination("social", "prev", false)).toBe("plan");
  });
  it("does nothing for the direction none", () => {
    expect(swipeDestination("home", "none", true)).toBeNull();
  });
});

function el(html: string): Element {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.appendChild(host);
  return host.querySelector("#t")!;
}

describe("swipeStartAllowed", () => {
  it("allows a plain area", () => {
    expect(swipeStartAllowed(el('<p id="t">x</p>'))).toBe(true);
  });
  it("refuses the map, inputs, sliders, selects, editable areas and dialogs", () => {
    expect(swipeStartAllowed(el('<div class="tk-plan-map"><span id="t"></span></div>'))).toBe(false);
    expect(swipeStartAllowed(el('<div class="leaflet-container"><span id="t"></span></div>'))).toBe(false);
    expect(swipeStartAllowed(el('<input id="t" />'))).toBe(false);
    expect(swipeStartAllowed(el('<textarea id="t"></textarea>'))).toBe(false);
    expect(swipeStartAllowed(el('<select id="t"></select>'))).toBe(false);
    expect(swipeStartAllowed(el('<input id="t" type="range" />'))).toBe(false);
    expect(swipeStartAllowed(el('<div contenteditable="true"><b id="t"></b></div>'))).toBe(false);
    expect(swipeStartAllowed(el('<div role="dialog"><b id="t"></b></div>'))).toBe(false);
    expect(swipeStartAllowed(el('<div data-no-tab-swipe><b id="t"></b></div>'))).toBe(false);
  });
  it("refuses a null target", () => {
    expect(swipeStartAllowed(null)).toBe(false);
  });
});
