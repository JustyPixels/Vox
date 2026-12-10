import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  Camera,
  CheckCircle2,
  Moon,
  Palette,
  RefreshCw,
  Shield,
  Sun,
  Terminal,
  User,
  Volume2,
} from "lucide-react";

import { cn } from "../../lib/cn";
import {
  type AppRuntimeInfo,
  fetchAppRuntimeInfo,
  formatError,
  isTauriRuntime,
  pingRustCore,
} from "../../lib/ipc";
import { formatUserHandle, useProfileMediaUrl } from "../../lib/profileMedia";
import { playUiClickSound } from "../../lib/sounds";
import { useThemeStore } from "../../stores/themeStore";
import { useAuthStore } from "../../stores/authStore";
import { useNotificationStore } from "../../stores/notificationStore";
import { type RoutingPreference, type SettingsTab, useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Avatar, Button, Input, Modal, type PresenceStatus, Switch } from "../ui";

type IpcState =
  | { status: "loading" }
  | { status: "ready"; info: AppRuntimeInfo; ping: string }
  | { status: "error"; message: string };

const SETTINGS_NAV: { id: SettingsTab; label: string; icon: typeof Palette }[] = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "account", label: "Account & Profile", icon: User },
  { id: "voice", label: "Voice & Video", icon: Volume2 },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "diagnostics", label: "Diagnostics", icon: Terminal },
];

