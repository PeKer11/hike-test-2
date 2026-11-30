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

  it("shows the stroller chip while that mode is on, and one tap turns it off", () => {
    const off = vi.fn();
    render(<WalkHud lang="he" alert={null} stats={null} chat={chat} onDetails={() => {}} onEndWalk={() => {}} access={{ mode: "stroller", onRemove: off }} />);
    fireEvent.click(screen.getByTestId("walk-access-chip"));
    expect(off).toHaveBeenCalled();
  });
});
