import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlanVersionsBar } from "@/components/planner/PlanVersionsBar";

afterEach(cleanup);
const items = [
  { id: 1, stops: 3, minutes: 45 },
  { id: 2, stops: 4, minutes: 58 },
];

describe("PlanVersionsBar", () => {
  it("shows a chip per version with stops and minutes; the current one is selected", () => {
    render(<PlanVersionsBar items={items} currentId={2} lang="en" onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "3 stops · 45 min" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "4 stops · 58 min" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("tapping a chip asks for that version", () => {
    const onSelect = vi.fn();
    render(<PlanVersionsBar items={items} currentId={2} lang="en" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "3 stops · 45 min" }));
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("speaks Hebrew", () => {
    render(<PlanVersionsBar items={items} currentId={1} lang="he" onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "3 תחנות · 45 דק׳" })).toBeTruthy();
  });
});
