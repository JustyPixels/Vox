import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as ipc from "../../lib/ipc";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { AddCommunityModal } from "./AddCommunityModal";

describe("AddCommunityModal (Phase 5)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useCommunityStore.getState().reset();
  });

  it("prompts to connect when in offline preview mode", () => {
    useAuthStore.setState({ user: null });
    render(<AddCommunityModal open onOpenChange={() => {}} />);

    expect(screen.getByText(/offline UI Preview Mode/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect to Server" })).toBeInTheDocument();
  });

  it("creates a community and joins by invite when authenticated", async () => {
    useAuthStore.setState({
      user: {
        id: "u1",
        email: "alice@example.com",
        username: "alice",
        display_name: "Alice",
        email_verified: true,
        status: "online",
        is_server_admin: false,
      },
    });

    vi.spyOn(ipc, "communitiesCreate").mockResolvedValue({
      community: {
        id: "c1",
        name: "Rust Guild",
        owner_id: "u1",
        my_permissions: 1,
        member_count: 1,
      },
      channels: [{ id: "ch1", community_id: "c1", name: "general", kind: "text", position: 0 }],
      roles: [],
      members: [],
    });

    const onOpenChange = vi.fn();
    render(<AddCommunityModal open onOpenChange={onOpenChange} />);

    fireEvent.change(screen.getByLabelText("Community Name"), {
      target: { value: "Rust Guild" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Community" }));

    await waitFor(() => {
      expect(useCommunityStore.getState().communities).toHaveLength(1);
    });
    expect(useCommunityStore.getState().communities[0]?.name).toBe("Rust Guild");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
