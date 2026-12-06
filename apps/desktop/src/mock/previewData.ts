/**
 * Phase 2 — UI Foundation Preview Data
 *
 * IMPORTANT: All entities in this file are strictly local UI preview fixtures.
 * Real server persistence, authentication, presence, and media routing arrive in Phases 3–10.
 */

import type { MessageReaction, PresenceStatus } from "../components/ui";

export interface PreviewUser {
  id: string;
  username: string;
  displayName: string;
  color: string;
  status: PresenceStatus;
  customStatus?: string;
}

export interface PreviewChannel {
  id: string;
  communityId: string;
  name: string;
  kind: "text" | "voice";
  topic?: string;
  unread?: boolean;
  mentionCount?: number;
}

export interface PreviewMember {
  id: string;
  displayName: string;
  username: string;
  roleGroup: "Administrators" | "Moderators" | "Members";
  roleBadge?: string;
  color: string;
  status: PresenceStatus;
  customStatus?: string;
}

export interface PreviewCommunity {
  id: string;
  name: string;
  initials: string;
  description: string;
  accentColor: string;
  unreadCount?: number;
  hasUnread?: boolean;
  channels: PreviewChannel[];
  members: PreviewMember[];
}

export interface PreviewMessage {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  authorRole?: string;
  authorColor: string;
  timestamp: string;
  content: string;
  edited?: boolean;
  replyTo?: { authorName: string; snippet: string };
  reactions: MessageReaction[];
}

export interface PreviewDmThread {
  id: string;
  peerId: string;
  peerName: string;
  peerColor: string;
  peerStatus: PresenceStatus;
  lastMessagePreview: string;
  unreadCount: number;
}

export interface PreviewFriend {
  id: string;
  displayName: string;
  username: string;
  color: string;
  status: PresenceStatus;
  customStatus?: string;
  relation: "friend" | "pending_incoming" | "pending_outgoing" | "blocked";
}

export interface PreviewNotification {
  id: string;
  category: "mention" | "dm" | "friend_request" | "system";
  title: string;
  body: string;
  timestamp: string;
  read: boolean;
}

export const INITIAL_CURRENT_USER: PreviewUser = {
  id: "user-alex",
  username: "alex",
  displayName: "Alex Mercer",
  color: "#14b8a6",
  status: "online",
  customStatus: "Building Vox Phase 2",
};

