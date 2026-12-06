import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  MessageCard,
  VoiceControls,
  VoxTooltipProvider,
} from "../components/ui";

describe("Vox UI Primitives", () => {
  it("renders Button variants and disables when loading", () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" loading onClick={onClick}>
        Save Changes
      </Button>,
    );

    const btn = screen.getByRole("button", { name: /save changes/i });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("renders Input with label and error alert", () => {
    render(<Input label="Server URL" error="Invalid URL format" />);
    const input = screen.getByLabelText("Server URL");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Invalid URL format");
  });

  it("renders ConfirmDialog and invokes onConfirm", () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Leave Community?"
        description="You can rejoin anytime."
        confirmLabel="Leave"
        destructive
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("renders LoadingState, ErrorState with retry, and EmptyState", () => {
    const onRetry = vi.fn();
    const { rerender } = render(<LoadingState label="Fetching history..." />);
    expect(screen.getByRole("status")).toHaveTextContent("Fetching history...");

    rerender(<ErrorState message="Server unreachable" onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Server unreachable");
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<EmptyState title="No messages" description="Start the conversation." />);
    expect(screen.getByText("No messages")).toBeInTheDocument();
  });

  it("renders MessageCard and handles reaction toggle", () => {
    const onToggleReaction = vi.fn();
    render(
      <MessageCard
        id="m-1"
        authorName="Elena Vance"
        timestamp="20:15"
        content="Hello Vox!"
        reactions={[{ emoji: "🚀", count: 2, reactedByMe: false }]}
        onToggleReaction={onToggleReaction}
      />,
    );

    expect(screen.getByText("Hello Vox!")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /🚀/i }));
    expect(onToggleReaction).toHaveBeenCalledWith("m-1", "🚀");
  });

  it("renders VoiceControls and fires mute, deafen, and disconnect callbacks", () => {
    const onToggleMute = vi.fn();
    const onToggleDeafen = vi.fn();
    const onDisconnect = vi.fn();

    render(
      <VoxTooltipProvider>
        <VoiceControls
          muted={false}
          deafened={false}
          onToggleMute={onToggleMute}
          onToggleDeafen={onToggleDeafen}
          onDisconnect={onDisconnect}
        />
      </VoxTooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    fireEvent.click(screen.getByRole("button", { name: "Deafen" }));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect Voice" }));

    expect(onToggleMute).toHaveBeenCalledTimes(1);
    expect(onToggleDeafen).toHaveBeenCalledTimes(1);
    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });
});
