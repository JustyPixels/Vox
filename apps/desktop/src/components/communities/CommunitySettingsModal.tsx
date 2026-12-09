import { type FormEvent, useEffect, useState } from "react";
import { Copy, Hash, Plus, Shield, Trash2, UserMinus, Users, Volume2 } from "lucide-react";

import { cn } from "../../lib/cn";
import { type CommunityDetails, formatError, hasPermission, VOX_PERMISSIONS } from "../../lib/ipc";
import { formatUserHandle } from "../../lib/profileMedia";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useUiStore } from "../../stores/uiStore";
import { Button, ConfirmDialog, Input, Modal, Switch } from "../ui";

type CommunityTab = "overview" | "channels" | "roles" | "members" | "invites";

const PERMISSION_FLAGS: { bit: number; label: string }[] = [
  { bit: VOX_PERMISSIONS.MANAGE_SERVER, label: "Manage Server" },
  { bit: VOX_PERMISSIONS.MANAGE_CHANNELS, label: "Manage Channels" },
  { bit: VOX_PERMISSIONS.MANAGE_ROLES, label: "Manage Roles" },
  { bit: VOX_PERMISSIONS.MANAGE_MEMBERS, label: "Manage Members (Kick)" },
  { bit: VOX_PERMISSIONS.CREATE_INVITE, label: "Create Invites" },
  { bit: VOX_PERMISSIONS.SEND_MESSAGES, label: "Send Messages" },
  { bit: VOX_PERMISSIONS.ATTACH_FILES, label: "Attach Files" },
  { bit: VOX_PERMISSIONS.CONNECT_VOICE, label: "Connect to Voice" },
  { bit: VOX_PERMISSIONS.SPEAK, label: "Speak in Voice" },
  { bit: VOX_PERMISSIONS.SHARE_SCREEN, label: "Share Screen" },
  { bit: VOX_PERMISSIONS.USE_CAMERA, label: "Use Camera" },
];

