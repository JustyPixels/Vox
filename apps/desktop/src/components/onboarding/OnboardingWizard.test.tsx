import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as ipc from "../../lib/ipc";
import { useAuthStore } from "../../stores/authStore";
import { OnboardingWizard } from "./OnboardingWizard";

describe("OnboardingWizard (Phase 4)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      bootstrapped: true,
      wizardCompleted: false,
      wizardStep: 1,
      previewBypass: false,
      serverUrl: "",
      serverInfo: null,
      pendingEmail: "",
      user: null,
      sessions: [],
    });
  });

  it("walks through Welcome -> Server -> Register + 6-digit Verify -> Profile -> Permissions -> Audio -> Launch", async () => {
    vi.spyOn(ipc, "authProbeServer").mockResolvedValue({
      server_url: "http://127.0.0.1:8080",
      info: {
        server_name: "Test Vox Server",
        api_version: "v1",
        protocol_version: 1,
        min_client_version: "0.1.0",
        phase: "phase-4-auth-onboarding",
        registration_enabled: true,
        sfu_enabled: false,
        p2p_allowed: false,
      },
    });
    vi.spyOn(ipc, "authRegister").mockResolvedValue({
      message: "Verification code sent.",
      verification_required: true,
      code_expires_in_seconds: 600,
    });
    vi.spyOn(ipc, "authVerifyEmail").mockResolvedValue({
      server_url: "http://127.0.0.1:8080",
      session_id: "sess-1",
      user: {
        id: "user-1",
        email: "alice@example.com",
        username: "alice",
        display_name: "alice",
        email_verified: true,
        status: "online",
        is_server_admin: false,
      },
    });
    vi.spyOn(ipc, "profileUpdate").mockResolvedValue({
      id: "user-1",
      email: "alice@example.com",
      username: "alice",
      display_name: "Alice Mercer",
      email_verified: true,
      status: "online",
      is_server_admin: false,
    });

    render(<OnboardingWizard />);

    // Step 1: Welcome
    expect(screen.getByText("Welcome to Vox")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Step 2: Server Connection
    expect(screen.getByText("Connect to a Vox Server")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /connect & verify/i }));

    // Step 3: Register
    await waitFor(() => {
      expect(screen.getByText("Test Vox Server Account")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("Email Address"), {
      target: { value: "alice@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "alice" } });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct-horse-battery-staple" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send verification code/i }));

    // Step 3b: Verify 6-digit code
    await waitFor(() => {
      expect(screen.getByLabelText("6-Digit Verification Code")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("6-Digit Verification Code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: /verify email/i }));

    // Step 4: Profile Setup
    await waitFor(() => {
      expect(screen.getByText("Profile Setup")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("Display Name"), {
      target: { value: "Alice Mercer" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save & continue/i }));

    // Step 5: Permissions
    await waitFor(() => {
      expect(screen.getByText("Privacy & System Permissions")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Step 6: Audio Setup
    expect(screen.getByText("Audio Setup")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Step 7: Completion
    expect(screen.getByText("You are ready to use Vox")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Launch Vox" }));

    await waitFor(() => {
      expect(useAuthStore.getState().wizardCompleted).toBe(true);
    });
  });

  it("resumes directly at the persisted wizard step", () => {
    useAuthStore.setState({
      wizardStep: 5,
      serverUrl: "https://vox.example.com",
    });

    render(<OnboardingWizard />);
    expect(screen.getByText("Privacy & System Permissions")).toBeInTheDocument();
  });

  it("displays plain string Tauri invoke errors verbatim on registration failure", async () => {
    useAuthStore.setState({
      wizardStep: 3,
      serverUrl: "https://vox.example.com",
      serverInfo: {
        server_name: "Test Vox Server",
        api_version: "v1",
        protocol_version: 1,
        min_client_version: "0.1.0",
        phase: "phase-13",
        registration_enabled: true,
        sfu_enabled: true,
        p2p_allowed: true,
      },
    });

    vi.spyOn(ipc, "authRegister").mockRejectedValue(
      "Too many requests. Please try again in 120 seconds.",
    );

    render(<OnboardingWizard />);
    fireEvent.change(screen.getByLabelText("Email Address"), {
      target: { value: "friend@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "friend_01" } });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct-horse-battery-staple" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send verification code/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Too many requests. Please try again in 120 seconds.",
      );
    });
  });
});