export const PREVIEW_COMMUNITIES: PreviewCommunity[] = [
  {
    id: "comm-vox-core",
    name: "Vox Core",
    initials: "VC",
    description: "Self-hosted communication platform engineering & architecture.",
    accentColor: "#14b8a6",
    unreadCount: 2,
    hasUnread: true,
    channels: [
      {
        id: "ch-general",
        communityId: "comm-vox-core",
        name: "general",
        kind: "text",
        topic: "General community discussion & Phase 2 UI Foundation preview",
        unread: true,
        mentionCount: 2,
      },
      {
        id: "ch-architecture",
        communityId: "comm-vox-core",
        name: "architecture",
        kind: "text",
        topic: "Rust + Tauri v2 + LiveKit SFU + Coturn design notes",
      },
      {
        id: "ch-releases",
        communityId: "comm-vox-core",
        name: "releases",
        kind: "text",
        topic: "Verified milestone updates",
      },
      {
        id: "vc-lounge",
        communityId: "comm-vox-core",
        name: "Engineering Lounge",
        kind: "voice",
      },
      {
        id: "vc-standup",
        communityId: "comm-vox-core",
        name: "Daily Sync",
        kind: "voice",
      },
    ],
    members: [
      {
        id: "user-alex",
        displayName: "Alex Mercer",
        username: "alex",
        roleGroup: "Administrators",
        roleBadge: "Owner",
        color: "#14b8a6",
        status: "online",
        customStatus: "Building Vox Phase 2",
      },
      {
        id: "user-elena",
        displayName: "Elena Vance",
        username: "elena",
        roleGroup: "Moderators",
        roleBadge: "NetOps",
        color: "#38bdf8",
        status: "online",
        customStatus: "Testing Coturn relay",
      },
      {
        id: "user-marcus",
        displayName: "Marcus Chen",
        username: "mchen",
        roleGroup: "Members",
        color: "#f59e0b",
        status: "idle",
        customStatus: "Reviewing ADRs",
      },
      {
        id: "user-sara",
        displayName: "Sara Lindqvist",
        username: "sara",
        roleGroup: "Members",
        color: "#a855f7",
        status: "dnd",
      },
      {
        id: "user-devon",
        displayName: "Devon Brooks",
        username: "devon",
        roleGroup: "Members",
        color: "#64748b",
        status: "offline",
      },
    ],
  },
  {
    id: "comm-homelab",
    name: "Homelab Ops",
    initials: "HO",
    description: "Docker Compose, Caddy TLS, PostgreSQL backups, and VPS tuning.",
    accentColor: "#38bdf8",
    hasUnread: true,
    channels: [
      {
        id: "ch-homelab-chat",
        communityId: "comm-homelab",
        name: "self-hosting",
        kind: "text",
        topic: "Docker Compose & Caddy TLS tips",
        unread: true,
      },
      {
        id: "vc-homelab",
        communityId: "comm-homelab",
        name: "Server Room",
        kind: "voice",
      },
    ],
    members: [
      {
        id: "user-alex",
        displayName: "Alex Mercer",
        username: "alex",
        roleGroup: "Administrators",
        roleBadge: "Admin",
        color: "#14b8a6",
        status: "online",
      },
      {
        id: "user-elena",
        displayName: "Elena Vance",
        username: "elena",
        roleGroup: "Members",
        color: "#38bdf8",
        status: "online",
      },
    ],
  },
  {
    id: "comm-design",
    name: "Design Guild",
    initials: "DG",
    description: "Vox Obsidian & Alabaster design tokens and accessibility.",
    accentColor: "#a855f7",
    channels: [
      {
        id: "ch-tokens",
        communityId: "comm-design",
        name: "design-tokens",
        kind: "text",
        topic: "Color contrast, spacing, and Radix UI keyboard accessibility",
      },
      {
        id: "vc-critique",
        communityId: "comm-design",
        name: "UI Critique",
        kind: "voice",
      },
    ],
    members: [
      {
        id: "user-alex",
        displayName: "Alex Mercer",
        username: "alex",
        roleGroup: "Members",
        color: "#14b8a6",
        status: "online",
      },
      {
        id: "user-sara",
        displayName: "Sara Lindqvist",
        username: "sara",
        roleGroup: "Administrators",
        roleBadge: "Lead",
        color: "#a855f7",
        status: "dnd",
      },
    ],
  },
];

export const INITIAL_MESSAGES: Record<string, PreviewMessage[]> = {
  "ch-general": [
    {
      id: "msg-1",
      channelId: "ch-general",
      authorId: "user-elena",
      authorName: "Elena Vance",
      authorRole: "NetOps",
      authorColor: "#38bdf8",
      timestamp: "Today at 20:12",
      content:
        "Welcome to the Vox Phase 2 UI Foundation preview! All layout regions, Radix menus, and theme tokens are live locally.",
      reactions: [
        { emoji: "🚀", count: 3, reactedByMe: true },
        { emoji: "👍", count: 2, reactedByMe: false },
      ],
    },
    {
      id: "msg-2",
      channelId: "ch-general",
      authorId: "user-marcus",
      authorName: "Marcus Chen",
      authorColor: "#f59e0b",
      timestamp: "Today at 20:15",
      content:
        "Note that server persistence, authentication, and live WebSockets are not wired yet — those arrive in Phases 3–6.",
      replyTo: {
        authorName: "Elena Vance",
        snippet: "Welcome to the Vox Phase 2 UI Foundation preview!...",
      },
      reactions: [{ emoji: "✅", count: 2, reactedByMe: false }],
    },
    {
      id: "msg-3",
      channelId: "ch-general",
      authorId: "user-alex",
      authorName: "Alex Mercer",
      authorRole: "Owner",
      authorColor: "#14b8a6",
      timestamp: "Today at 20:18",
      content:
        "You can test Sending messages, Toggling reactions, Joining voice channels, switching Obsidian/Alabaster themes, and inspecting real Rust Core IPC in Settings → Diagnostics.",
      edited: true,
      reactions: [],
    },
  ],
  "ch-architecture": [
    {
      id: "msg-arch-1",
      channelId: "ch-architecture",
      authorId: "user-alex",
      authorName: "Alex Mercer",
      authorRole: "Owner",
      authorColor: "#14b8a6",
      timestamp: "Today at 19:40",
      content:
        "ADR-005 locks in Call-Level Hybrid Routing (1:1 P2P via Coturn, 4+ & community voice via LiveKit SFU) with a Native Rust Media Engine.",
      reactions: [{ emoji: "🦀", count: 4, reactedByMe: true }],
    },
  ],
  "ch-releases": [],
  "ch-homelab-chat": [
    {
      id: "msg-hl-1",
      channelId: "ch-homelab-chat",
      authorId: "user-elena",
      authorName: "Elena Vance",
      authorColor: "#38bdf8",
      timestamp: "Yesterday at 22:05",
      content:
        "Caddy + PostgreSQL 17 + LiveKit + Coturn Docker Compose blueprint is ready for Phase 3.",
      reactions: [],
    },
  ],
  "ch-tokens": [
    {
      id: "msg-des-1",
      channelId: "ch-tokens",
      authorId: "user-sara",
      authorName: "Sara Lindqvist",
      authorRole: "Lead",
      authorColor: "#a855f7",
      timestamp: "Today at 18:10",
      content:
        "Obsidian dark (#0B0E14) and Alabaster light (#FFFFFF) both target WCAG AA contrast.",
      reactions: [],
    },
  ],
  "dm-elena": [
    {
      id: "msg-dm-1",
      channelId: "dm-elena",
      authorId: "user-elena",
      authorName: "Elena Vance",
      authorColor: "#38bdf8",
      timestamp: "Today at 21:00",
      content: "Hey Alex, ready to test the 1:1 P2P call flow once Phase 8 lands!",
      reactions: [{ emoji: "👋", count: 1, reactedByMe: true }],
    },
  ],
  "dm-marcus": [
    {
      id: "msg-dm-2",
      channelId: "dm-marcus",
      authorId: "user-marcus",
      authorName: "Marcus Chen",
      authorColor: "#f59e0b",
      timestamp: "Yesterday at 16:30",
      content: "Shared the PostgreSQL UUIDv7 keyset pagination notes in #architecture.",
      reactions: [],
    },
  ],
};

