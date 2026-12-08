import { type FormEvent, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";

import { cn } from "../../lib/cn";
import { formatError } from "../../lib/ipc";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useUiStore } from "../../stores/uiStore";
import { Button, Input, Modal } from "../ui";

export function AddCommunityModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user, reopenWizard } = useAuthStore();
  const { createCommunity, joinByInvite } = useCommunityStore();
  const { selectCommunity, selectChannel } = useUiStore();

  const [tab, setTab] = useState<"create" | "join">("create");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const details = await createCommunity(name, description || undefined);
      selectCommunity(details.community.id);
      if (details.channels[0]) {
        selectChannel(details.channels[0].id);
      }
      setName("");
      setDescription("");
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err, "Failed to create community."));
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const details = await joinByInvite(inviteCode);
      selectCommunity(details.community.id);
      if (details.channels[0]) {
        selectChannel(details.channels[0].id);
      }
      setInviteCode("");
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err, "Failed to join community."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Create or Join Community"
      description={
        user
          ? "Create a new self-hosted community or join an existing one with an invite code."
          : "Connect to a Vox server to create or join communities."
      }
    >
      {!user ? (
        <div className="space-y-4">
          <p className="text-sm text-[var(--vox-text-secondary)]">
            You are currently in offline UI Preview Mode. Connect to a Vox server and sign in to
            create or join real communities.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                void reopenWizard();
              }}
            >
              Connect to Server
            </Button>
          </div>
        </div>
      ) : (
        <Tabs.Root value={tab} onValueChange={(v) => setTab(v as "create" | "join")}>
          <Tabs.List className="mb-4 inline-flex gap-1 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] p-1">
            <Tabs.Trigger
              value="create"
              className={cn(
                "rounded-[var(--vox-radius-sm)] px-3 py-1 text-xs font-medium cursor-pointer",
                tab === "create"
                  ? "bg-[var(--vox-accent-subtle)] text-[var(--vox-accent)]"
                  : "text-[var(--vox-text-secondary)]",
              )}
            >
              Create Community
            </Tabs.Trigger>
            <Tabs.Trigger
              value="join"
              className={cn(
                "rounded-[var(--vox-radius-sm)] px-3 py-1 text-xs font-medium cursor-pointer",
                tab === "join"
                  ? "bg-[var(--vox-accent-subtle)] text-[var(--vox-accent)]"
                  : "text-[var(--vox-text-secondary)]",
              )}
            >
              Join via Invite
            </Tabs.Trigger>
          </Tabs.List>

          {error && (
            <div
              role="alert"
              className="mb-3 rounded-[var(--vox-radius-sm)] border border-[var(--vox-danger)]/40 bg-[var(--vox-danger)]/10 p-2.5 text-xs text-[var(--vox-danger)]"
            >
              {error}
            </div>
          )}

          <Tabs.Content value="create">
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
              <Input
                label="Community Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Engineering Guild"
                required
              />
              <Input
                label="Description (Optional)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Self-hosted team collaboration"
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" loading={busy}>
                  Create Community
                </Button>
              </div>
            </form>
          </Tabs.Content>

          <Tabs.Content value="join">
            <form onSubmit={(e) => void handleJoin(e)} className="space-y-3">
              <Input
                label="Invite Code"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="ABCD2345"
                required
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" loading={busy}>
                  Join Community
                </Button>
              </div>
            </form>
          </Tabs.Content>
        </Tabs.Root>
      )}
    </Modal>
  );
}
