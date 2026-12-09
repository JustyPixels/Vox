import { useEffect, useState } from "react";

import { isTauriRuntime, profileGetPublic, type PublicUserProfile } from "../../lib/ipc";
import { formatUserHandle, useProfileMediaUrl } from "../../lib/profileMedia";
import { Avatar, type PresenceStatus } from "./Avatar";
import { Modal } from "./Modal";

export interface ProfileCardSubject {
  userId: string;
  username: string;
  tag?: string;
  displayName: string;
  avatarKey?: string;
  bannerKey?: string;
  bio?: string;
  status?: string;
  customStatus?: string | null;
}

export function UserProfileModal({
  subject,
  open,
  onOpenChange,
}: {
  subject: ProfileCardSubject | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [freshProfile, setFreshProfile] = useState<PublicUserProfile | null>(null);

  useEffect(() => {
    if (!open || !subject || !isTauriRuntime()) {
      setFreshProfile(null);
      return;
    }
    let cancelled = false;
    void profileGetPublic(subject.userId)
      .then((p) => {
        if (!cancelled) setFreshProfile(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, subject]);

  const userId = freshProfile?.id ?? subject?.userId;
  const displayName = freshProfile?.display_name ?? subject?.displayName ?? "User";
  const username = freshProfile?.username ?? subject?.username ?? "user";
  const tag = freshProfile?.tag ?? subject?.tag;
  const avatarKey = freshProfile?.avatar_key ?? subject?.avatarKey;
  const bannerKey = freshProfile?.banner_key ?? subject?.bannerKey;
  const bio = freshProfile?.bio ?? subject?.bio;
  const status = (freshProfile?.status ?? subject?.status ?? "offline") as PresenceStatus;
  const customStatus = freshProfile?.custom_status ?? subject?.customStatus;

  const bannerUrl = useProfileMediaUrl(userId, "banner", bannerKey);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={displayName} className="max-w-md">
      {subject && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)]">
            <div className="relative h-28 w-full bg-gradient-to-r from-teal-600/40 via-cyan-600/30 to-indigo-600/40">
              {bannerUrl && (
                <img
                  src={bannerUrl}
                  alt={`${displayName} banner`}
                  className="h-full w-full object-cover"
                />
              )}
            </div>
            <div className="px-4 pb-4">
              <div className="-mt-8 mb-2 flex items-end justify-between">
                <div className="rounded-full border-4 border-[var(--vox-bg-elevated)] bg-[var(--vox-bg-elevated)]">
                  <Avatar
                    name={displayName}
                    userId={userId}
                    avatarKey={avatarKey}
                    size="lg"
                    status={status}
                  />
                </div>
              </div>
              <p className="text-base font-bold text-[var(--vox-text-primary)]">{displayName}</p>
              <p className="text-xs font-mono text-[var(--vox-text-muted)]">
                {formatUserHandle(username, tag)}
              </p>
              {customStatus && (
                <p className="mt-2 rounded-[var(--vox-radius-sm)] bg-[var(--vox-bg-canvas)]/70 px-2.5 py-1.5 text-xs text-[var(--vox-text-secondary)]">
                  {customStatus}
                </p>
              )}
              <div className="mt-3 border-t border-[var(--vox-border-subtle)] pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
                  About Me
                </p>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--vox-text-secondary)]">
                  {bio?.trim() ? bio : "No bio set yet."}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
