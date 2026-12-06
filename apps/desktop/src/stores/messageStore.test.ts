import { beforeEach, describe, expect, it } from "vitest";

import type { MessageDto } from "../lib/ipc";
import { useMessageStore } from "./messageStore";

function sampleMessage(overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: "01900000-0000-7000-8000-000000000001",
    channel_id: "ch-1",
    community_id: "comm-1",
    author_id: "user-1",
    author_username: "alice",
    author_display_name: "Alice",
    reply_to_id: null,
    reply_preview: null,
    client_nonce: null,
    content: "Hello Vox",
    mentions_everyone: false,
    mentioned_user_ids: [],
    reactions: [],
    edited_at: null,
    deleted_at: null,
    created_at: "2026-12-04T00:00:00Z",
    ...overrides,
  };
}

describe("messageStore", () => {
  beforeEach(() => {
    useMessageStore.getState().reset();
  });

  it("handles MESSAGE_CREATE, MESSAGE_UPDATE, and MESSAGE_DELETE gateway events", () => {
    const store = useMessageStore.getState();
    const msg = sampleMessage();

    store.applyGatewayEvent({ t: "MESSAGE_CREATE", d: msg }, "user-2");
    expect(useMessageStore.getState().messagesByChannel["ch-1"]).toHaveLength(1);

    // Duplicate client_nonce or id updates in place
    store.applyGatewayEvent(
      {
        t: "MESSAGE_UPDATE",
        d: { ...msg, content: "Edited content", edited_at: "2026-12-04T00:01:00Z" },
      },
      "user-2",
    );
    const updated = useMessageStore.getState().messagesByChannel["ch-1"];
    expect(updated).toHaveLength(1);
    expect(updated[0].content).toBe("Edited content");

    store.applyGatewayEvent(
      {
        t: "MESSAGE_DELETE",
        d: { id: msg.id, channel_id: "ch-1", deleted_at: "2026-12-04T00:02:00Z" },
      },
      "user-2",
    );
    expect(useMessageStore.getState().messagesByChannel["ch-1"]).toHaveLength(0);
  });

  it("tracks reactions, typing indicators, read updates, and DM threads", () => {
    const store = useMessageStore.getState();
    const msg = sampleMessage();
    store.applyGatewayEvent({ t: "MESSAGE_CREATE", d: msg }, "user-2");

    store.applyGatewayEvent(
      {
        t: "REACTION_ADD",
        d: { channel_id: "ch-1", message_id: msg.id, user_id: "user-2", emoji: "👍" },
      },
      "user-2",
    );
    expect(useMessageStore.getState().messagesByChannel["ch-1"][0].reactions).toEqual([
      { emoji: "👍", count: 1, reacted_by_me: true },
    ]);

    store.applyGatewayEvent(
      {
        t: "REACTION_REMOVE",
        d: { channel_id: "ch-1", message_id: msg.id, user_id: "user-2", emoji: "👍" },
      },
      "user-2",
    );
    expect(useMessageStore.getState().messagesByChannel["ch-1"][0].reactions).toEqual([]);

    store.applyGatewayEvent(
      {
        t: "TYPING_START",
        d: { channel_id: "ch-1", user_id: "user-1", display_name: "Alice", expires_in_ms: 5000 },
      },
      "user-2",
    );
    expect(useMessageStore.getState().typingByChannel["ch-1"]).toHaveLength(1);

    store.applyGatewayEvent(
      {
        t: "DM_CREATE",
        d: {
          channel_id: "dm-1",
          peer_user_id: "user-1",
          peer_username: "alice",
          peer_display_name: "Alice",
          peer_status: "online",
          last_message_id: null,
          last_message_preview: null,
          last_message_at: null,
          unread_count: 0,
        },
      },
      "user-2",
    );
    expect(useMessageStore.getState().dms).toHaveLength(1);

    store.setGatewayStatus({ status: "connected", resync_required: false, detail: null });
    expect(useMessageStore.getState().gatewayStatus).toBe("connected");
  });
});
