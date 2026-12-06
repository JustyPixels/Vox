import { Plus } from "lucide-react";

import { PREVIEW_COMMUNITIES, PREVIEW_DMS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useUiStore } from "../../stores/uiStore";
import { VoxLogo } from "../VoxLogo";
import { ServerIcon, Tooltip } from "../ui";

export function ServerRail() {
  const { user } = useAuthStore();
  const { communities, loadCommunityDetails } = useCommunityStore();
  const { activeScope, selectHome, selectCommunity, selectChannel, setAddCommunityModalOpen } =
    useUiStore();

  const totalUnreadDms = user ? 0 : PREVIEW_DMS.reduce((acc, dm) => acc + dm.unreadCount, 0);

  const handleSelectServerCommunity = (id: string) => {
    selectCommunity(id);
    void loadCommunityDetails(id)
      .then((details) => {
        if (details.channels[0]) {
          selectChannel(details.channels[0].id);
        }
      })
      .catch(() => {});
  };

  return (
    <nav
      aria-label="Communities and Home"
      className="flex w-[68px] shrink-0 flex-col items-center gap-2.5 border-r border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] py-3 overflow-y-auto"
    >
      <ServerIcon
        name="Home & Direct Messages"
        active={activeScope === "home"}
        unreadCount={totalUnreadDms}
        onClick={() => selectHome()}
        icon={<VoxLogo className="h-7 w-7" />}
      />

      <div className="h-px w-8 bg-[var(--vox-border-subtle)]" />

      <div className="flex w-full flex-col items-center gap-2">
        {user
          ? communities.map((community) => (
              <ServerIcon
                key={community.id}
                name={community.name}
                initials={community.name.slice(0, 2).toUpperCase()}
                active={activeScope === community.id}
                onClick={() => handleSelectServerCommunity(community.id)}
              />
            ))
          : PREVIEW_COMMUNITIES.map((community) => (
              <ServerIcon
                key={community.id}
                name={community.name}
                initials={community.initials}
                accentColor={community.accentColor}
                active={activeScope === community.id}
                unreadCount={community.unreadCount}
                hasUnread={community.hasUnread}
                onClick={() => selectCommunity(community.id)}
              />
            ))}
      </div>

      <div className="mt-1">
        <Tooltip content="Create or Join Community" side="right">
          <button
            type="button"
            aria-label="Add or Join Community"
            onClick={() => setAddCommunityModalOpen(true)}
            className="flex h-11 w-11 items-center justify-center rounded-[22px] hover:rounded-[14px] border border-dashed border-[var(--vox-border-strong)] bg-[var(--vox-bg-elevated)] text-[var(--vox-accent)] hover:border-[var(--vox-accent)] hover:bg-[var(--vox-accent-subtle)] transition-all cursor-pointer"
          >
            <Plus className="h-5 w-5" />
          </button>
        </Tooltip>
      </div>
    </nav>
  );
}
