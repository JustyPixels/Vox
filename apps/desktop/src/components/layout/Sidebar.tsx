import { useEffect, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  ChevronDown,
  ChevronRight,
  Headphones,
  HeadphoneOff,
  Info,
  LogOut,
  Mic,
  MicOff,
  Pencil,
  PhoneOff,
  Radio,
  Settings,
  Users,
} from "lucide-react";

import { cn } from "../../lib/cn";
import { formatUserHandle, useProfileMediaUrl } from "../../lib/profileMedia";
import { PREVIEW_COMMUNITIES, PREVIEW_DMS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useFriendsStore } from "../../stores/friendsStore";
import { useMessageStore } from "../../stores/messageStore";
import { useNotificationStore } from "../../stores/notificationStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { CommunitySettingsModal } from "../communities/CommunitySettingsModal";
import {
  Avatar,
  Button,
  ChannelItem,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  Modal,
  NotificationBadge,
  type PresenceStatus,
  Tooltip,
} from "../ui";
import { ConnectionStatusDock } from "./ConnectionStatusDock";

const STATUS_OPTIONS: { value: PresenceStatus; label: string }[] = [
  { value: "online", label: "Online" },
  { value: "idle", label: "Idle" },
  { value: "dnd", label: "Do Not Disturb" },
  { value: "offline", label: "Invisible" },
];

