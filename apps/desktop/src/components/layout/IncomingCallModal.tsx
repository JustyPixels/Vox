import { useEffect } from "react";
import { PhoneCall, PhoneOff } from "lucide-react";

import { windowRequestAttention } from "../../lib/ipc";
import { playCallJoinSound, startIncomingRingtone, stopIncomingRingtone } from "../../lib/sounds";
import { useAuthStore } from "../../stores/authStore";
import { useNotificationStore } from "../../stores/notificationStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Avatar, Button } from "../ui";

export function IncomingCallModal() {
  const { user } = useAuthStore();
  const { incomingInvite, acceptIncomingCall, rejectIncomingCall } = useVoiceStore();
  const { preferences } = useNotificationStore();
  const { selectDm } = useUiStore();

  useEffect(() => {
    if (!incomingInvite) {
      stopIncomingRingtone();
      return;
    }

    const isDnd = user?.status === "dnd";
    if (preferences.notification_sounds && !isDnd) {
      startIncomingRingtone();
    }
    if (!isDnd) {
      void windowRequestAttention().catch(() => {});
    }

    return () => {
      stopIncomingRingtone();
    };
  }, [incomingInvite, preferences.notification_sounds, user?.status]);

  if (!incomingInvite) return null;

  const handleAccept = async () => {
    stopIncomingRingtone();
    playCallJoinSound();
    const channelId = incomingInvite.call.channel_id;
    await acceptIncomingCall();
    selectDm(channelId);
  };

  const handleDecline = async () => {
    stopIncomingRingtone();
    await rejectIncomingCall();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Incoming call from ${incomingInvite.from_display_name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-xs rounded-[var(--vox-radius-lg)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-surface)] p-6 shadow-2xl flex flex-col items-center text-center gap-4">
        <div className="relative">
          <span className="absolute -inset-2 rounded-full bg-emerald-500/20 animate-ping" />
          <Avatar name={incomingInvite.from_display_name} size="lg" isSpeaking />
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">
            Incoming Voice Call
          </p>
          <h2 className="text-lg font-semibold text-[var(--vox-text-primary)]">
            {incomingInvite.from_display_name}
          </h2>
          <p className="text-xs text-[var(--vox-text-muted)]">
            P2P Encrypted Audio · Click Accept to join
          </p>
        </div>

        <div className="flex items-center justify-center gap-4 w-full pt-2">
          <Button
            variant="danger"
            onClick={() => void handleDecline()}
            className="flex-1 rounded-full"
          >
            <PhoneOff className="h-4 w-4" />
            <span>Decline</span>
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleAccept()}
            className="flex-1 rounded-full bg-emerald-600 hover:bg-emerald-500 border-emerald-500"
          >
            <PhoneCall className="h-4 w-4" />
            <span>Accept</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
