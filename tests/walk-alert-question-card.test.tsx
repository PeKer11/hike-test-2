import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WalkAlertCard, type WalkAlert } from "@/components/walk/WalkAlertCard";
import { questionCard } from "@/lib/walk/companion/companion-glue";
import type { Candidate } from "@/lib/walk/companion/companion-types";

afterEach(cleanup);

function question(n: number, extra: Partial<WalkAlert> = {}): { alert: WalkAlert; clicks: ReturnType<typeof vi.fn>[] } {
  const clicks = Array.from({ length: n }, () => vi.fn());
  return {
    clicks,
    alert: {
      id: "q",
      tone: "info",
      variant: "question",
      title: "Coffee time? There is a cafe 120 m ahead on your route, right by the next turn",
      actions: clicks.map((onClick, i) => ({ label: `Answer ${i + 1}`, onClick, primary: i === 0 })),
      ...extra,
    },
  };
}

describe("compact question card", () => {
  it("puts two answers in one row and clamps the title to two lines", () => {
    const { alert } = question(2, { onDismiss: vi.fn() });
    render(<WalkAlertCard alert={alert} />);
    const row = screen.getByText("Answer 1").parentElement!;
    expect(row.className).toContain("flex gap-2");
    expect(row.className).not.toContain("flex-col");
    expect(row.contains(screen.getByText("Answer 2"))).toBe(true);
    expect(screen.getByText(/Coffee time/).className).toContain("line-clamp-2");
    expect(screen.queryByTestId("question-more")).toBeNull();
  });

  it("keeps every answer: the third and fourth sit behind More and expand in place", () => {
    const { alert, clicks } = question(4);
    render(<WalkAlertCard alert={alert} />);
    expect(screen.queryByText("Answer 3")).toBeNull();
    expect(screen.getByText("Answer 1")).toBeTruthy();
    expect(screen.getByText("Answer 2")).toBeTruthy();
    fireEvent.click(screen.getByTestId("question-more"));
    expect(screen.queryByTestId("question-more")).toBeNull();
    fireEvent.click(screen.getByText("Answer 3"));
    fireEvent.click(screen.getByText("Answer 4"));
    expect(clicks[2]).toHaveBeenCalledTimes(1);
    expect(clicks[3]).toHaveBeenCalledTimes(1);
  });

  it("uses the words it is given for More and the X", () => {
    const { alert } = question(3, { onDismiss: vi.fn(), moreLabel: "עוד", dismissLabel: "לא עכשיו" });
    render(<WalkAlertCard alert={alert} />);
    expect(screen.getByText("עוד")).toBeTruthy();
    expect(screen.getByLabelText("לא עכשיו")).toBeTruthy();
  });

  it("the X calls onDismiss and answers nothing; no X without onDismiss", () => {
    const onDismiss = vi.fn();
    const { alert, clicks } = question(2, { onDismiss });
    const view = render(<WalkAlertCard alert={alert} />);
    fireEvent.click(screen.getByTestId("question-dismiss"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    clicks.forEach((c) => expect(c).not.toHaveBeenCalled());
    view.unmount();
    render(<WalkAlertCard alert={question(2).alert} />);
    expect(screen.queryByTestId("question-dismiss")).toBeNull();
  });

  it("still shows the data credit", () => {
    render(<WalkAlertCard alert={question(2, { footnote: "Weather data by Open-Meteo.com" }).alert} />);
    expect(screen.getByText(/Open-Meteo/)).toBeTruthy();
  });
});

describe("questionCard notNowId", () => {
  const cand = (answers: Candidate["answers"]): Candidate => ({ kind: "habit-coffee", urgency: 1, value: 0.5, answers, expiresAtMs: 1, context: {} });
  it("finds the Not now answer so the X can record it", () => {
    const card = questionCard(
      cand([
        { id: "take-me", label: "answer.takeMe", operator: { op: "find-amenity", kind: "cafe" } },
        { id: "not-now", label: "answer.notNow", operator: { op: "dismiss" } },
      ]),
      "en",
      1,
    );
    expect(card.notNowId).toBe("not-now");
  });
  it("is undefined when there is none", () => {
    const card = questionCard(cand([{ id: "ok", label: "answer.ok", operator: { op: "dismiss" } }]), "en", 1);
    expect(card.notNowId).toBeUndefined();
  });
});

describe("a question with 2-3 places to choose between", () => {
  it("shows every option one under the other (first primary) and keeps the other answers behind More", () => {
    const { alert, clicks } = question(5, { optionCount: 3 });
    render(<WalkAlertCard alert={alert} />);
    const row = screen.getByText("Answer 1").parentElement!;
    expect(row.className).toContain("flex-col");
    for (const n of [1, 2, 3]) expect(row.contains(screen.getByText(`Answer ${n}`))).toBe(true);
    expect(screen.getByText("Answer 1").className).toContain("r58-primary");
    expect(screen.getByText("Answer 3").className).not.toContain("r58-primary");
    expect(screen.queryByText("Answer 4")).toBeNull();
    fireEvent.click(screen.getByText("Answer 3"));
    expect(clicks[2]).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("question-more"));
    expect(screen.getByText("Answer 5")).toBeTruthy();
  });

  it("a single option is the ordinary row", () => {
    const { alert } = question(3, { optionCount: 1 });
    render(<WalkAlertCard alert={alert} />);
    expect(screen.getByText("Answer 1").parentElement!.className).not.toContain("flex-col");
  });
});

describe("the plain card with named places", () => {
  it("gives each place its own full row, and leaves the short answers side by side under them", () => {
    const { alert } = question(4, { variant: undefined, optionCount: 2 });
    render(<WalkAlertCard alert={alert} />);
    expect(screen.getByText("Answer 1").className).toContain("basis-full");
    expect(screen.getByText("Answer 2").className).toContain("basis-full");
    expect(screen.getByText("Answer 3").className).not.toContain("basis-full");
    expect(screen.getByText("Answer 4").className).not.toContain("basis-full");
  });
});
