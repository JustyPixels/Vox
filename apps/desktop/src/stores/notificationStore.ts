import { create } from "zustand";

import {
  type GatewayServerEvent,
  isTauriRuntime,
  type NotificationPreferencesDto,
  notificationsGetPreferences,
  notificationsSendOs,
  notificationsUpdatePreferences,
} from "../lib/ipc";

export interface LiveNotificationItem {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  read: boolean;
  kind: "message" | "dm" | "mention" | "friend_request" | "call";
  channelId?: string;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferencesDto = {
  desktop_notifications: true,
  notification_sounds: true,
  show_message_previews: true,
  mentions_only: false,
  muted_community_ids: [],
  muted_channel_ids: [],
};

export interface NotificationEvalContext {
  currentUserId: string;
  userStatus: string;
  activeChannelId: string | null;
  windowFocused: boolean;
  preferences: NotificationPreferencesDto;
}

export interface NotificationEvalDecision {
  notifyOs: boolean;
  playSound: boolean;
  recordInApp: boolean;
  item?: Omit<LiveNotificationItem, "id" | "timestamp" | "read">;
}

export function evaluateNotificationRule(
  event: GatewayServerEvent,
  ctx: NotificationEvalContext,
): NotificationEvalDecision {
  const { preferences, currentUserId, userStatus, activeChannelId, windowFocused } = ctx;
  const isDnd = userStatus === "dnd";

  if (event.t === "MESSAGE_CREATE") {
    const msg = event.d;
    if (msg.author_id === currentUserId) {
      return { notifyOs: false, playSound: false, recordInApp: false };
    }

    const isDm = msg.community_id == null;
    const isMutedChannel = preferences.muted_channel_ids.includes(msg.channel_id);
    const isMutedCommunity =
      msg.community_id != null && preferences.muted_community_ids.includes(msg.community_id);

    if (isMutedChannel || isMutedCommunity) {
      return { notifyOs: false, playSound: false, recordInApp: false };
    }

    const isMention = msg.mentions_everyone || msg.mentioned_user_ids.includes(currentUserId);
    if (!isDm && preferences.mentions_only && !isMention) {
      return { notifyOs: false, playSound: false, recordInApp: false };
    }

    const bodyText = preferences.show_message_previews
      ? msg.content.trim() || (msg.attachments?.length ? "Sent an attachment" : "New message")
      : "New message";

    const title = isDm ? `DM from ${msg.author_display_name}` : msg.author_display_name;
    const isFocusedActiveChannel = windowFocused && activeChannelId === msg.channel_id;

    return {
      notifyOs: preferences.desktop_notifications && !isDnd && !isFocusedActiveChannel,
      playSound: preferences.notification_sounds && !isDnd && !isFocusedActiveChannel,
      recordInApp: true,
      item: {
        title,
        body: bodyText,
        kind: isDm ? "dm" : isMention ? "mention" : "message",
        channelId: msg.channel_id,
      },
    };
  }

  if (event.t === "FRIEND_REQUEST_CREATE") {
    const req = event.d;
    if (req.direction !== "incoming") {
      return { notifyOs: false, playSound: false, recordInApp: false };
    }
    return {
      notifyOs: preferences.desktop_notifications && !isDnd,
      playSound: preferences.notification_sounds && !isDnd,
      recordInApp: true,
      item: {
        title: "New Friend Request",
        body: `${req.display_name} (@${req.username}) sent you a friend request.`,
        kind: "friend_request",
      },
    };
  }

  if (event.t === "CALL_INCOMING") {
    const invite = event.d;
    if (invite.from_user_id === currentUserId) {
      return { notifyOs: false, playSound: false, recordInApp: false };
    }
    return {
      notifyOs: preferences.desktop_notifications && !isDnd,
      playSound: preferences.notification_sounds && !isDnd,
      recordInApp: true,
      item: {
        title: "Incoming Call",
        body: `${invite.from_display_name} is calling you.`,
        kind: "call",
        channelId: invite.call.channel_id,
      },
    };
  }

  return { notifyOs: false, playSound: false, recordInApp: false };
}

function playNotificationChime() {
  if (typeof window === "undefined") return;
  const AudioCtx = window.AudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  } catch {
    // Ignore autoplay or headless audio restrictions.
  }
}

interface NotificationStoreState {
  preferences: NotificationPreferencesDto;
  items: LiveNotificationItem[];
  loading: boolean;

  loadPreferences: () => Promise<void>;
  updatePreferences: (next: NotificationPreferencesDto) => Promise<void>;
  toggleMuteCommunity: (communityId: string) => Promise<void>;
  toggleMuteChannel: (channelId: string) => Promise<void>;
  markRead: (id: string) => void;
  markAllRead: () => void;
  handleGatewayEvent: (
    event: GatewayServerEvent,
    ctx: Omit<NotificationEvalContext, "preferences">,
  ) => void;
  sendTestNotification: () => Promise<void>;
  reset: () => void;
}

export const useNotificationStore = create<NotificationStoreState>((set, get) => ({
  preferences: DEFAULT_NOTIFICATION_PREFERENCES,
  items: [],
  loading: false,

  loadPreferences: async () => {
    if (!isTauriRuntime()) return;
    set({ loading: true });
    try {
      const prefs = await notificationsGetPreferences();
      set({ preferences: prefs, loading: false });
    } catch {
      set({ loading: false });
    }
  },

  updatePreferences: async (next) => {
    set({ preferences: next });
    if (!isTauriRuntime()) return;
    try {
      const saved = await notificationsUpdatePreferences(next);
      set({ preferences: saved });
    } catch {
      // Keep optimistic state if offline.
    }
  },

  toggleMuteCommunity: async (communityId) => {
    const cur = get().preferences;
    const exists = cur.muted_community_ids.includes(communityId);
    const muted_community_ids = exists
      ? cur.muted_community_ids.filter((id) => id !== communityId)
      : [...cur.muted_community_ids, communityId];
    await get().updatePreferences({ ...cur, muted_community_ids });
  },

  toggleMuteChannel: async (channelId) => {
    const cur = get().preferences;
    const exists = cur.muted_channel_ids.includes(channelId);
    const muted_channel_ids = exists
      ? cur.muted_channel_ids.filter((id) => id !== channelId)
      : [...cur.muted_channel_ids, channelId];
    await get().updatePreferences({ ...cur, muted_channel_ids });
  },

  markRead: (id) =>
    set((s) => ({
      items: s.items.map((item) => (item.id === id ? { ...item, read: true } : item)),
    })),

  markAllRead: () =>
    set((s) => ({
      items: s.items.map((item) => ({ ...item, read: true })),
    })),

  handleGatewayEvent: (event, ctx) => {
    const decision = evaluateNotificationRule(event, {
      ...ctx,
      preferences: get().preferences,
    });

    if (decision.recordInApp && decision.item) {
      const newItem: LiveNotificationItem = {
        ...decision.item,
        id:
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : String(Date.now()),
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        read: false,
      };
      set((s) => ({
        items: [newItem, ...s.items].slice(0, 100),
      }));
    }

    if (decision.playSound) {
      playNotificationChime();
    }

    if (decision.notifyOs && decision.item) {
      void notificationsSendOs(decision.item.title, decision.item.body).catch(() => {});
    }
  },

  sendTestNotification: async () => {
    if (get().preferences.notification_sounds) {
      playNotificationChime();
    }
    await notificationsSendOs("Vox Notification Test", "Desktop notifications are active.");
  },

  reset: () =>
    set({
      preferences: DEFAULT_NOTIFICATION_PREFERENCES,
      items: [],
      loading: false,
    }),
}));
