// During a walk the way to the chat is visible with the sheet at rest.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WalkHud } from "@/components/walk/WalkHud";

afterEach(cleanup);

const chat = ({ open }: { open: boolean }) => (open ? <p>chat body</p> : <button type="button">pill</button>);

describe("the ask bar", () => {
  it("is there at rest and opens the full-screen chat", () => {
    render(<WalkHud lang="he" alert={null} stats={null} chat={chat} onDetails={() => {}} onEndWalk={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /שאלו את Traike/ }));
    expect(screen.getByTestId("walk-chat-screen")).toBeTruthy();
  });

  it("shows stroller mode as a glyph on the deck, with no chip; a tap explains it and can turn it off", () => {
    const off = vi.fn();
    render(<WalkHud lang="he" alert={null} stats={null} chat={chat} nextStop={{ name: "Park", minutes: 4 }} onDetails={() => {}} onEndWalk={() => {}} access={{ mode: "stroller", onRemove: off }} />);
    expect(screen.queryByTestId("walk-access-chip")).toBeNull();
    fireEvent.click(screen.getByTestId("walk-access-glyph"));
    expect(screen.getByTestId("walk-access-card").textContent).toContain("מסלול לעגלה: בלי מדרגות");
    expect(screen.getByTestId("walk-hud").getAttribute("data-sheet")).toBe("peek");
    fireEvent.click(screen.getByRole("button", { name: "לכבות" }));
    expect(off).toHaveBeenCalledWith(false);
    expect(screen.queryByTestId("walk-access-card")).toBeNull();
  });

  it("a mode that came from memory offers to forget it too", () => {
    const off = vi.fn();
    render(<WalkHud lang="he" alert={null} stats={null} nextStop={{ name: "Park", minutes: 4 }} onDetails={() => {}} onEndWalk={() => {}} access={{ mode: "stroller", fromMemory: true, onRemove: off }} />);
    fireEvent.click(screen.getByTestId("walk-access-glyph"));
    expect(screen.getByTestId("walk-access-card").textContent).toContain("זכרתי שיש לכם עגלה");
    fireEvent.click(screen.getByRole("button", { name: "לכבות ולשכוח" }));
    expect(off).toHaveBeenCalledWith(true);
  });
});
