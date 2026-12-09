import { type FormEvent, useState } from "react";
import { KeyRound, Server } from "lucide-react";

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

type AuthSubMode = "login" | "register" | "verify" | "forgot" | "reset";

export function AuthScreen() {
  const { serverUrl, serverInfo, pendingEmail, signInDirect, setServerConnected, reopenWizard } =
    useAuthStore();

  const [mode, setMode] = useState<AuthSubMode>(pendingEmail ? "verify" : "login");
  const [editingServer, setEditingServer] = useState(!serverUrl);
  const [urlInput, setUrlInput] = useState(serverUrl || "http://127.0.0.1:8080");
  const [activeUrl, setActiveUrl] = useState(serverUrl || "http://127.0.0.1:8080");
  const [activeInfo, setActiveInfo] = useState(serverInfo);

  const [email, setEmail] = useState(pendingEmail || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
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
      setActiveUrl(result.server_url);
      setActiveInfo(result.info);
      setServerConnected(result.server_url, result.info);
      setEditingServer(false);
      setNotice(`Connected to ${result.info.server_name}.`);
    } catch (err) {
      setError(formatError(err, "Failed to connect to Vox server."));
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
      const res = await authLogin(activeUrl, { email, password });
      await signInDirect(res.server_url, res.user, res.server_info ?? activeInfo);
    } catch (err) {
      setError(formatError(err, "Login failed."));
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
      const res = await authRegister(activeUrl, { email, username, password });
      setNotice(res.message);
      setMode("verify");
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
      const res = await authVerifyEmail(activeUrl, { email, code });
      await signInDirect(res.server_url, res.user, res.server_info ?? activeInfo);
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
      const res = await authResendVerification(activeUrl, email);
      setNotice(res.message);
    } catch (err) {
      setError(formatError(err, "Failed to resend code."));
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
      const res = await authForgotPassword(activeUrl, email);
      setNotice(res.message);
      setMode("reset");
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
      const res = await authResetPassword(activeUrl, {
        email,
        code,
        new_password: newPassword,
      });
      setNotice(res.message);
      setMode("login");
    } catch (err) {
      setError(formatError(err, "Password reset failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[var(--vox-bg-canvas)] text-[var(--vox-text-primary)] flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-md rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-surface)] p-6 shadow-[var(--vox-shadow-lg)] space-y-5">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--vox-border-subtle)] pb-4">
          <div className="flex items-center gap-2.5">
            <VoxLogo className="h-8 w-8" />
            <div>
              <h1 className="text-sm font-semibold">{activeInfo?.server_name ?? "Vox Sign In"}</h1>
              <p className="text-[11px] text-[var(--vox-text-muted)] truncate max-w-[230px]">
                {activeUrl}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setError(null);
              setEditingServer((v) => !v);
            }}
          >
            <Server className="h-3.5 w-3.5" />
            <span>{editingServer ? "Done" : "Server"}</span>
          </Button>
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

        {editingServer && (
          <form
            onSubmit={(e) => void handleProbeServer(e)}
            className="rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-3 space-y-2.5"
          >
            <Input
              label="Server Address"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://vox.example.com"
              required
            />
            <div className="flex justify-end">
              <Button type="submit" size="sm" variant="primary" loading={busy}>
                Connect
              </Button>
            </div>
          </form>
        )}

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            <KeyRound className="h-4 w-4 text-[var(--vox-accent)]" />
            <span>
              {mode === "login"
                ? "Welcome back"
                : mode === "register"
                  ? "Create Account"
                  : mode === "verify"
                    ? "Verify Email"
                    : mode === "forgot"
                      ? "Forgot Password"
                      : "Reset Password"}
            </span>
          </div>
          <div className="flex gap-1 text-xs">
            <Button
              variant={mode === "login" ? "primary" : "ghost"}
              size="sm"
              onClick={() => {
                setError(null);
                setMode("login");
              }}
            >
              Log In
            </Button>
            <Button
              variant={mode === "register" ? "primary" : "ghost"}
              size="sm"
              onClick={() => {
                setError(null);
                setMode("register");
              }}
            >
              Register
            </Button>
          </div>
        </div>

        {mode === "login" && (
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
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setMode("forgot");
                  }}
                >
                  Forgot?
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setMode("verify");
                  }}
                >
                  Verify code
                </Button>
              </div>
              <Button type="submit" variant="primary" loading={busy}>
                Log In
              </Button>
            </div>
          </form>
        )}

        {mode === "register" && (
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
            <div className="flex justify-end pt-2">
              <Button type="submit" variant="primary" loading={busy}>
                Send Verification Code
              </Button>
            </div>
          </form>
        )}

        {mode === "verify" && (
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
              <Button variant="ghost" size="sm" onClick={() => void handleResend()} disabled={busy}>
                Resend Code
              </Button>
              <Button type="submit" variant="primary" loading={busy}>
                Verify & Sign In
              </Button>
            </div>
          </form>
        )}

        {mode === "forgot" && (
          <form onSubmit={(e) => void handleForgotPassword(e)} className="space-y-3">
            <Input
              label="Account Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <div className="flex justify-between pt-2">
              <Button variant="ghost" onClick={() => setMode("login")}>
                Back
              </Button>
              <Button type="submit" variant="primary" loading={busy}>
                Send Reset Code
              </Button>
            </div>
          </form>
        )}

        {mode === "reset" && (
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

        <div className="border-t border-[var(--vox-border-subtle)] pt-3 flex justify-end">
          <button
            type="button"
            onClick={() => void reopenWizard()}
            className="text-[11px] text-[var(--vox-text-muted)] hover:text-[var(--vox-text-secondary)] underline cursor-pointer"
          >
            Re-run First-Time Setup Wizard
          </button>
        </div>
      </div>
    </div>
  );
}
