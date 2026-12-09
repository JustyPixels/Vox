import { create } from "zustand";

import {
  channelsCreate,
  channelsDelete,
  communitiesCreate,
  communitiesDelete,
  communitiesGet,
  communitiesLeave,
  communitiesList,
  communitiesUpdate,
  type CommunityDetails,
  type CommunitySummary,
  formatError,
  type InviteDto,
  invitesCreate,
  invitesJoin,
  invitesList,
  membersAssignRole,
  membersKick,
  membersRemoveRole,
  rolesCreate,
  rolesDelete,
  rolesUpdate,
} from "../lib/ipc";

interface CommunityState {
  communities: CommunitySummary[];
  detailsById: Record<string, CommunityDetails>;
  invitesByCommunity: Record<string, InviteDto[]>;
  loading: boolean;
  error: string | null;

  fetchCommunities: () => Promise<CommunitySummary[]>;
  loadCommunityDetails: (communityId: string) => Promise<CommunityDetails>;
  createCommunity: (name: string, description?: string) => Promise<CommunityDetails>;
  updateCommunity: (
    communityId: string,
    patch: { name?: string; description?: string },
  ) => Promise<CommunityDetails>;
  deleteCommunity: (communityId: string) => Promise<void>;
  leaveCommunity: (communityId: string) => Promise<void>;
  createChannel: (
    communityId: string,
    name: string,
    kind: "text" | "voice",
    topic?: string,
  ) => Promise<void>;
  deleteChannel: (communityId: string, channelId: string) => Promise<void>;
  createRole: (communityId: string, name: string, permissions: number) => Promise<void>;
  updateRole: (
    communityId: string,
    roleId: string,
    patch: { name?: string; permissions?: number },
  ) => Promise<void>;
  deleteRole: (communityId: string, roleId: string) => Promise<void>;
  toggleMemberRole: (
    communityId: string,
    userId: string,
    roleId: string,
    assign: boolean,
  ) => Promise<void>;
  kickMember: (communityId: string, userId: string) => Promise<void>;
  fetchInvites: (communityId: string) => Promise<void>;
  createInvite: (communityId: string, maxUses?: number) => Promise<InviteDto>;
  joinByInvite: (code: string) => Promise<CommunityDetails>;
  reset: () => void;
}

export const useCommunityStore = create<CommunityState>((set, get) => ({
  communities: [],
  detailsById: {},
  invitesByCommunity: {},
  loading: false,
  error: null,

  fetchCommunities: async () => {
    set({ loading: true, error: null });
    try {
      const list = await communitiesList();
      set({ communities: list, loading: false });
      return list;
    } catch (err) {
      const msg = formatError(err, "Failed to load communities.");
      set({ loading: false, error: msg });
      throw err;
    }
  },

  loadCommunityDetails: async (communityId) => {
    const details = await communitiesGet(communityId);
    set((state) => ({
      detailsById: { ...state.detailsById, [communityId]: details },
      communities: state.communities.map((c) => (c.id === communityId ? details.community : c)),
    }));
    return details;
  },

  createCommunity: async (name, description) => {
    const details = await communitiesCreate({ name, description });
    set((state) => ({
      communities: [...state.communities, details.community],
      detailsById: { ...state.detailsById, [details.community.id]: details },
    }));
    return details;
  },

  updateCommunity: async (communityId, patch) => {
    const details = await communitiesUpdate(communityId, patch);
    set((state) => ({
      communities: state.communities.map((c) => (c.id === communityId ? details.community : c)),
      detailsById: { ...state.detailsById, [communityId]: details },
    }));
    return details;
  },

  deleteCommunity: async (communityId) => {
    await communitiesDelete(communityId);
    set((state) => {
      const nextDetails = { ...state.detailsById };
      delete nextDetails[communityId];
      return {
        communities: state.communities.filter((c) => c.id !== communityId),
        detailsById: nextDetails,
      };
    });
  },

  leaveCommunity: async (communityId) => {
    await communitiesLeave(communityId);
    set((state) => {
      const nextDetails = { ...state.detailsById };
      delete nextDetails[communityId];
      return {
        communities: state.communities.filter((c) => c.id !== communityId),
        detailsById: nextDetails,
      };
    });
  },

  createChannel: async (communityId, name, kind, topic) => {
    await channelsCreate(communityId, { name, kind, topic });
    await get().loadCommunityDetails(communityId);
  },

  deleteChannel: async (communityId, channelId) => {
    await channelsDelete(channelId);
    await get().loadCommunityDetails(communityId);
  },

  createRole: async (communityId, name, permissions) => {
    await rolesCreate(communityId, { name, permissions });
    await get().loadCommunityDetails(communityId);
  },

  updateRole: async (communityId, roleId, patch) => {
    await rolesUpdate(roleId, patch);
    await get().loadCommunityDetails(communityId);
  },

  deleteRole: async (communityId, roleId) => {
    await rolesDelete(roleId);
    await get().loadCommunityDetails(communityId);
  },

  toggleMemberRole: async (communityId, userId, roleId, assign) => {
    if (assign) {
      await membersAssignRole(communityId, userId, roleId);
    } else {
      await membersRemoveRole(communityId, userId, roleId);
    }
    await get().loadCommunityDetails(communityId);
  },

  kickMember: async (communityId, userId) => {
    await membersKick(communityId, userId);
    await get().loadCommunityDetails(communityId);
  },

  fetchInvites: async (communityId) => {
    const list = await invitesList(communityId);
    set((state) => ({
      invitesByCommunity: { ...state.invitesByCommunity, [communityId]: list },
    }));
  },

  createInvite: async (communityId, maxUses) => {
    const invite = await invitesCreate(communityId, { max_uses: maxUses });
    set((state) => ({
      invitesByCommunity: {
        ...state.invitesByCommunity,
        [communityId]: [invite, ...(state.invitesByCommunity[communityId] ?? [])],
      },
    }));
    return invite;
  },

  joinByInvite: async (code) => {
    const details = await invitesJoin(code);
    set((state) => {
      const exists = state.communities.some((c) => c.id === details.community.id);
      return {
        communities: exists
          ? state.communities.map((c) => (c.id === details.community.id ? details.community : c))
          : [...state.communities, details.community],
        detailsById: { ...state.detailsById, [details.community.id]: details },
      };
    });
    return details;
  },

  reset: () => set({ communities: [], detailsById: {}, invitesByCommunity: {}, error: null }),
}));
