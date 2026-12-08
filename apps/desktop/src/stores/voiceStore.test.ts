import { beforeEach, describe, expect, it, vi } from "vitest";

import * as ipc from "../lib/ipc";
import * as sfuClientMod from "../lib/sfuClient";
import { useAuthStore } from "./authStore";
import { useVoiceStore } from "./voiceStore";

describe("voiceStore", () => {
  beforeEach(() => {
    useVoiceStore.getState().reset();
  });

  it("handles CALL_INCOMING, CALL_ACCEPTED, CALL_MEDIA_STATE, and CALL_ENDED", () => {
    const store = useVoiceStore.getState();
    const call = {
      call_id: "call-1",
      channel_id: "dm-1",
      initiator_id: "user-1",
      topology: "p2p",
      participants: [
        {
          user_id: "user-1",
          username: "alice",
          display_name: "Alice",
          muted: false,
          deafened: false,
          speaking: false,
        },
      ],
      max_p2p_participants: 3,
      created_at: "2026-12-04T00:00:00Z",
    };

    store.applyGatewayEvent(
      {
        t: "CALL_INCOMING",
        d: { call, from_user_id: "user-1", from_display_name: "Alice" },
      },
      "user-2",
    );
    expect(useVoiceStore.getState().incomingInvite?.call.call_id).toBe("call-1");

    store.applyGatewayEvent(
      {
        t: "CALL_ACCEPTED",
        d: {
          call: {
            ...call,
            participants: [
              ...call.participants,
              {
                user_id: "user-2",
                username: "bob",
                display_name: "Bob",
                muted: false,
                deafened: false,
                speaking: false,
              },
            ],
          },
          user_id: "user-2",
        },
      },
      "user-2",
    );
    expect(useVoiceStore.getState().incomingInvite).toBeNull();
    expect(useVoiceStore.getState().activeCall?.participants).toHaveLength(2);

    store.applyGatewayEvent(
      {
        t: "CALL_MEDIA_STATE",
        d: {
          call_id: "call-1",
          user_id: "user-1",
          muted: true,
          deafened: false,
          speaking: false,
          camera_on: true,
          screen_sharing: true,
        },
      },
      "user-2",
    );
    expect(useVoiceStore.getState().activeCall?.participants[0].muted).toBe(true);
    expect(useVoiceStore.getState().activeCall?.participants[0].camera_on).toBe(true);
    expect(useVoiceStore.getState().activeCall?.participants[0].screen_sharing).toBe(true);

    expect(useVoiceStore.getState().settings.routing_preference).toBe("automatic");
    expect(useVoiceStore.getState().settings.simulcast_enabled).toBe(true);
    expect(useVoiceStore.getState().settings.screen_share_audio).toBe(true);

    store.applyGatewayEvent(
      { t: "CALL_ENDED", d: { call_id: "call-1", reason: "hangup" } },
      "user-2",
    );
    expect(useVoiceStore.getState().activeCall).toBeNull();
  });

  it("handles VOICE_CHANNEL_STATE and CALL_UPGRADE_TO_SFU events", () => {
    const store = useVoiceStore.getState();

    store.applyGatewayEvent({
      t: "VOICE_CHANNEL_STATE",
      d: {
        channel_id: "vc-1",
        community_id: "comm-1",
        participants: [
          {
            user_id: "user-1",
            username: "alice",
            display_name: "Alice",
            muted: false,
            deafened: false,
            speaking: true,
          },
        ],
      },
    });
    expect(useVoiceStore.getState().voiceChannelStates["vc-1"].participants).toHaveLength(1);

    store.applyGatewayEvent(
      {
        t: "CALL_UPGRADE_TO_SFU",
        d: {
          call: {
            call_id: "call-2",
            channel_id: "ch-1",
            initiator_id: "user-1",
            topology: "sfu",
            participants: [],
            max_p2p_participants: 3,
            created_at: "2026-12-04T00:00:00Z",
          },
          livekit_url: "ws://127.0.0.1:7880",
          room_name: "call_call-2",
          token: "mock.jwt.token",
        },
      },
      "user-1",
    );
    expect(useVoiceStore.getState().sfuSession?.roomName).toBe("call_call-2");
    expect(useVoiceStore.getState().sfuSession?.mode).toBe("call");
  });

  it("captures screen share and triggers SFU upgrade in a 2-person P2P DM call", async () => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      serverInfo: {
        server_name: "Test Vox",
        api_version: "v1",
        protocol_version: 1,
        min_client_version: "0.1.0",
        phase: "phase-13",
        registration_enabled: true,
        sfu_enabled: true,
        p2p_allowed: true,
      },
    });

    useVoiceStore.setState({
      activeCall: {
        call_id: "call-dm-1",
        channel_id: "dm-1",
        initiator_id: "user-1",
        topology: "p2p",
        participants: [],
        max_p2p_participants: 3,
        created_at: "2026-12-08T00:00:00Z",
      },
    });

    const stopTrack = vi.fn();
    const fakeTrack = {
      stop: stopTrack,
      addEventListener: vi.fn(),
    } as unknown as MediaStreamTrack;
    const fakeStream = {
      getVideoTracks: () => [fakeTrack],
      getAudioTracks: () => [],
      getTracks: () => [fakeTrack],
    } as unknown as MediaStream;

    vi.spyOn(sfuClientMod, "captureScreenStream").mockResolvedValue(fakeStream);
    const setPendingSpy = vi.spyOn(sfuClientMod.sfuClient, "setPendingLocalScreen");
    const callSetVideoSpy = vi.spyOn(ipc, "callSetVideoState").mockResolvedValue();

    await useVoiceStore.getState().toggleScreenShare();

    expect(setPendingSpy).toHaveBeenCalledWith(fakeStream, expect.any(Object));
    expect(callSetVideoSpy).toHaveBeenCalledWith("call-dm-1", false, true);
    expect(useVoiceStore.getState().screenSharing).toBe(true);
    expect(useVoiceStore.getState().error).toBeNull();
    expect(useVoiceStore.getState().videoTracks).toHaveLength(1);

    await useVoiceStore.getState().toggleScreenShare();
    expect(stopTrack).toHaveBeenCalled();
    expect(useVoiceStore.getState().screenSharing).toBe(false);
  });

  it("surfaces camera capture errors visibly without enabling cameraOn", async () => {
    vi.restoreAllMocks();
    useVoiceStore.setState({
      activeCall: {
        call_id: "call-dm-2",
        channel_id: "dm-2",
        initiator_id: "user-1",
        topology: "p2p",
        participants: [],
        max_p2p_participants: 3,
        created_at: "2026-12-08T00:00:00Z",
      },
    });

    vi.spyOn(sfuClientMod, "captureCameraStream").mockRejectedValue(
      new Error("Requested device not found"),
    );

    await useVoiceStore.getState().toggleCamera();

    expect(useVoiceStore.getState().cameraOn).toBe(false);
    expect(useVoiceStore.getState().error).toBe("Requested device not found");
  });
});