export const PREVIEW_DMS: PreviewDmThread[] = [
  {
    id: "dm-elena",
    peerId: "user-elena",
    peerName: "Elena Vance",
    peerColor: "#38bdf8",
    peerStatus: "online",
    lastMessagePreview: "Ready to test 1:1 P2P once Phase 8 lands!",
    unreadCount: 1,
  },
  {
    id: "dm-marcus",
    peerId: "user-marcus",
    peerName: "Marcus Chen",
    peerColor: "#f59e0b",
    peerStatus: "idle",
    lastMessagePreview: "Shared the UUIDv7 notes in #architecture.",
    unreadCount: 0,
  },
];

export const PREVIEW_FRIENDS: PreviewFriend[] = [
  {
    id: "user-elena",
    displayName: "Elena Vance",
    username: "elena",
    color: "#38bdf8",
    status: "online",
    customStatus: "Testing Coturn relay",
    relation: "friend",
  },
  {
    id: "user-marcus",
    displayName: "Marcus Chen",
    username: "mchen",
    color: "#f59e0b",
    status: "idle",
    customStatus: "Reviewing ADRs",
    relation: "friend",
  },
  {
    id: "user-sara",
    displayName: "Sara Lindqvist",
    username: "sara",
    color: "#a855f7",
    status: "dnd",
    customStatus: "Deep focus",
    relation: "friend",
  },
  {
    id: "user-devon",
    displayName: "Devon Brooks",
    username: "devon",
    color: "#64748b",
    status: "offline",
    relation: "friend",
  },
  {
    id: "user-kai",
    displayName: "Kai Takahashi",
    username: "kai",
    color: "#22c55e",
    status: "online",
    relation: "pending_incoming",
  },
  {
    id: "user-spam",
    displayName: "Blocked User",
    username: "blocked_demo",
    color: "#ef4444",
    status: "offline",
    relation: "blocked",
  },
];

export const PREVIEW_NOTIFICATIONS: PreviewNotification[] = [
  {
    id: "notif-1",
    category: "mention",
    title: "Mention in #general (Vox Core)",
    body: "Elena Vance mentioned @alex in the Phase 2 UI Foundation preview thread.",
    timestamp: "10m ago",
    read: false,
  },
  {
    id: "notif-2",
    category: "dm",
    title: "Direct Message from Elena Vance",
    body: "Hey Alex, ready to test the 1:1 P2P call flow once Phase 8 lands!",
    timestamp: "25m ago",
    read: false,
  },
  {
    id: "notif-3",
    category: "friend_request",
    title: "Pending Friend Request",
    body: "Kai Takahashi (@kai) sent you a friend request (UI preview).",
    timestamp: "1h ago",
    read: true,
  },
];
