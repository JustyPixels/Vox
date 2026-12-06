import { create } from "zustand";

import type { PresenceStatus } from "../components/ui";
import {
  INITIAL_CURRENT_USER,
  INITIAL_MESSAGES,
  PREVIEW_COMMUNITIES,
  PREVIEW_DMS,
  PREVIEW_FRIENDS,
  PREVIEW_NOTIFICATIONS,
  type PreviewMessage,
  type PreviewNotification,
  type PreviewUser,
} from "../mock/previewData";

export type HomeView = "friends" | "notifications" | "dm";
export type ViewMode = "normal" | "loading" | "error" | "empty";
export type SettingsTab = "appearance" | "account" | "voice" | "notifications" | "diagnostics";
export type FriendsTab = "online" | "all" | "pending" | "blocked";
export type RoutingPreference = "automatic" | "prefer_p2p" | "prefer_sfu";

interface VoiceSessionPreview {
  channelId: string;
  channelName: string;
  communityName: string;
  muted: boolean;
  deafened: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
}

interface UiState {
  currentUser: PreviewUser;
  activeScope: "home" | string;
  homeView: HomeView;
  activeChannelId: string;
  activeDmId: string;
  memberListOpen: boolean;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  addCommunityModalOpen: boolean;
  viewMode: ViewMode;
  friendsTab: FriendsTab;
  searchQuery: string;
  replyToMessageId: string | null;
  messagesByChannel: Record<string, PreviewMessage[]>;
  notifications: PreviewNotification[];
  voiceSession: VoiceSessionPreview | null;
  // Local settings preview state
  routingPreference: RoutingPreference;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  desktopNotifications: boolean;
  notificationSounds: boolean;
  showMessagePreviews: boolean;

  // Actions
  selectHome: (view?: HomeView) => void;
  selectCommunity: (communityId: string) => void;
  selectChannel: (channelId: string) => void;
  selectDm: (dmId: string) => void;
  openDmWithPeer: (peerId: string) => void;
  toggleMemberList: () => void;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  setSettingsTab: (tab: SettingsTab) => void;
  setAddCommunityModalOpen: (open: boolean) => void;
  setViewMode: (mode: ViewMode) => void;
  setFriendsTab: (tab: FriendsTab) => void;
  setSearchQuery: (query: string) => void;
  setReplyToMessageId: (id: string | null) => void;
  setUserStatus: (status: PresenceStatus) => void;
  sendPreviewMessage: (channelId: string, content: string) => void;
  toggleReaction: (channelId: string, messageId: string, emoji: string) => void;
  joinVoiceChannel: (channelId: string, channelName: string, communityName: string) => void;
  leaveVoiceChannel: () => void;
  toggleMute: () => void;
  toggleDeafen: () => void;
  toggleCamera: () => void;
  toggleScreenShare: () => void;
  markAllNotificationsRead: () => void;
  setRoutingPreference: (pref: RoutingPreference) => void;
  setVoiceToggle: (
    key: "noiseSuppression" | "echoCancellation" | "autoGainControl",
    value: boolean,
  ) => void;
  setNotificationToggle: (
    key: "desktopNotifications" | "notificationSounds" | "showMessagePreviews",
    value: boolean,
  ) => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  currentUser: INITIAL_CURRENT_USER,
  activeScope: "comm-vox-core",
  homeView: "friends",
  activeChannelId: "ch-general",
  activeDmId: PREVIEW_DMS[0]?.id ?? "dm-elena",
  memberListOpen: true,
  settingsOpen: false,
  settingsTab: "appearance",
  addCommunityModalOpen: false,
  viewMode: "normal",
  friendsTab: "online",
  searchQuery: "",
  replyToMessageId: null,
  messagesByChannel: INITIAL_MESSAGES,
  notifications: PREVIEW_NOTIFICATIONS,
  voiceSession: null,
  routingPreference: "automatic",
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  desktopNotifications: true,
  notificationSounds: true,
  showMessagePreviews: false,

  selectHome: (view) =>
    set((state) => ({
      activeScope: "home",
      homeView: view ?? state.homeView,
      searchQuery: "",
      replyToMessageId: null,
    })),

  selectCommunity: (communityId) => {
    const community = PREVIEW_COMMUNITIES.find((c) => c.id === communityId);
    const firstChannel = community?.channels[0];
    set({
      activeScope: communityId,
      activeChannelId: firstChannel?.id ?? "ch-general",
      searchQuery: "",
      replyToMessageId: null,
    });
  },

  selectChannel: (channelId) =>
    set({
      activeChannelId: channelId,
      searchQuery: "",
      replyToMessageId: null,
    }),

  selectDm: (dmId) =>
    set({
      activeScope: "home",
      homeView: "dm",
      activeDmId: dmId,
      searchQuery: "",
      replyToMessageId: null,
    }),

