import { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import {
  Check,
  MessageSquare,
  PhoneCall,
  Search,
  ShieldBan,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import { cn } from "../../lib/cn";
import { formatUserHandle } from "../../lib/profileMedia";
import { PREVIEW_FRIENDS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useFriendsStore } from "../../stores/friendsStore";
import { useMessageStore } from "../../stores/messageStore";
import { type FriendsTab, useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import {
  Avatar,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Modal,
  type PresenceStatus,
  type ProfileCardSubject,
  UserProfileModal,
} from "../ui";

const TAB_ITEMS: { value: FriendsTab; label: string }[] = [
  { value: "online", label: "Online" },
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "blocked", label: "Blocked" },
];

export function FriendsView() {
  const { user } = useAuthStore();
  const isLive = user != null;

  const { viewMode, setViewMode, friendsTab, setFriendsTab, openDmWithPeer, selectDm } =
    useUiStore();
  const {
    friends,
    incomingRequests,
    outgoingRequests,
    blocked,
    loading,
    error,
    fetchFriends,
    sendRequest,
    acceptRequest,
    deleteRequest,
    removeFriend,
    blockUser,
    unblockUser,
  } = useFriendsStore();
  const { openDm } = useMessageStore();
  const { startCall } = useVoiceStore();

  const [filter, setFilter] = useState("");
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [friendUsername, setFriendUsername] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<ProfileCardSubject | null>(null);

  if (!isLive && viewMode === "loading") {
    return <LoadingState label="Loading friends list..." />;
  }

  if (!isLive && viewMode === "error") {
    return (
      <ErrorState
        title="Unable to fetch friends (Preview)"
        message="Simulated error state. Click Retry to return to the friends list."
        onRetry={() => setViewMode("normal")}
      />
    );
  }

  if (isLive && loading && friends.length === 0 && incomingRequests.length === 0) {
    return <LoadingState label="Loading friends list..." />;
  }

  if (isLive && error && friends.length === 0) {
    return (
      <ErrorState
        title="Unable to load friends"
        message={error}
        onRetry={() => void fetchFriends()}
      />
    );
  }

  const query = filter.trim().toLowerCase();

  const filteredPreview =
    viewMode === "empty"
      ? []
      : PREVIEW_FRIENDS.filter((friend) => {
          const matchesQuery =
            !query ||
            friend.displayName.toLowerCase().includes(query) ||
            friend.username.toLowerCase().includes(query);
          if (!matchesQuery) return false;

          if (friendsTab === "online") {
            return friend.relation === "friend" && friend.status !== "offline";
          }
          if (friendsTab === "all") {
            return friend.relation === "friend";
          }
          if (friendsTab === "pending") {
            return friend.relation === "pending_incoming" || friend.relation === "pending_outgoing";
          }
          return friend.relation === "blocked";
        });

  const liveFriends = friends.filter((f) => {
    const matches =
      !query ||
      f.display_name.toLowerCase().includes(query) ||
      f.username.toLowerCase().includes(query);
    if (!matches) return false;
    return friendsTab === "online" ? f.status !== "offline" : true;
  });

  const liveIncoming = incomingRequests.filter(
    (r) =>
      !query ||
      r.display_name.toLowerCase().includes(query) ||
      r.username.toLowerCase().includes(query),
  );

  const liveOutgoing = outgoingRequests.filter(
    (r) =>
      !query ||
      r.display_name.toLowerCase().includes(query) ||
      r.username.toLowerCase().includes(query),
  );

  const liveBlocked = blocked.filter(
    (b) =>
      !query ||
      b.display_name.toLowerCase().includes(query) ||
      b.username.toLowerCase().includes(query),
  );

  const handleSendFriendRequest = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = friendUsername.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    void sendRequest(trimmed)
      .then((res) => {
        setFriendUsername("");
        setFeedback({
          kind: "ok",
          text:
            res.status === "accepted"
              ? `You are now friends with ${res.friend?.display_name ?? trimmed}!`
              : `Friend request sent to @${res.request?.username ?? trimmed}.`,
        });
      })
      .catch((err) => {
        setFeedback({ kind: "err", text: String(err) });
      })
      .finally(() => setSubmitting(false));
  };

  const handleOpenDm = (userId: string) => {
    setActionError(null);
    void openDm({ target_user_id: userId })
      .then((thread) => selectDm(thread.channel_id))
      .catch((err) => setActionError(String(err)));
  };

  const handleStartCall = (userId: string) => {
    setActionError(null);
    void openDm({ target_user_id: userId })
      .then((thread) => startCall(thread.channel_id, [userId]))
      .catch((err) => setActionError(String(err)));
  };

  const renderLiveTabBody = () => {
    if (friendsTab === "online" || friendsTab === "all") {
      if (liveFriends.length === 0) {
        return (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title={friendsTab === "online" ? "No friends online" : "No friends yet"}
            description="Send a friend request by username to connect and start direct messages."
          />
        );
      }
      return (
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--vox-border-subtle)]">
          {liveFriends.map((friend) => (
            <div
              key={friend.user_id}
              className="flex items-center justify-between gap-3 py-3 px-2 rounded-[var(--vox-radius-sm)] hover:bg-[var(--vox-bg-hover)] transition-colors"
            >
              <button
                type="button"
                onClick={() =>
                  setSelectedProfile({
                    userId: friend.user_id,
                    username: friend.username,
                    tag: friend.tag,
                    displayName: friend.display_name,
                    avatarKey: friend.avatar_key,
                    bannerKey: friend.banner_key,
                    bio: friend.bio,
                    status: friend.status,
                    customStatus: friend.custom_status,
                  })
                }
                className="flex items-center gap-3 min-w-0 cursor-pointer text-left"
              >
                <Avatar
                  name={friend.display_name}
                  userId={friend.user_id}
                  avatarKey={friend.avatar_key}
                  size="md"
                  status={(friend.status as PresenceStatus) || "offline"}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">{friend.display_name}</span>
                    <span className="text-xs text-[var(--vox-text-muted)]">
                      {formatUserHandle(friend.username, friend.tag)}
                    </span>
                  </div>
                  <p className="truncate text-xs text-[var(--vox-text-secondary)]">
                    {friend.custom_status ?? friend.status}
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Message ${friend.display_name}`}
                  onClick={() => handleOpenDm(friend.user_id)}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Message</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Call ${friend.display_name}`}
                  onClick={() => handleStartCall(friend.user_id)}
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${friend.display_name}`}
                  onClick={() =>
                    void removeFriend(friend.user_id).catch((e) => setActionError(String(e)))
                  }
                >
                  <UserMinus className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Block ${friend.display_name}`}
                  onClick={() =>
                    void blockUser(friend.user_id).catch((e) => setActionError(String(e)))
                  }
                >
                  <ShieldBan className="h-3.5 w-3.5 text-[var(--vox-danger)]" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (friendsTab === "pending") {
      if (liveIncoming.length === 0 && liveOutgoing.length === 0) {
        return (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No pending friend requests"
            description="Incoming and outgoing friend requests will appear here."
          />
        );
      }
      return (
        <div className="flex-1 overflow-y-auto space-y-4">
          {liveIncoming.length > 0 && (
            <div>
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
                Incoming — {liveIncoming.length}
              </p>
              <div className="divide-y divide-[var(--vox-border-subtle)]">
                {liveIncoming.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-3 py-2.5 px-2 rounded-[var(--vox-radius-sm)] hover:bg-[var(--vox-bg-hover)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        name={req.display_name}
                        userId={req.user_id}
                        avatarKey={req.avatar_key}
                        size="md"
                        status={(req.status as PresenceStatus) || "offline"}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{req.display_name}</p>
                        <p className="truncate text-xs text-[var(--vox-text-muted)]">
                          {formatUserHandle(req.username, req.tag)} · Incoming request
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        aria-label={`Accept ${req.display_name}`}
                        onClick={() =>
                          void acceptRequest(req.id).catch((e) => setActionError(String(e)))
                        }
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Accept</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Decline ${req.display_name}`}
                        onClick={() =>
                          void deleteRequest(req.id).catch((e) => setActionError(String(e)))
                        }
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {liveOutgoing.length > 0 && (
            <div>
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
                Outgoing — {liveOutgoing.length}
              </p>
              <div className="divide-y divide-[var(--vox-border-subtle)]">
                {liveOutgoing.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-3 py-2.5 px-2 rounded-[var(--vox-radius-sm)] hover:bg-[var(--vox-bg-hover)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        name={req.display_name}
                        userId={req.user_id}
                        avatarKey={req.avatar_key}
                        size="md"
                        status={(req.status as PresenceStatus) || "offline"}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{req.display_name}</p>
                        <p className="truncate text-xs text-[var(--vox-text-muted)]">
                          {formatUserHandle(req.username, req.tag)} · Outgoing request
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void deleteRequest(req.id).catch((e) => setActionError(String(e)))
                      }
                    >
                      Cancel
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    if (liveBlocked.length === 0) {
      return (
        <EmptyState
          icon={<ShieldBan className="h-6 w-6" />}
          title="No blocked users"
          description="Blocked users cannot send you direct messages or friend requests."
        />
      );
    }

    return (
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--vox-border-subtle)]">
        {liveBlocked.map((b) => (
          <div
            key={b.user_id}
            className="flex items-center justify-between gap-3 py-3 px-2 rounded-[var(--vox-radius-sm)] hover:bg-[var(--vox-bg-hover)]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Avatar name={b.display_name} size="md" status="offline" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{b.display_name}</p>
                <p className="truncate text-xs text-[var(--vox-text-muted)]">@{b.username}</p>
              </div>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void unblockUser(b.user_id).catch((e) => setActionError(String(e)))}
            >
              Unblock
            </Button>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-[var(--vox-bg-surface)] p-5 gap-4">
      <Tabs.Root value={friendsTab} onValueChange={(v) => setFriendsTab(v as FriendsTab)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs.List
            aria-label="Friends filter tabs"
            className="inline-flex items-center gap-1 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] p-1"
          >
            {TAB_ITEMS.map((tab) => (
              <Tabs.Trigger
                key={tab.value}
                value={tab.value}
                className={cn(
                  "rounded-[var(--vox-radius-sm)] px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                  friendsTab === tab.value
                    ? "bg-[var(--vox-accent-subtle)] text-[var(--vox-accent)]"
                    : "text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)]",
                )}
              >
                {tab.label}
                {isLive && tab.value === "pending" && incomingRequests.length > 0 && (
                  <span className="ml-1.5 rounded-full bg-[var(--vox-accent)] px-1.5 py-0.2 text-[10px] text-white">
                    {incomingRequests.length}
                  </span>
                )}
              </Tabs.Trigger>
            ))}
          </Tabs.List>

          <div className="flex items-center gap-2">
            <div className="w-48">
              <Input
                aria-label="Search friends"
                placeholder="Search friends..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                leadingIcon={<Search className="h-3.5 w-3.5" />}
                className="h-8 text-xs"
              />
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setFeedback(null);
                setAddFriendOpen(true);
              }}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Add Friend</span>
            </Button>
          </div>
        </div>
      </Tabs.Root>

      {actionError && (
        <div className="rounded-[var(--vox-radius-sm)] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {actionError}
        </div>
      )}

      {isLive ? (
        renderLiveTabBody()
      ) : filteredPreview.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No friends in this view"
          description="No preview contacts match the selected tab or search filter."
          action={
            viewMode === "empty" ? (
              <Button variant="secondary" size="sm" onClick={() => setViewMode("normal")}>
                Restore Friends
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--vox-border-subtle)]">
          {filteredPreview.map((friend) => (
            <div
              key={friend.id}
              className="flex items-center justify-between gap-3 py-3 px-2 rounded-[var(--vox-radius-sm)] hover:bg-[var(--vox-bg-hover)] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  name={friend.displayName}
                  color={friend.color}
                  size="md"
                  status={friend.status}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">{friend.displayName}</span>
                    <span className="text-xs text-[var(--vox-text-muted)]">@{friend.username}</span>
                  </div>
                  <p className="truncate text-xs text-[var(--vox-text-secondary)]">
                    {friend.customStatus ?? friend.status}
                  </p>
                </div>
              </div>

              {friend.relation === "friend" && (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Message ${friend.displayName}`}
                  onClick={() => openDmWithPeer(friend.id)}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Message</span>
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={addFriendOpen}
        onOpenChange={setAddFriendOpen}
        title={isLive ? "Add Friend" : "Add Friend (Preview)"}
        description={
          isLive
            ? "Enter a Username#TAG (or unique username) to send a friend request."
            : "Friend requests require an authenticated Vox server connection."
        }
      >
        {isLive ? (
          <form onSubmit={handleSendFriendRequest} className="space-y-3">
            <Input
              label="Username#TAG"
              placeholder="e.g. alex#4829"
              value={friendUsername}
              onChange={(e) => setFriendUsername(e.target.value)}
            />
            {feedback && (
              <p
                className={cn(
                  "text-xs",
                  feedback.kind === "ok" ? "text-emerald-400" : "text-rose-400",
                )}
              >
                {feedback.text}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAddFriendOpen(false)}>
                Close
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submitting || !friendUsername.trim()}
              >
                {submitting ? "Sending..." : "Send Friend Request"}
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-[var(--vox-text-secondary)]">
            Sign in to a Vox server to send friend requests, accept incoming requests, and manage
            blocked users.
          </p>
        )}
      </Modal>
      <UserProfileModal
        subject={selectedProfile}
        open={selectedProfile != null}
        onOpenChange={(open) => {
          if (!open) setSelectedProfile(null);
        }}
      />
    </div>
  );
}