export function Sidebar() {
  const {
    currentUser,
    activeScope,
    homeView,
    activeChannelId,
    activeDmId,
    notifications,
    voiceSession,
    selectHome,
    selectChannel,
    selectDm,
    joinVoiceChannel,
    leaveVoiceChannel,
    toggleMute,
    toggleDeafen,
    openSettings,
    setUserStatus,
  } = useUiStore();

  const { user: authUser, updateMyProfile } = useAuthStore();
  const { detailsById } = useCommunityStore();
  const { presenceByUserId } = useFriendsStore();
  const { dms, readStatesByChannel, openDm } = useMessageStore();
  const {
    preferences: notifPrefs,
    items: liveNotifItems,
    toggleMuteCommunity,
    toggleMuteChannel,
  } = useNotificationStore();
  const {
    activeCall,
    sfuSession,
    voiceChannelStates,
    activeSpeakerIds,
    muted: liveMuted,
    deafened: liveDeafened,
    joinVoiceChannel: joinLiveVoiceChannel,
    toggleMute: toggleLiveMute,
    toggleDeafen: toggleLiveDeafen,
  } = useVoiceStore();

  const [textOpen, setTextOpen] = useState(true);
  const [newDmUsername, setNewDmUsername] = useState("");
  const [openingDm, setOpeningDm] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(true);
  const [communityInfoOpen, setCommunityInfoOpen] = useState(false);
  const [communitySettingsOpen, setCommunitySettingsOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [customStatusOpen, setCustomStatusOpen] = useState(false);
  const [customStatusDraft, setCustomStatusDraft] = useState("");
  const [profilePopupOpen, setProfilePopupOpen] = useState(false);
  const profilePopupRef = useRef<HTMLDivElement | null>(null);
  const myBannerUrl = useProfileMediaUrl(authUser?.id, "banner", authUser?.banner_key);

  useEffect(() => {
    if (!profilePopupOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (profilePopupRef.current && !profilePopupRef.current.contains(e.target as Node)) {
        setProfilePopupOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProfilePopupOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [profilePopupOpen]);

  const serverDetails = authUser ? detailsById[activeScope] : undefined;
  const activeCommunity = authUser
    ? serverDetails
      ? {
          id: serverDetails.community.id,
          name: serverDetails.community.name,
          description: serverDetails.community.description ?? "",
          channels: serverDetails.channels.map((ch) => ({
            id: ch.id,
            communityId: ch.community_id ?? serverDetails.community.id,
            name: ch.name,
            topic: ch.topic,
            kind: ch.kind as "text" | "voice",
            unread: false,
            mentionCount: 0,
          })),
        }
      : undefined
    : PREVIEW_COMMUNITIES.find((c) => c.id === activeScope);
  const effectiveUser = authUser
    ? {
        displayName: authUser.display_name,
        color: "#14b8a6",
        status: (authUser.status as PresenceStatus) || "online",
        customStatus: authUser.custom_status,
      }
    : currentUser;
  const unreadNotifs = (authUser ? liveNotifItems : notifications).filter((n) => !n.read).length;

  return (
    <aside
      aria-label="Channel and Direct Message Navigation"
      className="flex w-60 shrink-0 flex-col border-r border-[var(--vox-border-subtle)] bg-[var(--vox-bg-sidebar)]"
    >
      {/* Header */}
      {activeScope === "home" ? (
        <div className="flex h-12 items-center justify-between border-b border-[var(--vox-border-subtle)] px-4">
          <span className="text-sm font-semibold tracking-tight">Direct Messages</span>
          {!authUser && (
            <span className="rounded bg-[var(--vox-accent-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--vox-accent)]">
              UI Preview
            </span>
          )}
        </div>
      ) : (
        <DropdownMenu
          align="start"
          trigger={
            <button
              type="button"
              className="flex h-12 w-full items-center justify-between border-b border-[var(--vox-border-subtle)] px-4 hover:bg-[var(--vox-bg-hover)] transition-colors cursor-pointer text-left"
            >
              <span className="truncate text-sm font-semibold">{activeCommunity?.name}</span>
              <ChevronDown className="h-4 w-4 text-[var(--vox-text-secondary)] shrink-0" />
            </button>
          }
        >
          <DropdownMenuLabel>{activeCommunity?.name}</DropdownMenuLabel>
          {serverDetails ? (
            <DropdownMenuItem
              icon={<Settings className="h-3.5 w-3.5" />}
              onSelect={() => setCommunitySettingsOpen(true)}
            >
              Community Settings
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              icon={<Info className="h-3.5 w-3.5" />}
              onSelect={() => setCommunityInfoOpen(true)}
            >
              Community Info
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            icon={<Bell className="h-3.5 w-3.5" />}
            onSelect={() => openSettings("notifications")}
          >
            Notification Preferences
          </DropdownMenuItem>
          {authUser && activeCommunity && (
            <DropdownMenuItem
              icon={
                notifPrefs.muted_community_ids.includes(activeCommunity.id) ? (
                  <Bell className="h-3.5 w-3.5" />
                ) : (
                  <BellOff className="h-3.5 w-3.5" />
                )
              }
              onSelect={() => void toggleMuteCommunity(activeCommunity.id)}
            >
              {notifPrefs.muted_community_ids.includes(activeCommunity.id)
                ? "Unmute Community"
                : "Mute Community"}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            destructive
            icon={<LogOut className="h-3.5 w-3.5" />}
            onSelect={() => setLeaveConfirmOpen(true)}
          >
            Switch to Home
          </DropdownMenuItem>
        </DropdownMenu>
      )}

      {/* Navigation Body */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {activeScope === "home" ? (
          <>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => selectHome("friends")}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-[var(--vox-radius-sm)] px-2.5 py-2 text-sm transition-colors cursor-pointer",
                  homeView === "friends"
                    ? "bg-[var(--vox-bg-active)] text-[var(--vox-text-primary)] font-medium"
                    : "text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)] hover:bg-[var(--vox-bg-hover)]",
                )}
              >
                <Users className="h-4 w-4" />
                <span>Friends</span>
              </button>

              <button
                type="button"
                onClick={() => selectHome("notifications")}
                className={cn(
                  "flex w-full items-center justify-between rounded-[var(--vox-radius-sm)] px-2.5 py-2 text-sm transition-colors cursor-pointer",
                  homeView === "notifications"
                    ? "bg-[var(--vox-bg-active)] text-[var(--vox-text-primary)] font-medium"
                    : "text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)] hover:bg-[var(--vox-bg-hover)]",
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Bell className="h-4 w-4" />
                  <span>Notifications</span>
                </span>
                <NotificationBadge count={unreadNotifs} />
              </button>
            </div>

            <div>
              <p className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
                Direct Messages
              </p>
              {authUser && (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = newDmUsername.trim();
                      if (!trimmed || openingDm) return;
                      setDmError(null);
                      setOpeningDm(true);
                      void openDm({ target_username: trimmed })
                        .then((thread) => {
                          setNewDmUsername("");
                          selectDm(thread.channel_id);
                        })
                        .catch((err) => setDmError(String(err)))
                        .finally(() => setOpeningDm(false));
                    }}
                    className="mb-2 flex items-center gap-1 px-1"
                  >
                    <input
                      type="text"
                      value={newDmUsername}
                      onChange={(e) => setNewDmUsername(e.target.value)}
                      placeholder="Start DM (user#TAG)"
                      className="min-w-0 flex-1 rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2 py-1 text-xs text-[var(--vox-text-primary)] placeholder:text-[var(--vox-text-muted)] outline-none focus:border-[var(--vox-accent)]"
                    />
                    <Button type="submit" size="sm" variant="secondary" disabled={openingDm}>
                      Go
                    </Button>
                  </form>
                  {dmError && <p className="mb-2 px-1 text-[11px] text-rose-400">{dmError}</p>}
                </>
              )}
              <div className="space-y-1">
                {authUser
                  ? dms.map((dm) => {
                      const active = homeView === "dm" && activeDmId === dm.channel_id;
                      const unread =
                        readStatesByChannel[dm.channel_id]?.unread_count ?? dm.unread_count;
                      const liveStatus =
                        presenceByUserId[dm.peer_user_id]?.status ?? dm.peer_status;
                      return (
                        <button
                          key={dm.channel_id}
                          type="button"
                          onClick={() => selectDm(dm.channel_id)}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-[var(--vox-radius-sm)] px-2 py-1.5 text-left transition-colors cursor-pointer",
                            active
                              ? "bg-[var(--vox-bg-active)] text-[var(--vox-text-primary)]"
                              : "text-[var(--vox-text-secondary)] hover:bg-[var(--vox-bg-hover)] hover:text-[var(--vox-text-primary)]",
                          )}
                        >
                          <Avatar
                            name={dm.peer_display_name}
                            userId={dm.peer_user_id}
                            avatarKey={dm.peer_avatar_key}
                            size="sm"
                            status={
                              liveStatus === "online" ||
                              liveStatus === "idle" ||
                              liveStatus === "dnd"
                                ? liveStatus
                                : "offline"
                            }
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-xs font-medium">
                                {dm.peer_display_name}
                              </span>
                              <NotificationBadge count={unread} />
                            </div>
                            <p className="truncate text-[11px] text-[var(--vox-text-muted)]">
                              {dm.last_message_preview ??
                                (dm.peer_tag
                                  ? `${dm.peer_username}#${dm.peer_tag}`
                                  : `@${dm.peer_username}`)}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  : PREVIEW_DMS.map((dm) => {
                      const active = homeView === "dm" && activeDmId === dm.id;
                      return (
                        <button
                          key={dm.id}
                          type="button"
                          onClick={() => selectDm(dm.id)}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-[var(--vox-radius-sm)] px-2 py-1.5 text-left transition-colors cursor-pointer",
                            active
                              ? "bg-[var(--vox-bg-active)] text-[var(--vox-text-primary)]"
                              : "text-[var(--vox-text-secondary)] hover:bg-[var(--vox-bg-hover)] hover:text-[var(--vox-text-primary)]",
                          )}
                        >
                          <Avatar
                            name={dm.peerName}
                            color={dm.peerColor}
                            size="sm"
                            status={dm.peerStatus}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-xs font-medium">{dm.peerName}</span>
                              <NotificationBadge count={dm.unreadCount} />
                            </div>
                            <p className="truncate text-[11px] text-[var(--vox-text-muted)]">
                              {dm.lastMessagePreview}
                            </p>
                          </div>
                        </button>
                      );
                    })}
              </div>
            </div>
          </>
        ) : (
          activeCommunity && (
            <>
              <div>
                <button
                  type="button"
                  onClick={() => setTextOpen((v) => !v)}
                  className="flex w-full items-center gap-1 px-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)] hover:text-[var(--vox-text-secondary)] cursor-pointer"
                >
                  {textOpen ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                  <span>Text Channels</span>
                </button>
                {textOpen && (
                  <div className="space-y-0.5">
                    {activeCommunity.channels
                      .filter((ch) => ch.kind === "text")
                      .map((ch) => {
                        const isMuted =
                          authUser != null && notifPrefs.muted_channel_ids.includes(ch.id);
                        return (
                          <div key={ch.id} className="group/ch flex items-center gap-1">
                            <div className="min-w-0 flex-1">
                              <ChannelItem
                                name={ch.name}
                                kind="text"
                                active={activeChannelId === ch.id}
                                unread={ch.unread}
                                mentionCount={ch.mentionCount}
                                onClick={() => selectChannel(ch.id)}
                              />
                            </div>
                            {authUser && (
                              <button
                                type="button"
                                title={isMuted ? "Unmute channel" : "Mute channel"}
                                aria-label={isMuted ? `Unmute ${ch.name}` : `Mute ${ch.name}`}
                                onClick={() => void toggleMuteChannel(ch.id)}
                                className={cn(
                                  "shrink-0 rounded p-1 text-[var(--vox-text-muted)] hover:text-[var(--vox-text-primary)] cursor-pointer transition-opacity",
                                  isMuted
                                    ? "opacity-100 text-amber-400"
                                    : "opacity-0 group-hover/ch:opacity-100",
                                )}
                              >
                                <BellOff className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setVoiceOpen((v) => !v)}
                  className="flex w-full items-center gap-1 px-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)] hover:text-[var(--vox-text-secondary)] cursor-pointer"
                >
                  {voiceOpen ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                  <span>Voice Channels</span>
                </button>
                {voiceOpen && (
                  <div className="space-y-0.5">
                    {activeCommunity.channels
                      .filter((ch) => ch.kind === "voice")
                      .map((ch) => {
                        if (authUser) {
                          const liveState = voiceChannelStates[ch.id];
                          const participants = liveState?.participants ?? [];
                          const isJoined = sfuSession?.channelId === ch.id;
                          return (
                            <div key={ch.id} className="space-y-1">
                              <ChannelItem
                                name={ch.name}
                                kind="voice"
                                active={activeChannelId === ch.id || isJoined}
                                connectedCount={participants.length}
                                onClick={() => {
                                  selectChannel(ch.id);
                                  void joinLiveVoiceChannel(
                                    ch.id,
                                    ch.name,
                                    activeCommunity.name,
                                  ).catch(() => {});
                                }}
                              />
                              {participants.map((p) => {
                                const speaking = activeSpeakerIds.includes(p.user_id) || p.speaking;
                                return (
                                  <div
                                    key={p.user_id}
                                    className="ml-6 flex items-center gap-2 rounded px-2 py-1 text-xs text-[var(--vox-text-secondary)] bg-[var(--vox-bg-elevated)]/60"
                                  >
                                    <Avatar
                                      name={p.display_name}
                                      size="xs"
                                      isSpeaking={speaking && !p.muted}
                                    />
                                    <span className="truncate flex-1">{p.display_name}</span>
                                    {p.muted && (
                                      <MicOff className="h-3 w-3 shrink-0 text-[var(--vox-danger)]" />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        }

                        const isJoined = voiceSession?.channelId === ch.id;
                        return (
                          <div key={ch.id} className="space-y-1">
                            <ChannelItem
                              name={ch.name}
                              kind="voice"
                              active={activeChannelId === ch.id}
                              connectedCount={isJoined ? 1 : 0}
                              onClick={() => joinVoiceChannel(ch.id, ch.name, activeCommunity.name)}
                            />
                            {isJoined && (
                              <div className="ml-6 flex items-center gap-2 rounded px-2 py-1 text-xs text-[var(--vox-text-secondary)] bg-[var(--vox-bg-elevated)]/60">
                                <Avatar
                                  name={currentUser.displayName}
                                  color={currentUser.color}
                                  size="xs"
                                  isSpeaking={!voiceSession.muted}
                                />
                                <span className="truncate">{currentUser.displayName}</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </>
          )
        )}
      </div>

      {/* Voice Connection Dock */}
      {sfuSession || activeCall ? (
        <ConnectionStatusDock />
      ) : (
        voiceSession && (
          <div className="border-t border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)]/70 px-3 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--vox-success)]">
                <Radio className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Voice Preview</span>
              </div>
              <p className="truncate text-[11px] text-[var(--vox-text-secondary)]">
                {voiceSession.channelName} · {voiceSession.communityName}
              </p>
            </div>
            <Tooltip content="Disconnect">
              <Button
                variant="icon"
                aria-label="Disconnect voice channel"
                onClick={leaveVoiceChannel}
                className="text-[var(--vox-danger)] hover:bg-[var(--vox-danger)]/15"
              >
                <PhoneOff className="h-4 w-4" />
              </Button>
            </Tooltip>
          </div>
        )
      )}

      {/* User Profile Dock */}
      <div
        ref={profilePopupRef}
        className="relative border-t border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)]/70 px-2.5 py-2 flex items-center justify-between gap-2"
      >
        {profilePopupOpen && (
          <div
            role="dialog"
            aria-label="User profile card"
            className="vox-animate-view absolute bottom-full left-2 mb-2 w-72 z-40 overflow-hidden rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-surface)] shadow-[var(--vox-shadow-lg)]"
          >
            <div className="relative h-20 w-full bg-gradient-to-r from-teal-600/40 via-cyan-600/30 to-indigo-600/40">
              {myBannerUrl && (
                <img
                  src={myBannerUrl}
                  alt="Profile banner"
                  className="h-full w-full object-cover"
                />
              )}
            </div>
            <div className="px-3.5 pb-3.5 space-y-2.5">
              <div className="-mt-7 flex items-end justify-between">
                <div className="rounded-full border-4 border-[var(--vox-bg-surface)] bg-[var(--vox-bg-surface)]">
                  <Avatar
                    name={effectiveUser.displayName}
                    userId={authUser?.id}
                    avatarKey={authUser?.avatar_key}
                    color={effectiveUser.color}
                    size="lg"
                    status={effectiveUser.status}
                  />
                </div>
                {authUser && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setProfilePopupOpen(false);
                      openSettings("account");
                    }}
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Edit Profile</span>
                  </Button>
                )}
              </div>

              <div>
                <p className="text-sm font-bold text-[var(--vox-text-primary)]">
                  {effectiveUser.displayName}
                </p>
                <p className="text-xs font-mono text-[var(--vox-text-muted)]">
                  {authUser
                    ? formatUserHandle(authUser.username, authUser.tag)
                    : `@${currentUser.username}`}
                </p>
              </div>

              {authUser?.bio?.trim() && (
                <div className="border-t border-[var(--vox-border-subtle)] pt-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
                    About Me
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--vox-text-secondary)] whitespace-pre-wrap">
                    {authUser.bio}
                  </p>
                </div>
              )}

              {effectiveUser.customStatus && (
                <p className="rounded-[var(--vox-radius-sm)] bg-[var(--vox-bg-elevated)] px-2.5 py-1 text-xs text-[var(--vox-text-secondary)]">
                  {effectiveUser.customStatus}
                </p>
              )}

              <div className="border-t border-[var(--vox-border-subtle)] pt-2 space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
                  Status
                </p>
                <div className="grid grid-cols-2 gap-1">
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        if (authUser) {
                          void updateMyProfile({ status: opt.value }).catch(() => {});
                        } else {
                          setUserStatus(opt.value);
                        }
                      }}
                      className={cn(
                        "rounded-[var(--vox-radius-sm)] px-2 py-1 text-left text-[11px] font-medium transition-colors cursor-pointer",
                        effectiveUser.status === opt.value
                          ? "bg-[var(--vox-bg-active)] text-[var(--vox-accent)]"
                          : "text-[var(--vox-text-secondary)] hover:bg-[var(--vox-bg-hover)]",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {authUser && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start text-xs"
                    onClick={() => {
                      setProfilePopupOpen(false);
                      setCustomStatusDraft(authUser.custom_status ?? "");
                      setCustomStatusOpen(true);
                    }}
                  >
                    Set Custom Status...
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setProfilePopupOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--vox-radius-sm)] p-1 hover:bg-[var(--vox-bg-hover)] transition-colors cursor-pointer text-left"
        >
          <Avatar
            name={effectiveUser.displayName}
            userId={authUser?.id}
            avatarKey={authUser?.avatar_key}
            color={effectiveUser.color}
            size="sm"
            status={effectiveUser.status}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-[var(--vox-text-primary)]">
              {effectiveUser.displayName}
            </p>
            <p className="truncate text-[11px] text-[var(--vox-text-muted)]">
              {effectiveUser.customStatus ??
                (authUser?.tag ? `${authUser.username}#${authUser.tag}` : effectiveUser.status)}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <Tooltip
            content={
              (activeCall || sfuSession ? liveMuted : voiceSession?.muted) ? "Unmute" : "Mute"
            }
          >
            <Button
              variant="icon"
              aria-label="Toggle mute"
              onClick={() => {
                if (activeCall || sfuSession) {
                  void toggleLiveMute();
                } else {
                  toggleMute();
                }
              }}
              className={cn(
                (activeCall || sfuSession ? liveMuted : voiceSession?.muted) &&
                  "text-[var(--vox-danger)]",
              )}
            >
              {(activeCall || sfuSession ? liveMuted : voiceSession?.muted) ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </Button>
          </Tooltip>
          <Tooltip
            content={
              (activeCall || sfuSession ? liveDeafened : voiceSession?.deafened)
                ? "Undeafen"
                : "Deafen"
            }
          >
            <Button
              variant="icon"
              aria-label="Toggle deafen"
              onClick={() => {
                if (activeCall || sfuSession) {
                  void toggleLiveDeafen();
                } else {
                  toggleDeafen();
                }
              }}
              className={cn(
                (activeCall || sfuSession ? liveDeafened : voiceSession?.deafened) &&
                  "text-[var(--vox-danger)]",
              )}
            >
              {(activeCall || sfuSession ? liveDeafened : voiceSession?.deafened) ? (
                <HeadphoneOff className="h-4 w-4" />
              ) : (
                <Headphones className="h-4 w-4" />
              )}
            </Button>
          </Tooltip>
          <Tooltip content="User Settings">
            <Button
              variant="icon"
              aria-label="Open Settings"
              onClick={() => openSettings("appearance")}
            >
              <Settings className="h-4 w-4" />
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* Community Info Modal */}
      <Modal
        open={communityInfoOpen}
        onOpenChange={setCommunityInfoOpen}
        title={activeCommunity?.name ?? "Community"}
        description="Phase 2 UI Preview Community"
      >
        <p className="text-sm text-[var(--vox-text-secondary)]">
          {activeCommunity?.description ?? ""}
        </p>
        <p className="mt-3 text-xs text-[var(--vox-text-muted)]">
          Server-backed community creation, invites, and 64-bit RBAC roles arrive in Phase 5.
        </p>
      </Modal>

      <ConfirmDialog
        open={leaveConfirmOpen}
        onOpenChange={setLeaveConfirmOpen}
        title="Return to Home?"
        description="This switches your view back to Home & Direct Messages."
        confirmLabel="Go Home"
        onConfirm={() => selectHome("friends")}
      />
      <Modal
        open={customStatusOpen}
        onOpenChange={setCustomStatusOpen}
        title="Custom Status"
        description="Set a short status message visible to friends and community members."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void updateMyProfile({ custom_status: customStatusDraft.trim() })
              .then(() => setCustomStatusOpen(false))
              .catch(() => {});
          }}
          className="space-y-3"
        >
          <input
            type="text"
            value={customStatusDraft}
            onChange={(e) => setCustomStatusDraft(e.target.value)}
            maxLength={128}
            placeholder="What are you up to?"
            className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-3 py-2 text-sm text-[var(--vox-text-primary)] outline-none focus:border-[var(--vox-accent)]"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCustomStatusOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save
            </Button>
          </div>
        </form>
      </Modal>

      {serverDetails && (
        <CommunitySettingsModal
          open={communitySettingsOpen}
          onOpenChange={setCommunitySettingsOpen}
          details={serverDetails}
        />
      )}
    </aside>
  );
}