export function SettingsModal() {
  const {
    theme,
    density,
    reducedMotion,
    uiSoundsEnabled,
    setTheme,
    setDensity,
    setReducedMotion,
    setUiSoundsEnabled,
  } = useThemeStore();
  const {
    settingsOpen,
    settingsTab,
    closeSettings,
    setSettingsTab,
    currentUser,
    routingPreference,
    noiseSuppression,
    echoCancellation,
    autoGainControl,
    desktopNotifications,
    notificationSounds,
    showMessagePreviews,
    setRoutingPreference,
    setVoiceToggle,
    setNotificationToggle,
  } = useUiStore();
  const {
    user: authUser,
    serverUrl,
    sessions,
    refreshSessions,
    revokeSession,
    revokeOtherSessions,
    logout,
    reopenWizard,
    updateMyProfile,
    uploadProfileMedia,
    deleteProfileMedia,
  } = useAuthStore();

  const [ipcState, setIpcState] = useState<IpcState>({ status: "loading" });
  const [profileName, setProfileName] = useState(authUser?.display_name ?? "");
  const [profileUsername, setProfileUsername] = useState(authUser?.username ?? "");
  const [profileTag, setProfileTag] = useState(authUser?.tag ?? "");
  const [profileBio, setProfileBio] = useState(authUser?.bio ?? "");
  const [uploadingMediaKind, setUploadingMediaKind] = useState<"avatar" | "banner" | null>(null);
  const [profileStatusMsg, setProfileStatusMsg] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const myBannerUrl = useProfileMediaUrl(authUser?.id, "banner", authUser?.banner_key);
  const {
    preferences: notifPrefs,
    loadPreferences: loadNotifPrefs,
    updatePreferences: updateNotifPrefs,
    toggleMuteCommunity,
    toggleMuteChannel,
    sendTestNotification,
  } = useNotificationStore();
  const {
    devices,
    cameraDevices,
    settings: voiceSettings,
    loopbackActive,
    audioLevel,
    loadDevicesAndSettings,
    refreshCameraDevices,
    updateSettings: updateVoiceSettings,
    setPttShortcut,
    startAudioTest,
    stopAudioTest,
  } = useVoiceStore();
  const [pttDraft, setPttDraft] = useState(
    voiceSettings.ptt_shortcut ?? "CommandOrControl+Shift+M",
  );
  const [cameraPreviewActive, setCameraPreviewActive] = useState(false);
  const [cameraPreviewError, setCameraPreviewError] = useState<string | null>(null);
  const cameraPreviewRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (settingsOpen && settingsTab === "voice") {
      void refreshCameraDevices();
    } else {
      setCameraPreviewActive(false);
    }
  }, [settingsOpen, settingsTab, refreshCameraDevices]);

  useEffect(() => {
    if (!cameraPreviewActive || !settingsOpen || settingsTab !== "voice") {
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    const previewEl = cameraPreviewRef.current;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraPreviewError("Camera preview is unavailable in this environment.");
      return;
    }

    setCameraPreviewError(null);
    navigator.mediaDevices
      .getUserMedia({
        video: voiceSettings.camera_device
          ? { deviceId: { exact: voiceSettings.camera_device } }
          : true,
        audio: false,
      })
      .then((media) => {
        if (cancelled) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = media;
        const activeEl = cameraPreviewRef.current ?? previewEl;
        if (activeEl) {
          activeEl.srcObject = media;
        }
        void refreshCameraDevices();
      })
      .catch((err) => {
        if (!cancelled) {
          setCameraPreviewError(formatError(err, "Failed to open camera"));
          setCameraPreviewActive(false);
        }
      });

    return () => {
      cancelled = true;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (previewEl) {
        previewEl.srcObject = null;
      }
    };
  }, [
    cameraPreviewActive,
    settingsOpen,
    settingsTab,
    voiceSettings.camera_device,
    refreshCameraDevices,
  ]);

  useEffect(() => {
    if (authUser) {
      setProfileName(authUser.display_name);
      setProfileUsername(authUser.username);
      setProfileTag(authUser.tag ?? "");
      setProfileBio(authUser.bio ?? "");
    }
  }, [authUser]);

  const handleProfileMediaFile = async (kind: "avatar" | "banner", file: File | undefined) => {
    if (!file) return;
    setProfileStatusMsg(null);
    setUploadingMediaKind(kind);
    try {
      const buf = await file.arrayBuffer();
      await uploadProfileMedia(kind, file.name, new Uint8Array(buf));
      setProfileStatusMsg(`${kind === "avatar" ? "Avatar" : "Banner"} updated.`);
    } catch (err) {
      setProfileStatusMsg(formatError(err, `Failed to upload ${kind}.`));
    } finally {
      setUploadingMediaKind(null);
    }
  };

  useEffect(() => {
    if (settingsOpen && settingsTab === "account" && authUser) {
      void refreshSessions().catch(() => {});
    }
  }, [settingsOpen, settingsTab, authUser, refreshSessions]);

  const verifyCoreIpc = useCallback(async () => {
    setIpcState({ status: "loading" });
    try {
      const [info, ping] = await Promise.all([fetchAppRuntimeInfo(), pingRustCore()]);
      setIpcState({ status: "ready", info, ping });
    } catch (err) {
      const message = formatError(err, "Unknown IPC verification failure");
      setIpcState({ status: "error", message });
    }
  }, []);

  useEffect(() => {
    if (settingsOpen && settingsTab === "voice" && isTauriRuntime()) {
      void loadDevicesAndSettings();
    }
    if (settingsOpen && settingsTab === "notifications" && authUser && isTauriRuntime()) {
      void loadNotifPrefs();
    }
    if (settingsOpen && settingsTab === "diagnostics") {
      void verifyCoreIpc();
    }
  }, [settingsOpen, settingsTab, authUser, loadDevicesAndSettings, loadNotifPrefs, verifyCoreIpc]);

  return (
    <Modal
      open={settingsOpen}
      onOpenChange={(open) => {
        if (!open) closeSettings();
      }}
      title="Vox Settings"
      description="Design system controls, preview preferences, and Rust Core diagnostics"
      className="max-w-3xl"
    >
      <div className="flex flex-col sm:flex-row gap-5 min-h-[380px]">
        {/* Category Rail */}
        <nav
          aria-label="Settings Categories"
          className="flex sm:flex-col gap-1 sm:w-48 shrink-0 overflow-x-auto"
        >
          {SETTINGS_NAV.map((item) => {
            const Icon = item.icon;
            const active = settingsTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  playUiClickSound();
                  setSettingsTab(item.id);
                }}
                className={cn(
                  "flex items-center gap-2.5 rounded-[var(--vox-radius-sm)] px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                  active
                    ? "bg-[var(--vox-bg-active)] text-[var(--vox-accent)]"
                    : "text-[var(--vox-text-secondary)] hover:bg-[var(--vox-bg-hover)] hover:text-[var(--vox-text-primary)]",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Settings Panel */}
        <div className="flex-1 border-t sm:border-t-0 sm:border-l border-[var(--vox-border-subtle)] pt-4 sm:pt-0 sm:pl-5 space-y-5">
          {settingsTab === "appearance" && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold">Theme</h3>
                <p className="text-xs text-[var(--vox-text-secondary)]">
                  Switch between Vox Obsidian (dark) and Alabaster (light).
                </p>
                <div className="mt-2.5 flex gap-2">
                  <Button
                    variant={theme === "dark" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setTheme("dark")}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span>Obsidian Dark</span>
                  </Button>
                  <Button
                    variant={theme === "light" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setTheme("light")}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    <span>Alabaster Light</span>
                  </Button>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold">Message Density</h3>
                <div className="mt-2 flex gap-2">
                  <Button
                    variant={density === "comfortable" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setDensity("comfortable")}
                  >
                    Comfortable
                  </Button>
                  <Button
                    variant={density === "compact" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setDensity("compact")}
                  >
                    Compact
                  </Button>
                </div>
              </div>

              <div className="space-y-3 border-t border-[var(--vox-border-subtle)] pt-4">
                <h3 className="text-sm font-semibold">Accessibility &amp; Sound Effects</h3>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium">Reduce Motion (Disable Animations)</p>
                    <p className="text-[11px] text-[var(--vox-text-secondary)]">
                      Disables window, tab, message, and typing animations to prevent motion
                      sickness.
                    </p>
                  </div>
                  <Switch
                    aria-label="Reduce Motion"
                    checked={reducedMotion}
                    onCheckedChange={(v) => setReducedMotion(v)}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium">UI &amp; Voice Sound Effects</p>
                    <p className="text-[11px] text-[var(--vox-text-secondary)]">
                      Play synthesized chimes for mute, deafen, camera, screen share, and messages.
                    </p>
                  </div>
                  <Switch
                    aria-label="UI and Voice Sound Effects"
                    checked={uiSoundsEnabled}
                    onCheckedChange={(v) => setUiSoundsEnabled(v)}
                  />
                </div>
              </div>
            </div>
          )}

          {settingsTab === "account" && (
            <div className="space-y-4">
              {authUser ? (
                <>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold">Profile &amp; Identity</h3>
                        <p className="text-xs text-[var(--vox-text-secondary)]">
                          Connected to <span className="font-mono">{serverUrl}</span> as{" "}
                          <strong>{formatUserHandle(authUser.username, authUser.tag)}</strong> (
                          {authUser.email})
                        </p>
                      </div>
                    </div>

                    {/* Live Profile Card Preview */}
                    <div className="overflow-hidden rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)]">
                      <div className="relative h-24 w-full bg-gradient-to-r from-teal-600/40 via-cyan-600/30 to-indigo-600/40">
                        {myBannerUrl && (
                          <img
                            src={myBannerUrl}
                            alt="Profile banner"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                      <div className="px-3.5 pb-3.5">
                        <div className="-mt-7 mb-2 flex items-end justify-between gap-2">
                          <div className="rounded-full border-4 border-[var(--vox-bg-elevated)] bg-[var(--vox-bg-elevated)]">
                            <Avatar
                              name={profileName || authUser.display_name}
                              userId={authUser.id}
                              avatarKey={authUser.avatar_key}
                              size="lg"
                              status={(authUser.status as PresenceStatus) || "online"}
                            />
                          </div>
                          <div className="flex flex-wrap gap-1.5 pt-2">
                            <input
                              ref={avatarInputRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                void handleProfileMediaFile("avatar", e.target.files?.[0]);
                                e.target.value = "";
                              }}
                            />
                            <input
                              ref={bannerInputRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                void handleProfileMediaFile("banner", e.target.files?.[0]);
                                e.target.value = "";
                              }}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={uploadingMediaKind !== null}
                              onClick={() => avatarInputRef.current?.click()}
                            >
                              {uploadingMediaKind === "avatar" ? "Uploading..." : "Avatar / GIF"}
                            </Button>
                            {authUser.avatar_key && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  void deleteProfileMedia("avatar")
                                    .then(() => setProfileStatusMsg("Avatar removed."))
                                    .catch((e) =>
                                      setProfileStatusMsg(
                                        formatError(e, "Failed to remove avatar"),
                                      ),
                                    )
                                }
                              >
                                Remove Avatar
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={uploadingMediaKind !== null}
                              onClick={() => bannerInputRef.current?.click()}
                            >
                              {uploadingMediaKind === "banner" ? "Uploading..." : "Banner / GIF"}
                            </Button>
                            {authUser.banner_key && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  void deleteProfileMedia("banner")
                                    .then(() => setProfileStatusMsg("Banner removed."))
                                    .catch((e) =>
                                      setProfileStatusMsg(
                                        formatError(e, "Failed to remove banner"),
                                      ),
                                    )
                                }
                              >
                                Remove Banner
                              </Button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm font-bold">{profileName || authUser.display_name}</p>
                        <p className="text-xs font-mono text-[var(--vox-text-muted)]">
                          {formatUserHandle(
                            profileUsername || authUser.username,
                            profileTag || authUser.tag,
                          )}
                        </p>
                        {profileBio.trim() && (
                          <p className="mt-1.5 text-xs text-[var(--vox-text-secondary)] whitespace-pre-wrap">
                            {profileBio}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <Input
                        label="Display Name"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                      />
                      <Input
                        label="Username (max 20)"
                        maxLength={20}
                        value={profileUsername}
                        onChange={(e) => setProfileUsername(e.target.value)}
                      />
                      <Input
                        label="#TAG (max 6)"
                        maxLength={6}
                        value={profileTag}
                        onChange={(e) =>
                          setProfileTag(e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase())
                        }
                      />
                    </div>

                    <label className="block text-xs space-y-1">
                      <span className="font-medium text-[var(--vox-text-secondary)]">
                        About Me / Bio (separate from status, max 500 chars)
                      </span>
                      <textarea
                        rows={3}
                        maxLength={500}
                        value={profileBio}
                        onChange={(e) => setProfileBio(e.target.value)}
                        placeholder="Tell people a bit about yourself..."
                        className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-3 py-2 text-xs text-[var(--vox-text-primary)] placeholder:text-[var(--vox-text-muted)] outline-none focus:border-[var(--vox-accent)]"
                      />
                    </label>

                    <div className="flex items-center justify-between gap-2">
                      {profileStatusMsg ? (
                        <p className="text-xs text-[var(--vox-accent)]">{profileStatusMsg}</p>
                      ) : (
                        <span />
                      )}
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setProfileStatusMsg(null);
                          void updateMyProfile({
                            display_name: profileName,
                            username: profileUsername,
                            tag: profileTag || undefined,
                            bio: profileBio,
                          })
                            .then(() => setProfileStatusMsg("Profile saved."))
                            .catch((e) => setProfileStatusMsg(formatError(e, "Update failed")));
                        }}
                      >
                        Save Profile
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-[var(--vox-border-subtle)] pt-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--vox-text-muted)]">
                        Active Sessions ({sessions.length})
                      </h4>
                      <div className="flex gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void revokeOtherSessions()}
                        >
                          Revoke Others
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            closeSettings();
                            void logout();
                          }}
                        >
                          Log Out
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {sessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-medium">{s.device_name}</span>
                            {s.is_current && (
                              <span className="ml-2 text-[10px] text-[var(--vox-accent)]">
                                Current
                              </span>
                            )}
                          </div>
                          {!s.is_current && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void revokeSession(s.id)}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="text-sm font-semibold">Profile Preview (Offline)</h3>
                  <div className="rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3.5 text-xs space-y-1.5">
                    <p>
                      <span className="text-[var(--vox-text-muted)]">Display Name:</span>{" "}
                      <strong>{currentUser.displayName}</strong>
                    </p>
                    <p>
                      <span className="text-[var(--vox-text-muted)]">Username:</span> @
                      {currentUser.username}
                    </p>
                    <p>
                      <span className="text-[var(--vox-text-muted)]">Status:</span>{" "}
                      {currentUser.status}
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      closeSettings();
                      void reopenWizard();
                    }}
                  >
                    Connect to a Vox Server / Run Setup Wizard
                  </Button>
                </>
              )}
            </div>
          )}

          {settingsTab === "voice" && (
            <div className="space-y-4">
              {isTauriRuntime() && (
                <div className="space-y-3 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3.5">
                  <h3 className="text-sm font-semibold">Audio Devices & Mic Test (Native Rust)</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs space-y-1">
                      <span className="text-[var(--vox-text-secondary)]">Input Device</span>
                      <select
                        value={voiceSettings.input_device ?? ""}
                        onChange={(e) =>
                          void updateVoiceSettings({
                            ...voiceSettings,
                            input_device: e.target.value || null,
                          })
                        }
                        className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2 py-1.5 text-xs"
                      >
                        <option value="">System Default</option>
                        {devices.inputs.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs space-y-1">
                      <span className="text-[var(--vox-text-secondary)]">Output Device</span>
                      <select
                        value={voiceSettings.output_device ?? ""}
                        onChange={(e) =>
                          void updateVoiceSettings({
                            ...voiceSettings,
                            output_device: e.target.value || null,
                          })
                        }
                        className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2 py-1.5 text-xs"
                      >
                        <option value="">System Default</option>
                        {devices.outputs.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={voiceSettings.input_mode === "vad" ? "primary" : "secondary"}
                      onClick={() =>
                        void updateVoiceSettings({ ...voiceSettings, input_mode: "vad" })
                      }
                    >
                      Voice Activity (VAD)
                    </Button>
                    <Button
                      size="sm"
                      variant={voiceSettings.input_mode === "ptt" ? "primary" : "secondary"}
                      onClick={() =>
                        void updateVoiceSettings({ ...voiceSettings, input_mode: "ptt" })
                      }
                    >
                      Push-to-Talk (PTT)
                    </Button>
                    <Button
                      size="sm"
                      variant={loopbackActive ? "danger" : "secondary"}
                      onClick={() => {
                        if (loopbackActive) {
                          void stopAudioTest();
                        } else {
                          void startAudioTest();
                        }
                      }}
                    >
                      {loopbackActive ? "Stop Mic Test" : "Start Mic Loopback Test"}
                    </Button>
                  </div>

                  {voiceSettings.input_mode === "vad" ? (
                    <label className="block text-xs space-y-1">
                      <span className="text-[var(--vox-text-secondary)]">
                        VAD Threshold: {voiceSettings.vad_threshold_db.toFixed(0)} dB
                      </span>
                      <input
                        type="range"
                        min={-70}
                        max={-10}
                        step={1}
                        value={voiceSettings.vad_threshold_db}
                        onChange={(e) =>
                          void updateVoiceSettings({
                            ...voiceSettings,
                            vad_threshold_db: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </label>
                  ) : (
                    <div className="flex items-end gap-2">
                      <Input
                        label="Global Push-to-Talk Shortcut"
                        value={pttDraft}
                        onChange={(e) => setPttDraft(e.target.value)}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void setPttShortcut(pttDraft)}
                      >
                        Bind
                      </Button>
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--vox-text-muted)]">
                      <span>Input Level</span>
                      <span>
                        {audioLevel.level_db.toFixed(1)} dB{" "}
                        {audioLevel.speaking ? "(Transmitting)" : ""}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--vox-bg-canvas)]">
                      <div
                        className="h-full bg-[var(--vox-accent)] transition-all"
                        style={{
                          width: `${Math.max(0, Math.min(100, ((audioLevel.level_db + 90) / 90) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div>
                      <span className="text-xs font-medium">AI Noise Suppression (RNNoise)</span>
                      <p className="text-[11px] text-[var(--vox-text-secondary)]">
                        Filters keyboard clicks, fans, and background noise in real time.
                      </p>
                    </div>
                    <Switch
                      aria-label="AI Noise Suppression (RNNoise)"
                      checked={voiceSettings.rnnoise_enabled ?? true}
                      onCheckedChange={(v) =>
                        void updateVoiceSettings({ ...voiceSettings, rnnoise_enabled: v })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs font-medium">
                      Hide IP in P2P Calls (TURN Relay Only)
                    </span>
                    <Switch
                      aria-label="Hide IP in P2P Calls"
                      checked={voiceSettings.hide_ip_relay_only}
                      onCheckedChange={(v) =>
                        void updateVoiceSettings({ ...voiceSettings, hide_ip_relay_only: v })
                      }
                    />
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-sm font-semibold">Media Routing Preference</h3>
                <p className="text-xs text-[var(--vox-text-secondary)]">
                  Controls call-level routing: Automatic (P2P ≤3, auto-upgrade to LiveKit SFU at 4+
                  or on 3-party screen share), Prefer P2P, or Prefer SFU (hides IP).
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(
                    [
                      { id: "automatic", label: "Automatic" },
                      { id: "prefer_p2p", label: "Prefer P2P (≤3)" },
                      { id: "prefer_sfu", label: "Prefer SFU (Hide IP)" },
                    ] satisfies { id: RoutingPreference; label: string }[]
                  ).map((opt) => {
                    const activePref = isTauriRuntime()
                      ? voiceSettings.routing_preference
                      : routingPreference;
                    return (
                      <Button
                        key={opt.id}
                        variant={activePref === opt.id ? "primary" : "secondary"}
                        size="sm"
                        onClick={() => {
                          setRoutingPreference(opt.id);
                          if (isTauriRuntime()) {
                            void updateVoiceSettings({
                              ...voiceSettings,
                              routing_preference: opt.id,
                            });
                          }
                        }}
                      >
                        {opt.label}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold flex items-center gap-1.5">
                      <Camera className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
                      Camera & Screen Sharing
                    </h4>
                    <p className="text-[11px] text-[var(--vox-text-secondary)]">
                      Configure video resolution, simulcast, and system audio capture.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={cameraPreviewActive ? "danger" : "secondary"}
                    onClick={() => setCameraPreviewActive((v) => !v)}
                  >
                    {cameraPreviewActive ? "Stop Preview" : "Test Camera"}
                  </Button>
                </div>

                {cameraPreviewError && <p className="text-xs text-red-400">{cameraPreviewError}</p>}

                {cameraPreviewActive && (
                  <div className="overflow-hidden rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-black aspect-video max-h-48">
                    <video
                      ref={cameraPreviewRef}
                      autoPlay
                      playsInline
                      muted
                      className="h-full w-full object-contain"
                    />
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-xs space-y-1">
                    <span className="text-[var(--vox-text-secondary)]">Camera Device</span>
                    <select
                      value={voiceSettings.camera_device ?? ""}
                      onChange={(e) =>
                        void updateVoiceSettings({
                          ...voiceSettings,
                          camera_device: e.target.value || null,
                        })
                      }
                      className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2 py-1.5 text-xs"
                    >
                      <option value="">System Default</option>
                      {cameraDevices.map((d, idx) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Camera ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs space-y-1">
                    <span className="text-[var(--vox-text-secondary)]">Camera Resolution</span>
                    <select
                      value={voiceSettings.camera_resolution}
                      onChange={(e) =>
                        void updateVoiceSettings({
                          ...voiceSettings,
                          camera_resolution: e.target.value,
                        })
                      }
                      className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2 py-1.5 text-xs"
                    >
                      <option value="480p30">480p · 30 fps</option>
                      <option value="720p30">720p · 30 fps</option>
                      <option value="1080p30">1080p · 30 fps</option>
                    </select>
                  </label>

                  <label className="text-xs space-y-1">
                    <span className="text-[var(--vox-text-secondary)]">Screen Resolution</span>
                    <select
                      value={voiceSettings.screen_resolution}
                      onChange={(e) =>
                        void updateVoiceSettings({
                          ...voiceSettings,
                          screen_resolution: e.target.value,
                        })
                      }
                      className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2 py-1.5 text-xs"
                    >
                      <option value="720p30">720p · 30 fps</option>
                      <option value="1080p30">1080p · 30 fps</option>
                      <option value="1080p60">1080p · 60 fps</option>
                    </select>
                  </label>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-medium">Share System Audio with Screen</span>
                  <Switch
                    aria-label="Share System Audio with Screen"
                    checked={voiceSettings.screen_share_audio}
                    onCheckedChange={(v) =>
                      void updateVoiceSettings({ ...voiceSettings, screen_share_audio: v })
                    }
                  />
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Adaptive Simulcast Video</span>
                  <Switch
                    aria-label="Adaptive Simulcast Video"
                    checked={voiceSettings.simulcast_enabled}
                    onCheckedChange={(v) =>
                      void updateVoiceSettings({ ...voiceSettings, simulcast_enabled: v })
                    }
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-[var(--vox-border-subtle)]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Echo Cancellation (AEC3)</span>
                  <Switch
                    aria-label="Echo Cancellation"
                    checked={echoCancellation}
                    onCheckedChange={(v) => setVoiceToggle("echoCancellation", v)}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Noise Suppression</span>
                  <Switch
                    aria-label="Noise Suppression"
                    checked={noiseSuppression}
                    onCheckedChange={(v) => setVoiceToggle("noiseSuppression", v)}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Automatic Gain Control</span>
                  <Switch
                    aria-label="Automatic Gain Control"
                    checked={autoGainControl}
                    onCheckedChange={(v) => setVoiceToggle("autoGainControl", v)}
                  />
                </div>
              </div>
            </div>
          )}

          {settingsTab === "notifications" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">
                    Notification Preferences {authUser ? "" : "(Preview)"}
                  </h3>
                  <p className="text-xs text-[var(--vox-text-secondary)]">
                    Configure native OS desktop notifications, sounds, and mute rules. Do Not
                    Disturb automatically suppresses popups and sounds.
                  </p>
                </div>
                {authUser && (
                  <Button size="sm" variant="secondary" onClick={() => void sendTestNotification()}>
                    Test Notification
                  </Button>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Desktop Notifications</span>
                  <Switch
                    aria-label="Desktop Notifications"
                    checked={authUser ? notifPrefs.desktop_notifications : desktopNotifications}
                    onCheckedChange={(v) => {
                      setNotificationToggle("desktopNotifications", v);
                      if (authUser) {
                        void updateNotifPrefs({ ...notifPrefs, desktop_notifications: v });
                      }
                    }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Notification Sounds</span>
                  <Switch
                    aria-label="Notification Sounds"
                    checked={authUser ? notifPrefs.notification_sounds : notificationSounds}
                    onCheckedChange={(v) => {
                      setNotificationToggle("notificationSounds", v);
                      if (authUser) {
                        void updateNotifPrefs({ ...notifPrefs, notification_sounds: v });
                      }
                    }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Show Private Message Previews</span>
                  <Switch
                    aria-label="Show Private Message Previews"
                    checked={authUser ? notifPrefs.show_message_previews : showMessagePreviews}
                    onCheckedChange={(v) => {
                      setNotificationToggle("showMessagePreviews", v);
                      if (authUser) {
                        void updateNotifPrefs({ ...notifPrefs, show_message_previews: v });
                      }
                    }}
                  />
                </div>
                {authUser && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">Mentions Only in Community Channels</span>
                    <Switch
                      aria-label="Mentions Only in Community Channels"
                      checked={notifPrefs.mentions_only}
                      onCheckedChange={(v) =>
                        void updateNotifPrefs({ ...notifPrefs, mentions_only: v })
                      }
                    />
                  </div>
                )}
              </div>

              {authUser &&
                (notifPrefs.muted_community_ids.length > 0 ||
                  notifPrefs.muted_channel_ids.length > 0) && (
                  <div className="space-y-2 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3">
                    <h4 className="text-xs font-semibold">Muted Communities & Channels</h4>
                    <div className="flex flex-wrap gap-2">
                      {notifPrefs.muted_community_ids.map((cid) => (
                        <Button
                          key={cid}
                          size="sm"
                          variant="secondary"
                          onClick={() => void toggleMuteCommunity(cid)}
                        >
                          Unmute Community ({cid.slice(0, 8)})
                        </Button>
                      ))}
                      {notifPrefs.muted_channel_ids.map((chid) => (
                        <Button
                          key={chid}
                          size="sm"
                          variant="secondary"
                          onClick={() => void toggleMuteChannel(chid)}
                        >
                          Unmute Channel ({chid.slice(0, 8)})
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
            </div>
          )}

          {settingsTab === "diagnostics" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-[var(--vox-accent)]" />
                  <h3 className="text-sm font-semibold">Rust Core IPC Diagnostics</h3>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void verifyCoreIpc()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Re-verify IPC</span>
                </Button>
              </div>

              {ipcState.status === "loading" && (
                <p className="text-xs text-[var(--vox-text-secondary)]">
                  Querying Tauri Rust core runtime...
                </p>
              )}

              {ipcState.status === "error" && (
                <div
                  role="alert"
                  className="rounded-[var(--vox-radius-md)] border border-[var(--vox-danger)]/40 bg-[var(--vox-danger)]/10 p-3 text-xs text-[var(--vox-danger)]"
                >
                  {ipcState.message}
                </div>
              )}

              {ipcState.status === "ready" && (
                <dl className="grid grid-cols-2 gap-3 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3.5 text-xs">
                  <div>
                    <dt className="text-[var(--vox-text-muted)]">Core Ping</dt>
                    <dd className="font-mono text-[var(--vox-success)] flex items-center gap-1 mt-0.5">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{ipcState.ping}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--vox-text-muted)]">Version / Protocol</dt>
                    <dd className="font-mono mt-0.5">
                      v{ipcState.info.app_version} (v{ipcState.info.protocol_version})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--vox-text-muted)]">Platform Target</dt>
                    <dd className="font-mono mt-0.5">
                      {ipcState.info.os} / {ipcState.info.arch}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--vox-text-muted)]">Media Engine</dt>
                    <dd className="mt-0.5">{ipcState.info.media_engine_target}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[var(--vox-text-muted)]">Log Directory</dt>
                    <dd className="font-mono text-[11px] break-all text-[var(--vox-text-secondary)] mt-0.5">
                      {ipcState.info.log_directory}
                    </dd>
                  </div>
                </dl>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
