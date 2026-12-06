import { create } from "zustand";

import {
  channelsMarkRead,
  dmsList,
  dmsOpen,
  messagesAddReaction,
  messagesDelete,
  messagesEdit,
  messagesList,
  messagesRemoveReaction,
  messagesSend,
  messagesSendTyping,
  outboxList,
  outboxRemove,
  readStatesList,
  type DmThreadDto,
  type GatewayServerEvent,
  type GatewayStatusPayload,
  type MessageDto,
  type OutboxMessageDto,
  type ReadStateDto,
} from "../lib/ipc";

export interface TypingUser {
  user_id: string;
  display_name: string;
  expires_at: number;
}

interface MessageState {
  messagesByChannel: Record<string, MessageDto[]>;
  hasMoreByChannel: Record<string, boolean>;
  outboxByChannel: Record<string, OutboxMessageDto[]>;
  dms: DmThreadDto[];
  readStatesByChannel: Record<string, ReadStateDto>;
  typingByChannel: Record<string, TypingUser[]>;
  gatewayStatus: GatewayStatusPayload["status"];
  resyncRequired: boolean;
  loadingChannelId: string | null;
  error: string | null;

  loadMessages: (channelId: string) => Promise<void>;
  loadOlderMessages: (channelId: string) => Promise<void>;
  sendMessage: (
    channelId: string,
    content: string,
    replyToId?: string | null,
    attachmentIds?: string[],
  ) => Promise<MessageDto | null>;
  retryOutbox: (item: OutboxMessageDto) => Promise<void>;
  flushOutbox: () => Promise<void>;
  discardOutbox: (channelId: string, clientNonce: string) => Promise<void>;
  editMessage: (channelId: string, messageId: string, content: string) => Promise<void>;
  deleteMessage: (channelId: string, messageId: string) => Promise<void>;
  toggleReaction: (
    channelId: string,
    messageId: string,
    emoji: string,
    reactedByMe: boolean,
  ) => Promise<void>;
  sendTyping: (channelId: string) => Promise<void>;
  markRead: (channelId: string, lastReadMsgId: string) => Promise<void>;
  fetchReadStates: () => Promise<void>;
  fetchDms: () => Promise<DmThreadDto[]>;
  openDm: (targetUsernameOrId: {
    target_user_id?: string;
    target_username?: string;
  }) => Promise<DmThreadDto>;
  applyGatewayEvent: (event: GatewayServerEvent, currentUserId?: string) => void;
  setGatewayStatus: (status: GatewayStatusPayload) => void;
  pruneExpiredTyping: () => void;
  reset: () => void;
}

function upsertMessage(list: MessageDto[], incoming: MessageDto): MessageDto[] {
  const idx = list.findIndex(
    (m) =>
      m.id === incoming.id ||
      (incoming.client_nonce != null && m.client_nonce === incoming.client_nonce),
  );
  if (idx >= 0) {
    const next = [...list];
    next[idx] = incoming;
    return next;
  }
  return [...list, incoming].sort((a, b) => a.id.localeCompare(b.id));
}