export function CommunitySettingsModal({
  open,
  onOpenChange,
  details,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  details: CommunityDetails;
}) {
  const { user } = useAuthStore();
  const {
    invitesByCommunity,
    updateCommunity,
    deleteCommunity,
    leaveCommunity,
    createChannel,
    deleteChannel,
    createRole,
    updateRole,
    deleteRole,
    toggleMemberRole,
    kickMember,
    fetchInvites,
    createInvite,
  } = useCommunityStore();
  const { selectHome } = useUiStore();

  const [tab, setTab] = useState<CommunityTab>("overview");
  const [name, setName] = useState(details.community.name);
  const [desc, setDesc] = useState(details.community.description ?? "");
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelKind, setNewChannelKind] = useState<"text" | "voice">("text");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRolePerms, setNewRolePerms] = useState<number>(
    VOX_PERMISSIONS.SEND_MESSAGES |
      VOX_PERMISSIONS.ATTACH_FILES |
      VOX_PERMISSIONS.CONNECT_VOICE |
      VOX_PERMISSIONS.SPEAK |
      VOX_PERMISSIONS.SHARE_SCREEN |
      VOX_PERMISSIONS.USE_CAMERA,
  );
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editingRolePerms, setEditingRolePerms] = useState<number>(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const perms = details.community.my_permissions;
  const isOwner = user?.id === details.community.owner_id;
  const invites = invitesByCommunity[details.community.id] ?? [];

  useEffect(() => {
    setName(details.community.name);
    setDesc(details.community.description ?? "");
  }, [details.community]);

  useEffect(() => {
    if (open && tab === "invites") {
      void fetchInvites(details.community.id).catch(() => {});
    }
  }, [open, tab, details.community.id, fetchInvites]);

  const handleUpdateOverview = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await updateCommunity(details.community.id, { name, description: desc });
    } catch (err) {
      setError(formatError(err, "Update failed."));
    }
  };

  const handleCreateChannel = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createChannel(details.community.id, newChannelName, newChannelKind);
      setNewChannelName("");
    } catch (err) {
      setError(formatError(err, "Channel creation failed."));
    }
  };

  const handleCreateRole = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createRole(details.community.id, newRoleName, newRolePerms);
      setNewRoleName("");
    } catch (err) {
      setError(formatError(err, "Role creation failed."));
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`${details.community.name} — Settings`}
      description="Server-authoritative community, channel, role, and invite management"
      className="max-w-3xl"
    >
      {error && (
        <div
          role="alert"
          className="mb-3 rounded-[var(--vox-radius-sm)] border border-[var(--vox-danger)]/40 bg-[var(--vox-danger)]/10 p-2.5 text-xs text-[var(--vox-danger)]"
        >
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-5 min-h-[360px]">
        <nav className="flex sm:flex-col gap-1 sm:w-44 shrink-0 overflow-x-auto">
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "channels", label: "Channels" },
              { id: "roles", label: "Roles & RBAC" },
              { id: "members", label: "Members" },
              { id: "invites", label: "Invites" },
            ] satisfies { id: CommunityTab; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setError(null);
                setTab(item.id);
              }}
              className={cn(
                "rounded-[var(--vox-radius-sm)] px-3 py-2 text-left text-xs font-medium cursor-pointer transition-colors",
                tab === item.id
                  ? "bg-[var(--vox-bg-active)] text-[var(--vox-accent)]"
                  : "text-[var(--vox-text-secondary)] hover:bg-[var(--vox-bg-hover)]",
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex-1 border-t sm:border-t-0 sm:border-l border-[var(--vox-border-subtle)] pt-4 sm:pt-0 sm:pl-5 space-y-4">
          {tab === "overview" && (
            <form onSubmit={(e) => void handleUpdateOverview(e)} className="space-y-3">
              <Input
                label="Community Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!hasPermission(perms, VOX_PERMISSIONS.MANAGE_SERVER)}
              />
              <Input
                label="Description"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                disabled={!hasPermission(perms, VOX_PERMISSIONS.MANAGE_SERVER)}
              />
              <div className="flex items-center justify-between pt-3">
                {isOwner ? (
                  <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                    Delete Community
                  </Button>
                ) : (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      void leaveCommunity(details.community.id).then(() => {
                        onOpenChange(false);
                        selectHome("friends");
                      });
                    }}
                  >
                    Leave Community
                  </Button>
                )}

                {hasPermission(perms, VOX_PERMISSIONS.MANAGE_SERVER) && (
                  <Button type="submit" variant="primary" size="sm">
                    Save Changes
                  </Button>
                )}
              </div>
            </form>
          )}

          {tab === "channels" && (
            <div className="space-y-4">
              {hasPermission(perms, VOX_PERMISSIONS.MANAGE_CHANNELS) && (
                <form
                  onSubmit={(e) => void handleCreateChannel(e)}
                  className="flex gap-2 items-end"
                >
                  <Input
                    label="New Channel"
                    value={newChannelName}
                    onChange={(e) => setNewChannelName(e.target.value)}
                    placeholder="announcements"
                    required
                  />
                  <select
                    aria-label="Channel kind"
                    value={newChannelKind}
                    onChange={(e) => setNewChannelKind(e.target.value as "text" | "voice")}
                    className="h-9 rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2.5 text-xs"
                  >
                    <option value="text">Text</option>
                    <option value="voice">Voice</option>
                  </select>
                  <Button type="submit" variant="primary" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </form>
              )}

              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {details.channels.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      {ch.kind === "voice" ? (
                        <Volume2 className="h-3.5 w-3.5 text-[var(--vox-text-muted)]" />
                      ) : (
                        <Hash className="h-3.5 w-3.5 text-[var(--vox-text-muted)]" />
                      )}
                      {ch.name}
                    </span>
                    {hasPermission(perms, VOX_PERMISSIONS.MANAGE_CHANNELS) && (
                      <Button
                        variant="icon"
                        aria-label={`Delete ${ch.name}`}
                        onClick={() => void deleteChannel(details.community.id, ch.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--vox-danger)]" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "roles" && (
            <div className="space-y-4">
              {hasPermission(perms, VOX_PERMISSIONS.MANAGE_ROLES) && (
                <form onSubmit={(e) => void handleCreateRole(e)} className="space-y-2.5">
                  <div className="flex gap-2 items-end">
                    <Input
                      label="New Role Name"
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="Moderator"
                      required
                    />
                    <Button type="submit" variant="primary" size="sm">
                      Create Role
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {PERMISSION_FLAGS.map((flag) => {
                      const enabled = (newRolePerms & flag.bit) === flag.bit;
                      return (
                        <label
                          key={flag.bit}
                          className="flex items-center justify-between rounded border border-[var(--vox-border-subtle)] px-2.5 py-1.5"
                        >
                          <span>{flag.label}</span>
                          <Switch
                            checked={enabled}
                            onCheckedChange={(on) =>
                              setNewRolePerms((prev) => (on ? prev | flag.bit : prev & ~flag.bit))
                            }
                          />
                        </label>
                      );
                    })}
                  </div>
                </form>
              )}

              <div className="space-y-2 max-h-56 overflow-y-auto">
                {details.roles.map((role) => {
                  const isEditing = editingRoleId === role.id;
                  const canManageRoles = hasPermission(perms, VOX_PERMISSIONS.MANAGE_ROLES);
                  return (
                    <div
                      key={role.id}
                      className="rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-2 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-medium">
                          <Shield className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
                          {role.name}
                          {role.is_default && (
                            <span className="text-[10px] text-[var(--vox-text-muted)]">
                              (Default)
                            </span>
                          )}
                        </span>
                        <div className="flex items-center gap-1">
                          {canManageRoles && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingRoleId(null);
                                } else {
                                  setEditingRoleId(role.id);
                                  setEditingRolePerms(role.permissions);
                                }
                              }}
                            >
                              {isEditing ? "Close" : "Edit Permissions"}
                            </Button>
                          )}
                          {!role.is_default && canManageRoles && (
                            <Button
                              variant="icon"
                              aria-label={`Delete role ${role.name}`}
                              onClick={() => void deleteRole(details.community.id, role.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--vox-danger)]" />
                            </Button>
                          )}
                        </div>
                      </div>
                      {isEditing && canManageRoles && (
                        <div className="space-y-2 border-t border-[var(--vox-border-subtle)] pt-2">
                          <div className="grid grid-cols-2 gap-2">
                            {PERMISSION_FLAGS.map((flag) => {
                              const enabled = (editingRolePerms & flag.bit) === flag.bit;
                              return (
                                <label
                                  key={flag.bit}
                                  className="flex items-center justify-between rounded border border-[var(--vox-border-subtle)] px-2.5 py-1.5"
                                >
                                  <span>{flag.label}</span>
                                  <Switch
                                    checked={enabled}
                                    onCheckedChange={(on) =>
                                      setEditingRolePerms((prev) =>
                                        on ? prev | flag.bit : prev & ~flag.bit,
                                      )
                                    }
                                  />
                                </label>
                              );
                            })}
                          </div>
                          <div className="flex justify-end">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setError(null);
                                void updateRole(details.community.id, role.id, {
                                  permissions: editingRolePerms,
                                })
                                  .then(() => setEditingRoleId(null))
                                  .catch((err) =>
                                    setError(
                                      formatError(err, "Failed to update role permissions."),
                                    ),
                                  );
                              }}
                            >
                              Save Role Permissions
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "members" && (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {details.members.map((m) => (
                <div
                  key={m.user_id}
                  className="flex items-center justify-between gap-2 rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
                      {m.display_name}
                      {m.is_owner && (
                        <span className="text-[10px] text-[var(--vox-accent)]">Owner</span>
                      )}
                    </p>
                    <p className="text-[var(--vox-text-muted)]">
                      {formatUserHandle(m.username, m.tag)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {hasPermission(perms, VOX_PERMISSIONS.MANAGE_ROLES) &&
                      details.roles
                        .filter((r) => !r.is_default)
                        .map((r) => {
                          const assigned = m.role_ids.includes(r.id);
                          return (
                            <Button
                              key={r.id}
                              variant={assigned ? "primary" : "secondary"}
                              size="sm"
                              onClick={() =>
                                void toggleMemberRole(
                                  details.community.id,
                                  m.user_id,
                                  r.id,
                                  !assigned,
                                )
                              }
                            >
                              {r.name}
                            </Button>
                          );
                        })}
                    {!m.is_owner && hasPermission(perms, VOX_PERMISSIONS.MANAGE_MEMBERS) && (
                      <Button
                        variant="icon"
                        aria-label={`Kick ${m.display_name}`}
                        onClick={() => void kickMember(details.community.id, m.user_id)}
                      >
                        <UserMinus className="h-3.5 w-3.5 text-[var(--vox-danger)]" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "invites" && (
            <div className="space-y-3">
              {hasPermission(perms, VOX_PERMISSIONS.CREATE_INVITE) && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void createInvite(details.community.id)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Generate Invite Code</span>
                </Button>
              )}
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {invites.map((inv) => (
                  <div
                    key={inv.code}
                    className="flex items-center justify-between rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-[var(--vox-accent)]">
                        {inv.code}
                      </span>
                      <span className="ml-2 text-[var(--vox-text-muted)]">
                        Uses: {inv.uses}
                        {inv.max_uses ? `/${inv.max_uses}` : ""}
                      </span>
                    </div>
                    <Button
                      variant="icon"
                      aria-label={`Copy invite ${inv.code}`}
                      onClick={() => void navigator.clipboard?.writeText(inv.code)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${details.community.name}?`}
        description="This permanently deletes the community, channels, and roles."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          void deleteCommunity(details.community.id).then(() => {
            onOpenChange(false);
            selectHome("friends");
          });
        }}
      />
    </Modal>
  );
}
