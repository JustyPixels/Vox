import { create } from "zustand";

import {
  blocksAdd,
  blocksRemove,
  friendsAcceptRequest,
  friendsDeleteRequest,
  friendsList,
  friendsRemove,
  friendsSendRequest,
  type BlockedUserDto,
  type FriendRequestDto,
  type FriendUserDto,
  type GatewayServerEvent,
  type SendFriendRequestResponse,
} from "../lib/ipc";

export interface UserPresenceState {
  status: string;
  custom_status: string | null;
}

interface FriendsState {
  friends: FriendUserDto[];
  incomingRequests: FriendRequestDto[];
  outgoingRequests: FriendRequestDto[];
  blocked: BlockedUserDto[];
  presenceByUserId: Record<string, UserPresenceState>;
  loading: boolean;
  error: string | null;

  fetchFriends: () => Promise<void>;
  sendRequest: (username: string) => Promise<SendFriendRequestResponse>;
  acceptRequest: (requestId: string) => Promise<void>;
  deleteRequest: (requestId: string) => Promise<void>;
  removeFriend: (userId: string) => Promise<void>;
  blockUser: (userId: string) => Promise<void>;
  unblockUser: (userId: string) => Promise<void>;
  applyGatewayEvent: (event: GatewayServerEvent) => void;
  reset: () => void;
}

export const useFriendsStore = create<FriendsState>((set, get) => ({
  friends: [],
  incomingRequests: [],
  outgoingRequests: [],
  blocked: [],
  presenceByUserId: {},
  loading: false,
  error: null,

  fetchFriends: async () => {
    set({ loading: true, error: null });
    try {
      const data = await friendsList();
      const presence: Record<string, UserPresenceState> = { ...get().presenceByUserId };
      for (const f of data.friends) {
        presence[f.user_id] = { status: f.status, custom_status: f.custom_status };
      }
      for (const r of [...data.incoming_requests, ...data.outgoing_requests]) {
        presence[r.user_id] = { status: r.status, custom_status: r.custom_status };
      }
      set({
        friends: data.friends,
        incomingRequests: data.incoming_requests,
        outgoingRequests: data.outgoing_requests,
        blocked: data.blocked,
        presenceByUserId: presence,
        loading: false,
      });
    } catch (e) {
      set({ loading: false, error: String(e) });
    }
  },

  sendRequest: async (username) => {
    const res = await friendsSendRequest(username);
    if (res.status === "accepted" && res.friend) {
      const friend = res.friend;
      set((s) => ({
        friends: [friend, ...s.friends.filter((f) => f.user_id !== friend.user_id)],
        incomingRequests: s.incomingRequests.filter((r) => r.user_id !== friend.user_id),
      }));
    } else if (res.request) {
      const req = res.request;
      set((s) => ({
        outgoingRequests: [req, ...s.outgoingRequests.filter((r) => r.id !== req.id)],
      }));
    }
    return res;
  },

  acceptRequest: async (requestId) => {
    const friend = await friendsAcceptRequest(requestId);
    set((s) => ({
      friends: [friend, ...s.friends.filter((f) => f.user_id !== friend.user_id)],
      incomingRequests: s.incomingRequests.filter((r) => r.id !== requestId),
      presenceByUserId: {
        ...s.presenceByUserId,
        [friend.user_id]: { status: friend.status, custom_status: friend.custom_status },
      },
    }));
  },

  deleteRequest: async (requestId) => {
    await friendsDeleteRequest(requestId);
    set((s) => ({
      incomingRequests: s.incomingRequests.filter((r) => r.id !== requestId),
      outgoingRequests: s.outgoingRequests.filter((r) => r.id !== requestId),
    }));
  },

  removeFriend: async (userId) => {
    await friendsRemove(userId);
    set((s) => ({
      friends: s.friends.filter((f) => f.user_id !== userId),
    }));
  },

  blockUser: async (userId) => {
    const blocked = await blocksAdd(userId);
    set((s) => ({
      friends: s.friends.filter((f) => f.user_id !== userId),
      incomingRequests: s.incomingRequests.filter((r) => r.user_id !== userId),
      outgoingRequests: s.outgoingRequests.filter((r) => r.user_id !== userId),
      blocked: [blocked, ...s.blocked.filter((b) => b.user_id !== userId)],
    }));
  },

  unblockUser: async (userId) => {
    await blocksRemove(userId);
    set((s) => ({
      blocked: s.blocked.filter((b) => b.user_id !== userId),
    }));
  },

  applyGatewayEvent: (event) => {
    switch (event.t) {
      case "PRESENCE_UPDATE": {
        const { user_id, status, custom_status } = event.d;
        set((s) => ({
          presenceByUserId: {
            ...s.presenceByUserId,
            [user_id]: { status, custom_status },
          },
          friends: s.friends.map((f) =>
            f.user_id === user_id ? { ...f, status, custom_status } : f,
          ),
          incomingRequests: s.incomingRequests.map((r) =>
            r.user_id === user_id ? { ...r, status, custom_status } : r,
          ),
          outgoingRequests: s.outgoingRequests.map((r) =>
            r.user_id === user_id ? { ...r, status, custom_status } : r,
          ),
        }));
        break;
      }
      case "FRIEND_REQUEST_CREATE": {
        const req = event.d;
        set((s) => ({
          incomingRequests: [req, ...s.incomingRequests.filter((r) => r.id !== req.id)],
          presenceByUserId: {
            ...s.presenceByUserId,
            [req.user_id]: { status: req.status, custom_status: req.custom_status },
          },
        }));
        break;
      }
      case "FRIEND_UPDATE": {
        const { kind, user_id, request_id } = event.d;
        if (kind === "request_removed" && request_id) {
          set((s) => ({
            incomingRequests: s.incomingRequests.filter((r) => r.id !== request_id),
            outgoingRequests: s.outgoingRequests.filter((r) => r.id !== request_id),
          }));
        } else if (kind === "friend_removed" || kind === "blocked") {
          set((s) => ({
            friends: s.friends.filter((f) => f.user_id !== user_id),
            incomingRequests: s.incomingRequests.filter((r) => r.user_id !== user_id),
            outgoingRequests: s.outgoingRequests.filter((r) => r.user_id !== user_id),
          }));
        }
        break;
      }
      default:
        break;
    }
  },

  reset: () => {
    set({
      friends: [],
      incomingRequests: [],
      outgoingRequests: [],
      blocked: [],
      presenceByUserId: {},
      loading: false,
      error: null,
    });
  },
}));