export const useMessageStore = create<MessageState>((set, get) => ({
  messagesByChannel: {},
  hasMoreByChannel: {},
  outboxByChannel: {},
  dms: [],
  readStatesByChannel: {},
  typingByChannel: {},
  gatewayStatus: "disconnected",
  resyncRequired: false,
  loadingChannelId: null,
  error: null,

  loadMessages: async (channelId) => {
    set({ loadingChannelId: channelId, error: null });
    try {
      const [page, outbox] = await Promise.all([
        messagesList(channelId, { limit: 50 }),
        outboxList(channelId).catch(() => [] as OutboxMessageDto[]),
      ]);
      set((s) => ({
        loadingChannelId: null,
        messagesByChannel: { ...s.messagesByChannel, [channelId]: page.items },
        hasMoreByChannel: { ...s.hasMoreByChannel, [channelId]: page.has_more },
        outboxByChannel: { ...s.outboxByChannel, [channelId]: outbox },
      }));
      if (page.items.length > 0) {
        const lastId = page.items[page.items.length - 1].id;
        void get()
          .markRead(channelId, lastId)
          .catch(() => {});
      }
    } catch (e) {
      set({ loadingChannelId: null, error: String(e) });
    }
  },

  loadOlderMessages: async (channelId) => {
    const current = get().messagesByChannel[channelId] ?? [];
    if (current.length === 0 || !get().hasMoreByChannel[channelId]) return;
    const oldestId = current[0].id;
    try {
      const page = await messagesList(channelId, { before: oldestId, limit: 50 });
      set((s) => ({
        messagesByChannel: {
          ...s.messagesByChannel,
          [channelId]: [...page.items, ...(s.messagesByChannel[channelId] ?? [])],
        },
        hasMoreByChannel: { ...s.hasMoreByChannel, [channelId]: page.has_more },
      }));
    } catch (e) {
      set({ error: String(e) });
    }
  },

  sendMessage: async (channelId, content, replyToId = null, attachmentIds = []) => {
    const trimmed = content.trim();
    if (!trimmed && attachmentIds.length === 0) return null;
    const clientNonce = crypto.randomUUID();
    try {
      const created = await messagesSend(channelId, {
        content: trimmed,
        reply_to_id: replyToId,
        client_nonce: clientNonce,
        attachment_ids: attachmentIds,
      });
      set((s) => ({
        error: null,
        messagesByChannel: {
          ...s.messagesByChannel,
          [channelId]: upsertMessage(s.messagesByChannel[channelId] ?? [], created),
        },
        outboxByChannel: {
          ...s.outboxByChannel,
          [channelId]: (s.outboxByChannel[channelId] ?? []).filter(
            (o) => o.client_nonce !== clientNonce,
          ),
        },
      }));
      return created;
    } catch (e) {
      const outbox = await outboxList(channelId).catch(() => [] as OutboxMessageDto[]);
      set((s) => ({
        error: String(e),
        outboxByChannel: { ...s.outboxByChannel, [channelId]: outbox },
      }));
      return null;
    }
  },

  retryOutbox: async (item) => {
    try {
      const created = await messagesSend(item.channel_id, {
        content: item.content,
        reply_to_id: item.reply_to_id,
        client_nonce: item.client_nonce,
      });
      set((s) => ({
        error: null,
        messagesByChannel: {
          ...s.messagesByChannel,
          [item.channel_id]: upsertMessage(s.messagesByChannel[item.channel_id] ?? [], created),
        },
        outboxByChannel: {
          ...s.outboxByChannel,
          [item.channel_id]: (s.outboxByChannel[item.channel_id] ?? []).filter(
            (o) => o.client_nonce !== item.client_nonce,
          ),
        },
      }));
    } catch (e) {
      const outbox = await outboxList(item.channel_id).catch(() => [] as OutboxMessageDto[]);
      set((s) => ({
        error: String(e),
        outboxByChannel: { ...s.outboxByChannel, [item.channel_id]: outbox },
      }));
    }
  },

  discardOutbox: async (channelId, clientNonce) => {
    await outboxRemove(clientNonce).catch(() => {});
    set((s) => ({
      outboxByChannel: {
        ...s.outboxByChannel,
        [channelId]: (s.outboxByChannel[channelId] ?? []).filter(
          (o) => o.client_nonce !== clientNonce,
        ),
      },
    }));
  },

  flushOutbox: async () => {
    const pending = await outboxList().catch(() => [] as OutboxMessageDto[]);
    for (const item of pending) {
      await get().retryOutbox(item);
    }
  },

  editMessage: async (channelId, messageId, content) => {
    const updated = await messagesEdit(channelId, messageId, content);
    set((s) => ({
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: upsertMessage(s.messagesByChannel[channelId] ?? [], updated),
      },
    }));
  },

  deleteMessage: async (channelId, messageId) => {
    await messagesDelete(channelId, messageId);
    set((s) => ({
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: (s.messagesByChannel[channelId] ?? []).filter((m) => m.id !== messageId),
      },
    }));
  },

  toggleReaction: async (channelId, messageId, emoji, reactedByMe) => {
    if (reactedByMe) {
      await messagesRemoveReaction(channelId, messageId, emoji);
    } else {
      await messagesAddReaction(channelId, messageId, emoji);
    }
  },

  sendTyping: async (channelId) => {
    await messagesSendTyping(channelId).catch(() => {});
  },

  markRead: async (channelId, lastReadMsgId) => {
    const rs = await channelsMarkRead(channelId, lastReadMsgId);
    set((s) => ({
      readStatesByChannel: { ...s.readStatesByChannel, [channelId]: rs },
      dms: s.dms.map((dm) =>
        dm.channel_id === channelId ? { ...dm, unread_count: rs.unread_count } : dm,
      ),
    }));
  },

  fetchReadStates: async () => {
    const states = await readStatesList();
    const map: Record<string, ReadStateDto> = {};
    for (const rs of states) {
      map[rs.channel_id] = rs;
    }
    set({ readStatesByChannel: map });
  },

  fetchDms: async () => {
    const dms = await dmsList();
    set({ dms });
    return dms;
  },

  openDm: async (target) => {
    const dm = await dmsOpen(target);
    set((s) => {
      const exists = s.dms.some((d) => d.channel_id === dm.channel_id);
      return { dms: exists ? s.dms : [dm, ...s.dms] };
    });
    return dm;
  },

  applyGatewayEvent: (event, currentUserId) => {
    switch (event.t) {
      case "MESSAGE_CREATE": {
        const msg = event.d;
        set((s) => {
          const existingList = s.messagesByChannel[msg.channel_id] ?? [];
          const nextTyping = (s.typingByChannel[msg.channel_id] ?? []).filter(
            (t) => t.user_id !== msg.author_id,
          );
          const nextDms = s.dms.map((dm) =>
            dm.channel_id === msg.channel_id
              ? {
                  ...dm,
                  last_message_id: msg.id,
                  last_message_preview: msg.content.slice(0, 120),
                  last_message_at: msg.created_at,
                }
              : dm,
          );
          return {
            messagesByChannel: {
              ...s.messagesByChannel,
              [msg.channel_id]: upsertMessage(existingList, msg),
            },
            typingByChannel: {
              ...s.typingByChannel,
              [msg.channel_id]: nextTyping,
            },
            dms: nextDms,
          };
        });
        break;
      }
      case "MESSAGE_UPDATE": {
        const msg = event.d;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [msg.channel_id]: upsertMessage(s.messagesByChannel[msg.channel_id] ?? [], msg),
          },
        }));
        break;
      }
      case "MESSAGE_DELETE": {
        const { id, channel_id } = event.d;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] ?? []).filter((m) => m.id !== id),
          },
        }));
        break;
      }
      case "REACTION_ADD": {
        const { channel_id, message_id, user_id, emoji } = event.d;
        const isMe = currentUserId != null && user_id === currentUserId;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] ?? []).map((m) => {
              if (m.id !== message_id) return m;
              const existing = m.reactions.find((r) => r.emoji === emoji);
              if (existing) {
                return {
                  ...m,
                  reactions: m.reactions.map((r) =>
                    r.emoji === emoji
                      ? { ...r, count: r.count + 1, reacted_by_me: r.reacted_by_me || isMe }
                      : r,
                  ),
                };
              }
              return {
                ...m,
                reactions: [...m.reactions, { emoji, count: 1, reacted_by_me: isMe }],
              };
            }),
          },
        }));
        break;
      }
      case "REACTION_REMOVE": {
        const { channel_id, message_id, user_id, emoji } = event.d;
        const isMe = currentUserId != null && user_id === currentUserId;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] ?? []).map((m) => {
              if (m.id !== message_id) return m;
              return {
                ...m,
                reactions: m.reactions
                  .map((r) =>
                    r.emoji === emoji
                      ? {
                          ...r,
                          count: Math.max(0, r.count - 1),
                          reacted_by_me: isMe ? false : r.reacted_by_me,
                        }
                      : r,
                  )
                  .filter((r) => r.count > 0),
              };
            }),
          },
        }));
        break;
      }
      case "TYPING_START": {
        const { channel_id, user_id, display_name, expires_in_ms } = event.d;
        if (currentUserId && user_id === currentUserId) break;
        const expiresAt = Date.now() + expires_in_ms;
        set((s) => {
          const filtered = (s.typingByChannel[channel_id] ?? []).filter(
            (t) => t.user_id !== user_id,
          );
          return {
            typingByChannel: {
              ...s.typingByChannel,
              [channel_id]: [...filtered, { user_id, display_name, expires_at: expiresAt }],
            },
          };
        });
        break;
      }
      case "CHANNEL_READ_UPDATE": {
        const { channel_id, last_read_msg_id, unread_count, mention_count } = event.d;
        set((s) => ({
          readStatesByChannel: {
            ...s.readStatesByChannel,
            [channel_id]: { channel_id, last_read_msg_id, unread_count, mention_count },
          },
          dms: s.dms.map((dm) => (dm.channel_id === channel_id ? { ...dm, unread_count } : dm)),
        }));
        break;
      }
      case "DM_CREATE": {
        const dm = event.d;
        set((s) => {
          const exists = s.dms.some((d) => d.channel_id === dm.channel_id);
          return { dms: exists ? s.dms : [dm, ...s.dms] };
        });
        break;
      }
      case "PRESENCE_UPDATE": {
        const { user_id, status } = event.d;
        set((s) => ({
          dms: s.dms.map((dm) =>
            dm.peer_user_id === user_id ? { ...dm, peer_status: status } : dm,
          ),
        }));
        break;
      }
      default:
        break;
    }
  },

  setGatewayStatus: (payload) => {
    set({ gatewayStatus: payload.status, resyncRequired: payload.resync_required });
  },

  pruneExpiredTyping: () => {
    const now = Date.now();
    set((s) => {
      const next: Record<string, TypingUser[]> = {};
      for (const [channelId, list] of Object.entries(s.typingByChannel)) {
        const active = list.filter((t) => t.expires_at > now);
        if (active.length > 0) {
          next[channelId] = active;
        }
      }
      return { typingByChannel: next };
    });
  },

  reset: () => {
    set({
      messagesByChannel: {},
      hasMoreByChannel: {},
      outboxByChannel: {},
      dms: [],
      readStatesByChannel: {},
      typingByChannel: {},
      gatewayStatus: "disconnected",
      resyncRequired: false,
      loadingChannelId: null,
      error: null,
    });
  },
}));
