import { type FormEvent, useState } from "react";
import {
  Bell,
  Camera,
  CheckCircle2,
  KeyRound,
  Mic,
  MonitorUp,
  Server,
  ShieldCheck,
  UserCheck,
  Volume2,
} from "lucide-react";

import {
  authForgotPassword,
  authLogin,
  authProbeServer,
  authRegister,
  authResendVerification,
  authResetPassword,
  authVerifyEmail,
  formatError,
} from "../../lib/ipc";
import { useAuthStore } from "../../stores/authStore";
import { VoxLogo } from "../VoxLogo";
import { Button, Input } from "../ui";

type AccountSubMode = "register" | "verify" | "login" | "forgot" | "reset";

const STEP_LABELS = ["Welcome", "Server", "Account", "Profile", "Permissions", "Audio", "Ready"];

export function OnboardingWizard() {
  const {
    wizardStep,
    serverUrl,
    serverInfo,
    pendingEmail,
    user,
    setWizardStep,
    setServerConnected,
    setAuthenticatedUser,
    enterPreviewMode,
    completeWizard,
  } = useAuthStore();

  const [urlInput, setUrlInput] = useState(serverUrl || "http://127.0.0.1:8080");
  const [accountMode, setAccountMode] = useState<AccountSubMode>(
    pendingEmail ? "verify" : "register",
  );
  const [email, setEmail] = useState(pendingEmail || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [customStatus, setCustomStatus] = useState(user?.custom_status ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleProbeServer = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await authProbeServer(urlInput);
      setServerConnected(result.server_url, result.info);
    } catch (err) {
      setError(formatError(err, "Failed to connect to Vox server."));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authRegister(serverUrl, { email, username, password });
      setNotice(res.message);
      setWizardStep(3, { pendingEmail: email });
      setAccountMode("verify");
    } catch (err) {
      setError(formatError(err, "Registration failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authVerifyEmail(serverUrl, { email, code });
      setDisplayName(res.user.display_name);
      setAuthenticatedUser(res.server_url, res.user);
    } catch (err) {
      setError(formatError(err, "Verification failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authResendVerification(serverUrl, email);
      setNotice(res.message);
    } catch (err) {
      setError(formatError(err, "Failed to resend code."));
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authLogin(serverUrl, { email, password });
      setDisplayName(res.user.display_name);
      setAuthenticatedUser(res.server_url, res.user);
    } catch (err) {
      setError(formatError(err, "Login failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authForgotPassword(serverUrl, email);
      setNotice(res.message);
      setAccountMode("reset");
    } catch (err) {
      setError(formatError(err, "Request failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await authResetPassword(serverUrl, {
        email,
        code,
        new_password: newPassword,
      });
      setNotice(res.message);
      setAccountMode("login");
    } catch (err) {
      setError(formatError(err, "Password reset failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (displayName.trim()) {
        await useAuthStore.getState().updateMyProfile({
          display_name: displayName.trim(),
          custom_status: customStatus.trim(),
        });
      }
      setWizardStep(5);
    } catch (err) {
      setError(formatError(err, "Failed to save profile."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[var(--vox-bg-canvas)] text-[var(--vox-text-primary)] flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-surface)] p-6 shadow-[var(--vox-shadow-lg)] space-y-6">
        {/* Stepper */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--vox-border-subtle)] pb-4">
          <div className="flex items-center gap-2.5">
            <VoxLogo className="h-8 w-8" />
            <div>
              <h1 className="text-sm font-semibold">Vox Setup Wizard</h1>
              <p className="text-[11px] text-[var(--vox-text-muted)]">
                Step {wizardStep} of 7 — {STEP_LABELS[wizardStep - 1]}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1" aria-label="Wizard progress">
            {STEP_LABELS.map((label, idx) => {
              const num = idx + 1;
              return (
                <span
                  key={label}
                  title={label}
                  className={`h-2 w-5 rounded-full transition-colors ${
                    num <= wizardStep ? "bg-[var(--vox-accent)]" : "bg-[var(--vox-border-subtle)]"
                  }`}
                />
              );
            })}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[var(--vox-radius-md)] border border-[var(--vox-danger)]/40 bg-[var(--vox-danger)]/10 p-3 text-xs text-[var(--vox-danger)]"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-[var(--vox-radius-md)] border border-[var(--vox-accent)]/40 bg-[var(--vox-accent-subtle)] p-3 text-xs text-[var(--vox-accent)]"
          >
            {notice}
          </div>
        )}

        {/* Step 1: Welcome */}
        {wizardStep === 1 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">Welcome to Vox</h2>
            <p className="text-sm text-[var(--vox-text-secondary)] leading-relaxed">
              Vox is a self-hosted communication platform designed for privacy, low resource usage,
              and community-controlled infrastructure. Zero telemetry, zero mandatory cloud
              accounts.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button variant="ghost" size="sm" onClick={enterPreviewMode}>
                Explore UI Preview (Offline)
              </Button>
              <Button variant="primary" onClick={() => setWizardStep(2)}>
                Continue
              </Button>
            </div>
          </div>
        )}

        {/* Step 2: Server Connection */}
        {wizardStep === 2 && (
          <form onSubmit={(e) => void handleProbeServer(e)} className="space-y-4">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[var(--vox-accent)]" />
              <h2 className="text-base font-semibold">Connect to a Vox Server</h2>
            </div>
            <Input
              label="Server Address"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://vox.example.com"
              helperText="HTTPS is required for remote servers. Localhost HTTP is allowed for local development."
              required
            />
            <div className="flex items-center justify-between pt-2">
              <Button variant="ghost" onClick={() => setWizardStep(1)}>
                Back
              </Button>
              <Button type="submit" variant="primary" loading={busy}>
                Connect & Verify
              </Button>
            </div>
          </form>
        )}

        {/* Step 3: Account */}
        {wizardStep === 3 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--vox-accent)]" />
                <h2 className="text-base font-semibold">
                  {serverInfo?.server_name ?? "Vox Server"} Account
                </h2>
              </div>
              <div className="flex gap-1.5 text-xs">
                <Button
                  variant={accountMode === "register" ? "primary" : "ghost"}
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setAccountMode("register");
                  }}
                >
                  Create Account
                </Button>
                <Button
                  variant={accountMode === "login" ? "primary" : "ghost"}
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setAccountMode("login");
                  }}
                >
                  Log In
                </Button>
              </div>
            </div>

            {accountMode === "register" && (
              <form onSubmit={(e) => void handleRegister(e)} className="space-y-3">
                <Input
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <Input
                  label="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="alex_01"
                  required
                />
                <Input
                  label="Password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  helperText="At least 10 characters."
                  required
                />
                <div className="flex justify-between pt-2">
                  <Button variant="ghost" onClick={() => setWizardStep(2)}>
                    Change Server
                  </Button>
                  <Button type="submit" variant="primary" loading={busy}>
                    Send Verification Code
                  </Button>
                </div>
              </form>
            )}

            {accountMode === "verify" && (
              <form onSubmit={(e) => void handleVerifyEmail(e)} className="space-y-3">
                <Input
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <Input
                  label="6-Digit Verification Code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  maxLength={6}
                  required
                />
                <div className="flex items-center justify-between pt-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleResend()}
                    disabled={busy}
                  >
                    Resend Code
                  </Button>
                  <Button type="submit" variant="primary" loading={busy}>
                    Verify Email
                  </Button>
                </div>
              </form>
            )}

            {accountMode === "login" && (
              <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
                <Input
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <Input
                  label="Password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <div className="flex items-center justify-between pt-2">
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setError(null);
                        setAccountMode("forgot");
                      }}
                    >
                      Forgot Password?
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setError(null);
                        setAccountMode("verify");
                      }}
                    >
                      Verify existing code
                    </Button>
                  </div>
                  <Button type="submit" variant="primary" loading={busy}>
                    Log In
                  </Button>
                </div>
              </form>
            )}

            {accountMode === "forgot" && (
              <form onSubmit={(e) => void handleForgotPassword(e)} className="space-y-3">
                <Input
                  label="Account Email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <div className="flex justify-between pt-2">
                  <Button variant="ghost" onClick={() => setAccountMode("login")}>
                    Back to Login
                  </Button>
                  <Button type="submit" variant="primary" loading={busy}>
                    Send Reset Code
                  </Button>
                </div>
              </form>
            )}

            {accountMode === "reset" && (
              <form onSubmit={(e) => void handleResetPassword(e)} className="space-y-3">
                <Input
                  label="6-Digit Reset Code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={6}
                  required
                />
                <Input
                  label="New Password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
                <div className="flex justify-end pt-2">
                  <Button type="submit" variant="primary" loading={busy}>
                    Reset Password
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Step 4: Profile Setup */}
        {wizardStep === 4 && (
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[var(--vox-accent)]" />
              <h2 className="text-base font-semibold">Profile Setup</h2>
            </div>
            <Input
              label="Display Name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Alex Mercer"
              required
            />
            <Input
              label="Custom Status (Optional)"
              value={customStatus}
              onChange={(e) => setCustomStatus(e.target.value)}
              placeholder="Self-hosting on Vox"
            />
            <div className="flex justify-end pt-2">
              <Button type="submit" variant="primary" loading={busy}>
                Save & Continue
              </Button>
            </div>
          </form>
        )}

        {/* Step 5: Permissions */}
        {wizardStep === 5 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--vox-accent)]" />
              <h2 className="text-base font-semibold">Privacy & System Permissions</h2>
            </div>
            <p className="text-xs text-[var(--vox-text-secondary)]">
              Vox requests OS permissions only when you use each feature:
            </p>
            <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3 flex items-center gap-2.5">
                <Mic className="h-4 w-4 text-[var(--vox-accent)] shrink-0" />
                <span>Microphone — requested when joining voice</span>
              </div>
              <div className="rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3 flex items-center gap-2.5">
                <Camera className="h-4 w-4 text-[var(--vox-accent)] shrink-0" />
                <span>Camera — requested when toggling video</span>
              </div>
              <div className="rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3 flex items-center gap-2.5">
                <MonitorUp className="h-4 w-4 text-[var(--vox-accent)] shrink-0" />
                <span>Screen Capture — requested when sharing</span>
              </div>
              <div className="rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3 flex items-center gap-2.5">
                <Bell className="h-4 w-4 text-[var(--vox-accent)] shrink-0" />
                <span>Notifications — configurable in Settings</span>
              </div>
            </div>
            <div className="flex justify-between pt-2">
              <Button variant="ghost" onClick={() => setWizardStep(4)}>
                Back
              </Button>
              <Button variant="primary" onClick={() => setWizardStep(6)}>
                Continue
              </Button>
            </div>
          </div>
        )}

        {/* Step 6: Audio Setup */}
        {wizardStep === 6 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Volume2 className="h-4 w-4 text-[var(--vox-accent)]" />
              <h2 className="text-base font-semibold">Audio Setup</h2>
            </div>
            <p className="text-xs text-[var(--vox-text-secondary)]">
              Vox targets a Native Rust Media Engine (AEC3, noise suppression, Push-to-Talk)
              activating in Phase 8. Default system input/output devices will be used automatically.
            </p>
            <div className="flex justify-between pt-2">
              <Button variant="ghost" onClick={() => setWizardStep(5)}>
                Back
              </Button>
              <Button variant="primary" onClick={() => setWizardStep(7)}>
                Continue
              </Button>
            </div>
          </div>
        )}

        {/* Step 7: Completion */}
        {wizardStep === 7 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-[var(--vox-success)]">
              <CheckCircle2 className="h-5 w-5" />
              <h2 className="text-base font-semibold text-[var(--vox-text-primary)]">
                You are ready to use Vox
              </h2>
            </div>
            <div className="rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3.5 text-xs space-y-1">
              <p>
                <span className="text-[var(--vox-text-muted)]">Server:</span> {serverUrl}
              </p>
              <p>
                <span className="text-[var(--vox-text-muted)]">Account:</span>{" "}
                {user ? `${user.display_name} (@${user.username})` : "Configured"}
              </p>
            </div>
            <div className="flex justify-end pt-2">
              <Button variant="primary" onClick={() => void completeWizard()}>
                Launch Vox
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
