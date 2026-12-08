import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantSettings } from "@/components/assistant/AssistantSettings";

afterEach(cleanup);

describe("model and depth choices in the chat settings", () => {
  it("are hidden unless the walker is signed in", () => {
    render(<AssistantSettings defaults={{}} onChange={vi.fn()} lang="en" />);
    expect(screen.queryByTestId("model-settings")).toBeNull();
  });
  it("English: plain names, the note only under Advanced, taps save the choice", () => {
    const onChange = vi.fn();
    const { rerender } = render(<AssistantSettings defaults={{}} onChange={onChange} lang="en" modelChoice />);
    expect(screen.getByRole("button", { name: "Regular" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Auto" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText(/uses your daily allowance 2x as fast/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/Sonnet|Opus/);
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    expect(onChange).toHaveBeenCalledWith({ model: "advanced" });
    fireEvent.click(screen.getByRole("button", { name: "Deepest" }));
    expect(onChange).toHaveBeenCalledWith({ depth: "deepest" });
    rerender(<AssistantSettings defaults={{ model: "advanced" }} onChange={onChange} lang="en" modelChoice />);
    expect(screen.getByText("Smarter, slower, uses your daily allowance 2x as fast")).toBeTruthy();
  });
  it("Hebrew names", () => {
    render(<AssistantSettings defaults={{ model: "advanced" }} onChange={vi.fn()} lang="he" modelChoice />);
    for (const name of ["רגיל", "מתקדם", "אוטומטי", "מהיר", "מעמיק", "מעמיק מאוד"]) expect(screen.getAllByRole("button", { name }).length).toBeGreaterThan(0);
    expect(screen.getByText("חכם יותר, איטי יותר, צורך את המכסה היומית פי 2")).toBeTruthy();
  });
});
