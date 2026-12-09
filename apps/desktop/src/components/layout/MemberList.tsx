import { useState } from "react";
import { MessageSquare, ShieldBan, User, UserPlus } from "lucide-react";

import { formatUserHandle } from "../../lib/profileMedia";
import { PREVIEW_COMMUNITIES, type PreviewMember } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useFriendsStore } from "../../stores/friendsStore";
import { useMessageStore } from "../../stores/messageStore";
import { useUiStore } from "../../stores/uiStore";
import {
  Avatar,
  ContextMenu,
  ContextMenuItem,
  type PresenceStatus,
  type ProfileCardSubject,
  UserProfileModal,
} from "../ui";

const GROUP_ORDER: PreviewMember["roleGroup"][] = ["Administrators", "Moderators", "Members"];

export function MemberList() {
  const { user } = useAuthStore();
  const { detailsById } = useCommunityStore();
  const { presenceByUserId, sendRequest, blockUser } = useFriendsStore();
  const { openDm } = useMessageStore();
  const { activeScope, memberListOpen, openDmWithPeer, selectDm } = useUiStore();
  const [selectedProfile, setSelectedProfile] = useState<ProfileCardSubject | null>(null);

  if (!memberListOpen || activeScope === "home") {
    return null;
  }

  if (user) {
    const details = detailsById[activeScope];
    if (!details) return null;

    return (
      <aside
        aria-label="Community Members"
        className="hidden lg:flex w-60 shrink-0 flex-col border-l border-[var(--vox-border-subtle)] bg-[var(--vox-bg-sidebar)] p-3 overflow-y-auto space-y-3"
      >
        <h2 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
          Members — {details.members.length}
        </h2>
        <div className="space-y-0.5">
          {details.members.map((member) => {
            const livePresence = presenceByUserId[member.user_id];
            const effectiveStatus = (livePresence?.status ??
              member.status ??
              "offline") as PresenceStatus;
            const effectiveCustom =
              livePresence !== undefined ? livePresence.custom_status : member.custom_status;
            const row = (
              <button
                type="button"
                onClick={() =>
                  setSelectedProfile({
                    userId: member.user_id,
                    username: member.username,
                    tag: member.tag,
                    displayName: member.display_name,
                    avatarKey: member.avatar_key,
                    bannerKey: member.banner_key,
                    bio: member.bio,
                    status: effectiveStatus,
                    customStatus: effectiveCustom,
                  })
                }
                className="flex w-full items-center gap-2.5 rounded-[var(--vox-radius-sm)] px-2 py-1.5 hover:bg-[var(--vox-bg-hover)] transition-colors cursor-pointer text-left"
              >
                <Avatar
                  name={member.display_name}
                  userId={member.user_id}
                  avatarKey={member.avatar_key}
                  size="sm"
                  status={effectiveStatus}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium">{member.display_name}</span>
                    {member.is_owner && (
                      <span className="rounded bg-[var(--vox-accent-subtle)] px-1 py-0.5 text-[9px] font-semibold text-[var(--vox-accent)]">
                        Owner
                      </span>
                    )}
                  </div>
                  {effectiveCustom && (
                    <p className="truncate text-[11px] text-[var(--vox-text-muted)]">
                      {effectiveCustom}
                    </p>
                  )}
                </div>
              </button>
            );

            if (member.user_id === user.id) {
              return <div key={member.user_id}>{row}</div>;
            }

            return (
              <ContextMenu
                key={member.user_id}
                items={
                  <>
                    <ContextMenuItem
                      icon={<MessageSquare className="h-3.5 w-3.5" />}
                      onSelect={() => {
                        void openDm({ target_user_id: member.user_id })
                          .then((dm) => selectDm(dm.channel_id))
                          .catch(() => {});
                      }}
                    >
                      Message {member.display_name}
                    </ContextMenuItem>
                    <ContextMenuItem
                      icon={<User className="h-3.5 w-3.5" />}
                      onSelect={() =>
                        setSelectedProfile({
                          userId: member.user_id,
                          username: member.username,
                          tag: member.tag,
                          displayName: member.display_name,
                          avatarKey: member.avatar_key,
                          bannerKey: member.banner_key,
                          bio: member.bio,
                          status: effectiveStatus,
                          customStatus: effectiveCustom,
                        })
                      }
                    >
                      View Profile ({formatUserHandle(member.username, member.tag)})
                    </ContextMenuItem>
                    <ContextMenuItem
                      icon={<UserPlus className="h-3.5 w-3.5" />}
                      onSelect={() => {
                        void sendRequest(formatUserHandle(member.username, member.tag)).catch(
                          () => {},
                        );
                      }}
                    >
                      Add Friend
                    </ContextMenuItem>
                    <ContextMenuItem
                      destructive
                      icon={<ShieldBan className="h-3.5 w-3.5" />}
                      onSelect={() => {
                        void blockUser(member.user_id).catch(() => {});
                      }}
                    >
                      Block User
                    </ContextMenuItem>
                  </>
                }
              >
                {row}
              </ContextMenu>
            );
          })}
        </div>
        <UserProfileModal
          subject={selectedProfile}
          open={selectedProfile != null}
          onOpenChange={(open) => {
            if (!open) setSelectedProfile(null);
          }}
        />
      </aside>
    );
  }

  const community = PREVIEW_COMMUNITIES.find((c) => c.id === activeScope);
  if (!community) {
    return null;
  }

  return (
    <aside
      aria-label="Community Members"
      className="hidden lg:flex w-60 shrink-0 flex-col border-l border-[var(--vox-border-subtle)] bg-[var(--vox-bg-sidebar)] p-3 overflow-y-auto space-y-4"
    >
      {GROUP_ORDER.map((group) => {
        const members = community.members.filter((m) => m.roleGroup === group);
        if (members.length === 0) return null;

        return (
          <div key={group}>
            <h2 className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
              {group} — {members.length}
            </h2>
            <div className="space-y-0.5">
              {members.map((member) => (
                <ContextMenu
                  key={member.id}
                  items={
                    <>
                      <ContextMenuItem
                        icon={<MessageSquare className="h-3.5 w-3.5" />}
                        onSelect={() => openDmWithPeer(member.id)}
                      >
                        Message {member.displayName}
                      </ContextMenuItem>
                      <ContextMenuItem icon={<User className="h-3.5 w-3.5" />} onSelect={() => {}}>
                        @{member.username}
                      </ContextMenuItem>
                    </>
                  }
                >
                  <div className="flex items-center gap-2.5 rounded-[var(--vox-radius-sm)] px-2 py-1.5 hover:bg-[var(--vox-bg-hover)] transition-colors cursor-default">
                    <Avatar
                      name={member.displayName}
                      color={member.color}
                      size="sm"
                      status={member.status}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="truncate text-xs font-medium"
                          style={{ color: member.status === "offline" ? undefined : member.color }}
                        >
                          {member.displayName}
                        </span>
                        {member.roleBadge && (
                          <span className="rounded bg-[var(--vox-bg-elevated)] px-1 py-0.5 text-[9px] font-semibold text-[var(--vox-text-secondary)]">
                            {member.roleBadge}
                          </span>
                        )}
                      </div>
                      {member.customStatus && (
                        <p className="truncate text-[11px] text-[var(--vox-text-muted)]">
                          {member.customStatus}
                        </p>
                      )}
                    </div>
                  </div>
                </ContextMenu>
              ))}
            </div>
          </div>
        );
      })}
    </aside>
  );
}