  openDmWithPeer: (peerId) => {
    const existing = PREVIEW_DMS.find((d) => d.peerId === peerId);
    if (existing) {
      set({
        activeScope: "home",
        homeView: "dm",
        activeDmId: existing.id,
        searchQuery: "",
        replyToMessageId: null,
      });
    } else {
      set({
        activeScope: "home",
        homeView: "dm",
        activeDmId: PREVIEW_DMS[0]?.id ?? "dm-elena",
      });
    }
  },

  toggleMemberList: () => set((state) => ({ memberListOpen: !state.memberListOpen })),
  openSettings: (tab) =>
    set((state) => ({
      settingsOpen: true,
      settingsTab: tab ?? state.settingsTab,
    })),
  closeSettings: () => set({ settingsOpen: false }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  setAddCommunityModalOpen: (open) => set({ addCommunityModalOpen: open }),
  setViewMode: (mode) => set({ viewMode: mode }),
  setFriendsTab: (tab) => set({ friendsTab: tab }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setReplyToMessageId: (id) => set({ replyToMessageId: id }),

  setUserStatus: (status) =>
    set((state) => ({
      currentUser: { ...state.currentUser, status },
    })),

  sendPreviewMessage: (channelId, content) => {
    const trimmed = content.trim();
    if (!trimmed) return;

    const { currentUser, replyToMessageId, messagesByChannel } = get();
    const existing = messagesByChannel[channelId] ?? [];
    const replyTarget = replyToMessageId
      ? existing.find((m) => m.id === replyToMessageId)
      : undefined;

    const nextMsg: PreviewMessage = {
      id: `msg-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      channelId,
      authorId: currentUser.id,
      authorName: currentUser.displayName,
      authorRole: "Owner",
      authorColor: currentUser.color,
      timestamp: "Just now (Preview)",
      content: trimmed,
      replyTo: replyTarget
        ? {
            authorName: replyTarget.authorName,
            snippet: replyTarget.content.slice(0, 64),
          }
        : undefined,
      reactions: [],
    };

    set({
      messagesByChannel: {
        ...messagesByChannel,
        [channelId]: [...existing, nextMsg],
      },
      replyToMessageId: null,
    });
  },

  toggleReaction: (channelId, messageId, emoji) =>
    set((state) => {
      const list = state.messagesByChannel[channelId] ?? [];
      const updated = list.map((msg) => {
        if (msg.id !== messageId) return msg;
        const found = msg.reactions.find((r) => r.emoji === emoji);
        if (!found) {
          return {
            ...msg,
            reactions: [...msg.reactions, { emoji, count: 1, reactedByMe: true }],
          };
        }
        const nextReactions = msg.reactions
          .map((r) =>
            r.emoji === emoji
              ? {
                  ...r,
                  reactedByMe: !r.reactedByMe,
                  count: r.reactedByMe ? r.count - 1 : r.count + 1,
                }
              : r,
          )
          .filter((r) => r.count > 0);
        return { ...msg, reactions: nextReactions };
      });
      return {
        messagesByChannel: { ...state.messagesByChannel, [channelId]: updated },
      };
    }),

  joinVoiceChannel: (channelId, channelName, communityName) =>
    set((state) => ({
      activeChannelId: channelId,
      voiceSession: {
        channelId,
        channelName,
        communityName,
        muted: state.voiceSession?.muted ?? false,
        deafened: state.voiceSession?.deafened ?? false,
        cameraOn: false,
        screenSharing: false,
      },
    })),

  leaveVoiceChannel: () => set({ voiceSession: null }),

  toggleMute: () =>
    set((state) => ({
      voiceSession: state.voiceSession
        ? { ...state.voiceSession, muted: !state.voiceSession.muted }
        : {
            channelId: "local-preview",
            channelName: "Idle",
            communityName: "Vox",
            muted: true,
            deafened: false,
            cameraOn: false,
            screenSharing: false,
          },
    })),

  toggleDeafen: () =>
    set((state) => ({
      voiceSession: state.voiceSession
        ? {
            ...state.voiceSession,
            deafened: !state.voiceSession.deafened,
            muted: !state.voiceSession.deafened ? true : state.voiceSession.muted,
          }
        : null,
    })),

  toggleCamera: () =>
    set((state) => ({
      voiceSession: state.voiceSession
        ? { ...state.voiceSession, cameraOn: !state.voiceSession.cameraOn }
        : null,
    })),

  toggleScreenShare: () =>
    set((state) => ({
      voiceSession: state.voiceSession
        ? { ...state.voiceSession, screenSharing: !state.voiceSession.screenSharing }
        : null,
    })),

  markAllNotificationsRead: () =>
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, read: true })),
    })),

  setRoutingPreference: (pref) => set({ routingPreference: pref }),
  setVoiceToggle: (key, value) => set({ [key]: value }),
  setNotificationToggle: (key, value) => set({ [key]: value }),
}));

export const getFriendPreviewCount = (): number =>
  PREVIEW_FRIENDS.filter((f) => f.relation === "friend" && f.status !== "offline").length;
