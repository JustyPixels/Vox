import { Bell, ChevronDown, Hash, PhoneCall, Search, Users, Volume2 } from "lucide-react";

import { cn } from "../../lib/cn";
import { PREVIEW_COMMUNITIES, PREVIEW_DMS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useMessageStore } from "../../stores/messageStore";
import { useUiStore, type ViewMode } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Button, DropdownMenu, DropdownMenuItem, DropdownMenuLabel, Input, Tooltip } from "../ui";

const VIEW_MODES: { value: ViewMode; label: string }[] = [
  { value: "normal", label: "Normal View" },
  { value: "loading", label: "Loading State" },
  { value: "error", label: "Error State" },
  { value: "empty", label: "Empty State" },
];

export function ChannelHeader() {
  const {
    activeScope,
    homeView,
    activeChannelId,
    activeDmId,
    memberListOpen,
    viewMode,
    searchQuery,
    toggleMemberList,
    setViewMode,
    setSearchQuery,
  } = useUiStore();

  const { user } = useAuthStore();
  const { detailsById } = useCommunityStore();
  const { dms } = useMessageStore();
  const { activeCall, startCall } = useVoiceStore();

  const serverChannel = user
    ? detailsById[activeScope]?.channels.find((c) => c.id === activeChannelId)
    : undefined;
  const community = PREVIEW_COMMUNITIES.find((c) => c.id === activeScope);
  const channel = user ? serverChannel : community?.channels.find((c) => c.id === activeChannelId);
  const previewDm = PREVIEW_DMS.find((d) => d.id === activeDmId);
  const liveDm = user ? dms.find((d) => d.channel_id === activeDmId) : undefined;

  let title = "Friends";
  let subtitle: string | undefined;
  let icon = <Users className="h-4 w-4 text-[var(--vox-accent)]" />;

  if (activeScope === "home") {
    if (homeView === "notifications") {
      title = "Notifications";
      icon = <Bell className="h-4 w-4 text-[var(--vox-accent)]" />;
    } else if (homeView === "dm") {
      if (user && liveDm) {
        title = liveDm.peer_display_name;
        subtitle = `@${liveDm.peer_username}`;
        icon = <Hash className="h-4 w-4 text-[var(--vox-accent)]" />;
      } else if (!user && previewDm) {
        title = previewDm.peerName;
        subtitle = "Direct Message Preview";
        icon = <Hash className="h-4 w-4 text-[var(--vox-accent)]" />;
      }
    }
  } else if (channel) {
    title = channel.name;
    subtitle = channel.topic;
    icon =
      channel.kind === "voice" ? (
        <Volume2 className="h-4 w-4 text-[var(--vox-accent)]" />
      ) : (
        <Hash className="h-4 w-4 text-[var(--vox-text-muted)]" />
      );
  }

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--vox-border-subtle)] bg-[var(--vox-bg-surface)] px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        {icon}
        <h1 className="truncate text-sm font-semibold text-[var(--vox-text-primary)]">{title}</h1>
        {subtitle && (
          <span className="hidden md:inline truncate border-l border-[var(--vox-border-subtle)] pl-2.5 text-xs text-[var(--vox-text-secondary)]">
            {subtitle}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {user && activeScope === "home" && homeView === "dm" && liveDm && !activeCall && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Start voice call with ${liveDm.peer_display_name}`}
            onClick={() => void startCall(liveDm.channel_id, [liveDm.peer_user_id]).catch(() => {})}
          >
            <PhoneCall className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Call</span>
          </Button>
        )}
        <div className="hidden sm:block w-44">
          <Input
            aria-label="Filter messages"
            placeholder="Filter..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leadingIcon={<Search className="h-3.5 w-3.5" />}
            className="h-7 text-xs"
          />
        </div>

        <DropdownMenu
          trigger={
            <Button variant="secondary" size="sm" aria-label="Preview View State">
              <span>{VIEW_MODES.find((v) => v.value === viewMode)?.label}</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
          }
        >
          <DropdownMenuLabel>QA View States</DropdownMenuLabel>
          {VIEW_MODES.map((mode) => (
            <DropdownMenuItem key={mode.value} onSelect={() => setViewMode(mode.value)}>
              {mode.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenu>

        {activeScope !== "home" && (
          <Tooltip content={memberListOpen ? "Hide Member List" : "Show Member List"}>
            <Button
              variant="icon"
              aria-label="Toggle Member List"
              aria-pressed={memberListOpen}
              onClick={toggleMemberList}
              className={cn(memberListOpen && "text-[var(--vox-accent)]")}
            >
              <Users className="h-4 w-4" />
            </Button>
          </Tooltip>
        )}
      </div>
    </header>
  );
}
