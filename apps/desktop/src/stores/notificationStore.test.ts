import { beforeEach, describe, expect, it } from "vitest";

import type { GatewayServerEvent, MessageDto } from "../lib/ipc";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  evaluateNotificationRule,
  useNotificationStore,
} from "./notificationStore";

function sampleMessage(overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: "msg-1",
    channel_id: "ch-1",
    community_id: "comm-1",
    author_id: "user-2",
    author_username: "bob",
    author_display_name: "Bob",
    reply_to_id: null,
    reply_preview: null,
    client_nonce: null,
    content: "Hello @alice!",
    mentions_everyone: false,
    mentioned_user_ids: [],
    reactions: [],
    attachments: [],
    edited_at: null,
    deleted_at: null,
    created_at: "2026-12-05T12:00:00Z",
    ...overrides,
  };
}

describe("notificationStore & rules", () => {
  beforeEach(() => {
    useNotificationStore.getState().reset();
  });

  it("suppresses OS notifications and sound when user is in Do Not Disturb", () => {
    const event: GatewayServerEvent = {
      t: "MESSAGE_CREATE",
      d: sampleMessage({ community_id: null }),
    };
    const res = evaluateNotificationRule(event, {
      currentUserId: "user-1",
      userStatus: "dnd",
      activeChannelId: "other-ch",
      windowFocused: false,
      preferences: DEFAULT_NOTIFICATION_PREFERENCES,
    });
    expect(res.notifyOs).toBe(false);
    expect(res.playSound).toBe(false);
    expect(res.recordInApp).toBe(true);
  });

  it("suppresses notifications for muted communities and muted channels", () => {
    const msgEvent: GatewayServerEvent = {
      t: "MESSAGE_CREATE",
      d: sampleMessage({ community_id: "comm-muted", channel_id: "ch-1" }),
    };
    const resComm = evaluateNotificationRule(msgEvent, {
      currentUserId: "user-1",
      userStatus: "online",
      activeChannelId: null,
      windowFocused: false,
      preferences: {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        muted_community_ids: ["comm-muted"],
      },
    });
    expect(resComm.notifyOs).toBe(false);
    expect(resComm.recordInApp).toBe(false);

    const resChan = evaluateNotificationRule(
      { t: "MESSAGE_CREATE", d: sampleMessage({ channel_id: "ch-muted" }) },
      {
        currentUserId: "user-1",
        userStatus: "online",
        activeChannelId: null,
        windowFocused: false,
        preferences: {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          muted_channel_ids: ["ch-muted"],
        },
      },
    );
    expect(resChan.notifyOs).toBe(false);
    expect(resChan.recordInApp).toBe(false);
  });

  it("enforces mentions_only in communities while still allowing DMs", () => {
    const nonMention = evaluateNotificationRule(
      { t: "MESSAGE_CREATE", d: sampleMessage({ mentioned_user_ids: [] }) },
      {
        currentUserId: "user-1",
        userStatus: "online",
        activeChannelId: null,
        windowFocused: false,
        preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, mentions_only: true },
      },
    );
    expect(nonMention.notifyOs).toBe(false);
    expect(nonMention.recordInApp).toBe(false);

    const mention = evaluateNotificationRule(
      { t: "MESSAGE_CREATE", d: sampleMessage({ mentioned_user_ids: ["user-1"] }) },
      {
        currentUserId: "user-1",
        userStatus: "online",
        activeChannelId: null,
        windowFocused: false,
        preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, mentions_only: true },
      },
    );
    expect(mention.notifyOs).toBe(true);
    expect(mention.item?.kind).toBe("mention");

    const dm = evaluateNotificationRule(
      { t: "MESSAGE_CREATE", d: sampleMessage({ community_id: null }) },
      {
        currentUserId: "user-1",
        userStatus: "online",
        activeChannelId: null,
        windowFocused: false,
        preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, mentions_only: true },
      },
    );
    expect(dm.notifyOs).toBe(true);
    expect(dm.item?.kind).toBe("dm");
  });

  it("redacts message body when show_message_previews is false and records in-app notifications", () => {
    useNotificationStore.setState({
      preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, show_message_previews: false },
    });
    useNotificationStore.getState().handleGatewayEvent(
      {
        t: "MESSAGE_CREATE",
        d: sampleMessage({ community_id: null, content: "Secret DM body" }),
      },
      {
        currentUserId: "user-1",
        userStatus: "online",
        activeChannelId: null,
        windowFocused: false,
      },
    );

    const items = useNotificationStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0].body).toBe("New message");
    expect(items[0].read).toBe(false);

    useNotificationStore.getState().markAllRead();
    expect(useNotificationStore.getState().items[0].read).toBe(true);
  });
});
