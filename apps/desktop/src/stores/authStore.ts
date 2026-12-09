import { create } from "zustand";

import {
  authLogout,
  authRestoreSession,
  isTauriRuntime,
  profileDeleteMedia,
  profileUpdate,
  profileUploadMedia,
  type ServerInfoResponse,
  sessionsList,
  sessionsRevoke,
  sessionsRevokeOthers,
  type SessionSummary,
  type UserProfile,
  wizardComplete,
  wizardGetState,
  wizardReset,
  wizardSaveState,
} from "../lib/ipc";

interface AuthState {
  bootstrapped: boolean;
  wizardCompleted: boolean;
  wizardStep: number;
  previewBypass: boolean;
  serverUrl: string;
  serverInfo: ServerInfoResponse | null;
  pendingEmail: string;
  user: UserProfile | null;
  sessions: SessionSummary[];

  bootstrap: () => Promise<void>;
  setWizardStep: (step: number, patch?: { serverUrl?: string; pendingEmail?: string }) => void;
  setServerConnected: (serverUrl: string, info: ServerInfoResponse) => void;
  setAuthenticatedUser: (
    serverUrl: string,
    user: UserProfile,
    serverInfo?: ServerInfoResponse | null,
  ) => void;
  signInDirect: (
    serverUrl: string,
    user: UserProfile,
    serverInfo?: ServerInfoResponse | null,
  ) => Promise<void>;
  enterPreviewMode: () => void;
  completeWizard: () => Promise<void>;
  reopenWizard: () => Promise<void>;
  logout: () => Promise<void>;
  updateMyProfile: (patch: {
    username?: string;
    tag?: string;
    display_name?: string;
    bio?: string;
    status?: string;
    custom_status?: string;
  }) => Promise<UserProfile>;
  uploadProfileMedia: (
    kind: "avatar" | "banner",
    fileName: string,
    bytes: Uint8Array,
  ) => Promise<UserProfile>;
  deleteProfileMedia: (kind: "avatar" | "banner") => Promise<UserProfile>;
  refreshSessions: () => Promise<void>;
  revokeSession: (sessionId: string) => Promise<void>;
  revokeOtherSessions: () => Promise<string>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  bootstrapped: false,
  wizardCompleted: false,
  wizardStep: 1,
  previewBypass: false,
  serverUrl: "",
  serverInfo: null,
  pendingEmail: "",
  user: null,
  sessions: [],

  bootstrap: async () => {
    if (!isTauriRuntime()) {
      set({ bootstrapped: true, previewBypass: true });
      return;
    }

    try {
      const [wizard, restored] = await Promise.all([
        wizardGetState(),
        authRestoreSession().catch(() => null),
      ]);

      set({
        bootstrapped: true,
        wizardCompleted: wizard.completed,
        wizardStep: wizard.step,
        previewBypass: false,
        serverUrl: restored?.server_url ?? wizard.server_url ?? "",
        serverInfo: restored?.server_info ?? null,
        pendingEmail: wizard.pending_email ?? "",
        user: restored?.user ?? null,
      });
    } catch {
      set({ bootstrapped: true });
    }
  },

  setWizardStep: (step, patch) => {
    const nextUrl = patch?.serverUrl ?? get().serverUrl;
    const nextEmail = patch?.pendingEmail ?? get().pendingEmail;
    set({
      wizardStep: step,
      serverUrl: nextUrl,
      pendingEmail: nextEmail,
    });

    if (isTauriRuntime()) {
      void wizardSaveState({
        step,
        completed: get().wizardCompleted,
        server_url: nextUrl || undefined,
        pending_email: nextEmail || undefined,
      }).catch(() => {});
    }
  },

  setServerConnected: (serverUrl, info) => {
    set({ serverUrl, serverInfo: info });
    get().setWizardStep(3, { serverUrl });
  },

  setAuthenticatedUser: (serverUrl, user, serverInfo) => {
    set((s) => ({
      serverUrl,
      user,
      serverInfo: serverInfo ?? s.serverInfo,
      previewBypass: false,
    }));
    get().setWizardStep(4, { serverUrl, pendingEmail: "" });
  },

  signInDirect: async (serverUrl, user, serverInfo) => {
    if (isTauriRuntime()) {
      await wizardComplete().catch(() => {});
    }
    set((s) => ({
      serverUrl,
      user,
      serverInfo: serverInfo ?? s.serverInfo,
      wizardCompleted: true,
      wizardStep: 7,
      previewBypass: false,
      pendingEmail: "",
    }));
  },

  enterPreviewMode: () => {
    set({ previewBypass: true, bootstrapped: true });
  },

  completeWizard: async () => {
    if (isTauriRuntime()) {
      await wizardComplete();
    }
    set({ wizardCompleted: true, wizardStep: 7, previewBypass: false });
  },

  reopenWizard: async () => {
    if (isTauriRuntime()) {
      await wizardReset();
    }
    set({ wizardCompleted: false, wizardStep: 1, previewBypass: false });
  },

  logout: async () => {
    if (isTauriRuntime()) {
      await authLogout();
    }
    set({ user: null, sessions: [], previewBypass: false, wizardCompleted: true });
  },

  updateMyProfile: async (patch) => {
    const updated = await profileUpdate(patch);
    set({ user: updated });
    return updated;
  },

  uploadProfileMedia: async (kind, fileName, bytes) => {
    const updated = await profileUploadMedia(kind, fileName, bytes);
    set({ user: updated });
    return updated;
  },

  deleteProfileMedia: async (kind) => {
    const updated = await profileDeleteMedia(kind);
    set({ user: updated });
    return updated;
  },

  refreshSessions: async () => {
    const list = await sessionsList();
    set({ sessions: list });
  },

  revokeSession: async (sessionId) => {
    await sessionsRevoke(sessionId);
    set((state) => ({
      sessions: state.sessions.filter((s) => s.id !== sessionId),
    }));
  },

  revokeOtherSessions: async () => {
    const res = await sessionsRevokeOthers();
    await get().refreshSessions();
    return res.message;
  },
}));
