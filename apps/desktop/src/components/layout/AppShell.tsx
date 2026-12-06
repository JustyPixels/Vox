import { useEffect } from "react";

import {
  gatewayConnect,
  gatewayDisconnect,
  listenAudioLevel,
  listenGatewayEvent,
  listenGatewayStatus,
  listenPttState,
  listenVoiceDiagnostics,
} from "../../lib/ipc";
import { PREVIEW_COMMUNITIES, PREVIEW_DMS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useFriendsStore } from "../../stores/friendsStore";
import { useMessageStore } from "../../stores/messageStore";
import { useNotificationStore } from "../../stores/notificationStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { AddCommunityModal } from "../communities/AddCommunityModal";
import { SettingsModal } from "../settings/SettingsModal";
import { Button } from "../ui";
import { ChannelHeader } from "./ChannelHeader";
import { FriendsView } from "./FriendsView";
import { MemberList } from "./MemberList";
import { MessageView } from "./MessageView";
import { NotificationsView } from "./NotificationsView";
import { ServerRail } from "./ServerRail";
import { Sidebar } from "./Sidebar";
import { VoiceStageView } from "./VoiceStageView";

export function AppShell() {
  const { user } = useAuthStore();
  const { detailsById, fetchCommunities, loadCommunityDetails } = useCommunityStore();
  const {
    dms,
    fetchDms,
    fetchReadStates,
    loadMessages,
    flushOutbox,
    applyGatewayEvent,
    setGatewayStatus,
    reset: resetMessages,
  } = useMessageStore();
  const {
    fetchFriends,
    applyGatewayEvent: applyFriendsGatewayEvent,
    reset: resetFriends,
  } = useFriendsStore();
  const {
    activeCall,
    sfuSession,
    incomingInvite,
    acceptIncomingCall,
    rejectIncomingCall,
    handlePttState,
    loadCommunityVoiceStates,
    setAudioLevel,
    setDiagnostics,
    applyGatewayEvent: applyVoiceGatewayEvent,
    reset: resetVoice,
  } = useVoiceStore();
  const {
    loadPreferences: loadNotificationPreferences,
    handleGatewayEvent: handleNotificationGatewayEvent,
    reset: resetNotifications,
  } = useNotificationStore();
  const {
    activeScope,
    homeView,
    activeChannelId,
    activeDmId,
    addCommunityModalOpen,
    setAddCommunityModalOpen,
    selectCommunity,
    selectChannel,
    selectHome,
  } = useUiStore();

  useEffect(() => {
    if (!user) {
      resetMessages();
      resetFriends();
      resetVoice();
      resetNotifications();
      void gatewayDisconnect();
      return;
    }

    let unlistenStatus: (() => void) | undefined;
    let unlistenEvent: (() => void) | undefined;
    let unlistenAudio: (() => void) | undefined;
    let unlistenDiag: (() => void) | undefined;
    let unlistenPtt: (() => void) | undefined;

    let prevGatewayStatus: string | null = null;
    void listenGatewayStatus((status) => {
      setGatewayStatus(status);
      const reconnected =
        status.status === "connected" &&
        (prevGatewayStatus === "reconnecting" || status.resync_required);
      prevGatewayStatus = status.status;
      if (reconnected) {
        void flushOutbox().catch(() => {});
        void fetchReadStates().catch(() => {});
        void fetchDms().catch(() => {});
        const uiState = useUiStore.getState();
        const activeId =
          uiState.activeScope === "home" && uiState.homeView === "dm"
            ? uiState.activeDmId
            : uiState.activeChannelId;
        if (activeId) {
          void loadMessages(activeId).catch(() => {});
        }
      }
    }).then((fn) => {
      unlistenStatus = fn;
    });
    void listenGatewayEvent((event) => {
      applyGatewayEvent(event, user.id);
      applyFriendsGatewayEvent(event);
      applyVoiceGatewayEvent(event, user.id);
      const uiState = useUiStore.getState();
      const focusedChannel =
        uiState.activeScope === "home" && uiState.homeView === "dm"
          ? uiState.activeDmId
          : uiState.activeChannelId;
      handleNotificationGatewayEvent(event, {
        currentUserId: user.id,
        userStatus: user.status,
        activeChannelId: focusedChannel,
        windowFocused: typeof document !== "undefined" ? document.hasFocus() : false,
      });
      if (event.t === "FRIEND_UPDATE" && event.d.kind === "friend_added") {
        void fetchFriends().catch(() => {});
      }
    }).then((fn) => {
      unlistenEvent = fn;
    });
    void listenAudioLevel((lvl) => setAudioLevel(lvl)).then((fn) => {
      unlistenAudio = fn;
    });
    void listenVoiceDiagnostics((diag) => setDiagnostics(diag)).then((fn) => {
      unlistenDiag = fn;
    });
    void listenPttState((ptt) => handlePttState(ptt.active)).then((fn) => {
      unlistenPtt = fn;
    });

    void gatewayConnect().catch(() => {});
    void loadNotificationPreferences().catch(() => {});
    void fetchDms().catch(() => {});
    void fetchReadStates().catch(() => {});
    void fetchFriends().catch(() => {});

    void fetchCommunities()
      .then((list) => {
        if (list.length > 0) {
          const firstId = list[0].id;
          selectCommunity(firstId);
          void loadCommunityVoiceStates(firstId);
          return loadCommunityDetails(firstId).then((details) => {
            if (details.channels[0]) {
              selectChannel(details.channels[0].id);
            }
          });
        }
        selectHome("friends");
        return undefined;
      })
      .catch(() => {});

    return () => {
      unlistenStatus?.();
      unlistenEvent?.();
      unlistenAudio?.();
      unlistenDiag?.();
      unlistenPtt?.();
    };
  }, [
    user,
    fetchCommunities,
    loadCommunityDetails,
    selectCommunity,
    selectChannel,
    selectHome,
    fetchDms,
    fetchReadStates,
    loadMessages,
    flushOutbox,
    applyGatewayEvent,
    setGatewayStatus,
    resetMessages,
    fetchFriends,
    applyFriendsGatewayEvent,
    resetFriends,
    applyVoiceGatewayEvent,
    handlePttState,
    loadCommunityVoiceStates,
    setAudioLevel,
    setDiagnostics,
    resetVoice,
    loadNotificationPreferences,
    handleNotificationGatewayEvent,
    resetNotifications,
  ]);

  const serverChannel = user
    ? detailsById[activeScope]?.channels.find((c) => c.id === activeChannelId)
    : undefined;
  const community = PREVIEW_COMMUNITIES.find((c) => c.id === activeScope);
  const channel = user ? serverChannel : community?.channels.find((c) => c.id === activeChannelId);
  const liveDm = user ? dms.find((d) => d.channel_id === activeDmId) : undefined;
  const previewDm = PREVIEW_DMS.find((d) => d.id === activeDmId);

  const renderMainContent = () => {
    if (
      user &&
      (activeCall || sfuSession?.mode === "call") &&
      activeScope === "home" &&
      homeView === "dm"
    ) {
      return (
        <VoiceStageView
          channelName={
            sfuSession?.mode === "call"
              ? sfuSession.channelName
              : liveDm
                ? `@${liveDm.peer_display_name}`
                : "P2P Call"
          }
        />
      );
    }

    if (user && sfuSession?.mode === "channel" && channel && channel.id === sfuSession.channelId) {
      return <VoiceStageView channelName={channel.name} />;
    }

    if (activeScope === "home") {
      if (homeView === "friends") return <FriendsView />;
      if (homeView === "notifications") return <NotificationsView />;
      if (homeView === "dm") {
        if (user && liveDm) {
          return (
            <MessageView
              channelId={liveDm.channel_id}
              channelLabel={`@${liveDm.peer_display_name}`}
            />
          );
        }
        if (!user && previewDm) {
          return <MessageView channelId={previewDm.id} channelLabel={`@${previewDm.peerName}`} />;
        }
      }
      return <FriendsView />;
    }

    if (channel?.kind === "voice") {
      return <VoiceStageView channelName={channel.name} />;
    }

    return (
      <MessageView
        channelId={channel?.id ?? activeChannelId}
        channelLabel={`#${channel?.name ?? "general"}`}
      />
    );
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--vox-bg-canvas)] text-[var(--vox-text-primary)]">
      <ServerRail />
      <Sidebar />

      <div className="flex flex-1 flex-col min-w-0">
        {incomingInvite && (
          <div className="flex items-center justify-between gap-3 border-b border-[var(--vox-accent)]/40 bg-[var(--vox-accent-subtle)] px-4 py-2 text-xs">
            <span>
              Incoming P2P voice call from <strong>{incomingInvite.from_display_name}</strong>
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => void acceptIncomingCall()}>
                Accept
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void rejectIncomingCall()}>
                Decline
              </Button>
            </div>
          </div>
        )}
        <ChannelHeader />
        <div className="flex flex-1 min-h-0">
          {renderMainContent()}
          <MemberList />
        </div>
      </div>

      <SettingsModal />
      <AddCommunityModal open={addCommunityModalOpen} onOpenChange={setAddCommunityModalOpen} />
    </div>
  );
}
