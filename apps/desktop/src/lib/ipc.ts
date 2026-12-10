import { Channel, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface AppRuntimeInfo {
  app_name: string;
  app_version: string;
  protocol_version: number;
  os: string;
  arch: string;
  media_engine_target: string;
  log_directory: string;
}

export interface ServerInfoResponse {
  server_name: string;
  api_version: string;
  protocol_version: number;
  min_client_version: string;
  phase: string;
  registration_enabled: boolean;
  sfu_enabled: boolean;
  p2p_allowed: boolean;
}

export interface ServerProbeResult {
  server_url: string;
  info: ServerInfoResponse;
}

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  tag?: string;
  display_name: string;
  avatar_key?: string;
  banner_key?: string;
  bio?: string;
  email_verified: boolean;
  status: string;
  custom_status?: string;
  is_server_admin: boolean;
}

export interface PublicUserProfile {
  id: string;
  username: string;
  tag?: string;
  display_name: string;
  avatar_key?: string;
  banner_key?: string;
  bio?: string;
  status: string;
  custom_status?: string;
}

export interface AuthSessionResult {
  server_url: string;
  user: UserProfile;
  session_id: string;
  server_info?: ServerInfoResponse | null;
}

export interface RegisterResponse {
  message: string;
  verification_required: boolean;
  code_expires_in_seconds: number;
}

export interface SessionSummary {
  id: string;
  device_name: string;
  ip_prefix?: string;
  created_at: string;
  last_used_at: string;
  expires_at: string;
  is_current: boolean;
}

export interface WizardStepState {
  step: number;
  completed: boolean;
  server_url?: string;
  pending_email?: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function formatError(err: unknown, fallback = "An unexpected error occurred."): string {
  if (typeof err === "string") {
    const trimmed = err.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
  if (err instanceof Error) {
    const trimmed = err.message.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
  if (
    err &&
    typeof err === "object" &&
    "message" in err &&
    typeof (err as { message: unknown }).message === "string"
  ) {
    const trimmed = (err as { message: string }).message.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
  return fallback;
}

function requireTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error("Tauri IPC is unavailable outside the Vox desktop window.");
  }
}

export async function fetchAppRuntimeInfo(): Promise<AppRuntimeInfo> {
  requireTauri();
  return invoke<AppRuntimeInfo>("get_app_info");
}

export async function pingRustCore(): Promise<string> {
  requireTauri();
  return invoke<string>("ping_core");
}

export async function wizardGetState(): Promise<WizardStepState> {
  requireTauri();
  return invoke<WizardStepState>("wizard_get_state");
}

export async function wizardSaveState(wizard: WizardStepState): Promise<void> {
  requireTauri();
  return invoke("wizard_save_state", { wizard });
}

export async function wizardComplete(): Promise<void> {
  requireTauri();
  return invoke("wizard_complete");
}

export async function wizardReset(): Promise<WizardStepState> {
  requireTauri();
  return invoke<WizardStepState>("wizard_reset");
}

export async function authProbeServer(serverUrl: string): Promise<ServerProbeResult> {
  requireTauri();
  return invoke<ServerProbeResult>("auth_probe_server", { serverUrl });
}

export async function authRegister(
  serverUrl: string,
  request: { email: string; username: string; password: string; display_name?: string },
): Promise<RegisterResponse> {
  requireTauri();
  return invoke<RegisterResponse>("auth_register", { serverUrl, request });
}

export async function authVerifyEmail(
  serverUrl: string,
  request: { email: string; code: string; device_name?: string },
): Promise<AuthSessionResult> {
  requireTauri();
  return invoke<AuthSessionResult>("auth_verify_email", { serverUrl, request });
}

export async function authResendVerification(
  serverUrl: string,
  email: string,
): Promise<{ message: string }> {
  requireTauri();
  return invoke<{ message: string }>("auth_resend_verification", { serverUrl, email });
}

export async function authLogin(
  serverUrl: string,
  request: { email: string; password: string; device_name?: string },
): Promise<AuthSessionResult> {
  requireTauri();
  return invoke<AuthSessionResult>("auth_login", { serverUrl, request });
}

export async function authRestoreSession(): Promise<AuthSessionResult | null> {
  requireTauri();
  return invoke<AuthSessionResult | null>("auth_restore_session");
}

export async function authLogout(): Promise<void> {
  requireTauri();
  return invoke("auth_logout");
}

export async function authForgotPassword(
  serverUrl: string,
  email: string,
): Promise<{ message: string }> {
  requireTauri();
  return invoke<{ message: string }>("auth_forgot_password", { serverUrl, email });
}

export async function authResetPassword(
  serverUrl: string,
  request: { email: string; code: string; new_password: string },
): Promise<{ message: string }> {
  requireTauri();
  return invoke<{ message: string }>("auth_reset_password", { serverUrl, request });
}

export async function profileUpdate(request: {
  username?: string;
  tag?: string;
  display_name?: string;
  bio?: string;
  status?: string;
  custom_status?: string;
}): Promise<UserProfile> {
  requireTauri();
  return invoke<UserProfile>("profile_update", { request });
}

export async function profileUploadMedia(
  kind: "avatar" | "banner",
  fileName: string,
  bytes: Uint8Array,
): Promise<UserProfile> {
  requireTauri();
  return invoke<UserProfile>("profile_upload_media", {
    kind,
    fileName,
    bytes: Array.from(bytes),
  });
}

export async function profileDeleteMedia(kind: "avatar" | "banner"): Promise<UserProfile> {
  requireTauri();
  return invoke<UserProfile>("profile_delete_media", { kind });
}

export async function profileFetchMedia(
  userId: string,
  kind: "avatar" | "banner",
): Promise<string> {
  requireTauri();
  return invoke<string>("profile_fetch_media", { userId, kind });
}

export async function profileGetPublic(userId: string): Promise<PublicUserProfile> {
  requireTauri();
  return invoke<PublicUserProfile>("profile_get_public", { userId });
}

export async function sessionsList(): Promise<SessionSummary[]> {
  requireTauri();
  return invoke<SessionSummary[]>("sessions_list");
}

export async function sessionsRevoke(sessionId: string): Promise<void> {
  requireTauri();
  return invoke("sessions_revoke", { sessionId });
}

export async function sessionsRevokeOthers(): Promise<{ message: string }> {
  requireTauri();
  return invoke<{ message: string }>("sessions_revoke_others");
}

export const VOX_PERMISSIONS = {
  ADMINISTRATOR: 1 << 0,
  MANAGE_SERVER: 1 << 1,
  MANAGE_CHANNELS: 1 << 2,
  MANAGE_ROLES: 1 << 3,
  MANAGE_MEMBERS: 1 << 4,
  CREATE_INVITE: 1 << 5,
  SEND_MESSAGES: 1 << 6,
  DELETE_MESSAGES: 1 << 7,
  EDIT_OWN_MESSAGES: 1 << 8,
  MANAGE_MESSAGES: 1 << 9,
  MENTION_EVERYONE: 1 << 10,
  CONNECT_VOICE: 1 << 11,
  SPEAK: 1 << 12,
  SHARE_SCREEN: 1 << 13,
  USE_CAMERA: 1 << 14,
  ATTACH_FILES: 1 << 18,
} as const;

export function hasPermission(mask: number, perm: number): boolean {
  return (mask & VOX_PERMISSIONS.ADMINISTRATOR) !== 0 || (mask & perm) === perm;
}

export interface CommunitySummary {
  id: string;
  name: string;
  description?: string;
  icon_key?: string;
  owner_id: string;
  my_permissions: number;
  member_count: number;
}

export interface ChannelDto {
  id: string;
  community_id?: string;
  name: string;
  topic?: string;
  kind: "text" | "voice" | string;
  position: number;
}

export interface RoleDto {
  id: string;
  community_id: string;
  name: string;
  color?: string;
  position: number;
  permissions: number;
  is_default: boolean;
}

export interface MemberDto {
  user_id: string;
  username: string;
  tag?: string;
  display_name: string;
  avatar_key?: string;
  banner_key?: string;
  bio?: string;
  nickname?: string;
  status: string;
  custom_status?: string;
  role_ids: string[];
  is_owner: boolean;
}

export interface CommunityDetails {
  community: CommunitySummary;
  channels: ChannelDto[];
  roles: RoleDto[];
  members: MemberDto[];
}

export interface InviteDto {
  code: string;
  community_id: string;
  creator_id: string;
  max_uses?: number;
  uses: number;
  expires_at?: string;
  created_at: string;
}

export async function communitiesList(): Promise<CommunitySummary[]> {
  requireTauri();
  return invoke<CommunitySummary[]>("communities_list");
}

export async function communitiesCreate(request: {
  name: string;
  description?: string;
}): Promise<CommunityDetails> {
  requireTauri();
  return invoke<CommunityDetails>("communities_create", { request });
}

export async function communitiesGet(communityId: string): Promise<CommunityDetails> {
  requireTauri();
  return invoke<CommunityDetails>("communities_get", { communityId });
}

export async function communitiesUpdate(
  communityId: string,
  request: { name?: string; description?: string },
): Promise<CommunityDetails> {
  requireTauri();
  return invoke<CommunityDetails>("communities_update", { communityId, request });
}

export async function communitiesDelete(communityId: string): Promise<void> {
  requireTauri();
  return invoke("communities_delete", { communityId });
}

export async function communitiesLeave(communityId: string): Promise<void> {
  requireTauri();
  return invoke("communities_leave", { communityId });
}

export async function channelsCreate(
  communityId: string,
  request: { name: string; kind: "text" | "voice"; topic?: string },
): Promise<ChannelDto> {
  requireTauri();
  return invoke<ChannelDto>("channels_create", { communityId, request });
}

export async function channelsDelete(channelId: string): Promise<void> {
  requireTauri();
  return invoke("channels_delete", { channelId });
}

export async function rolesCreate(
  communityId: string,
  request: { name: string; color?: string; permissions: number },
): Promise<RoleDto> {
  requireTauri();
  return invoke<RoleDto>("roles_create", { communityId, request });
}

export async function rolesUpdate(
  roleId: string,
  request: { name?: string; color?: string; position?: number; permissions?: number },
): Promise<RoleDto> {
  requireTauri();
  return invoke<RoleDto>("roles_update", { roleId, request });
}

export async function rolesDelete(roleId: string): Promise<void> {
  requireTauri();
  return invoke("roles_delete", { roleId });
}

export async function membersAssignRole(
  communityId: string,
  userId: string,
  roleId: string,
): Promise<void> {
  requireTauri();
  return invoke("members_assign_role", { communityId, userId, roleId });
}

export async function membersRemoveRole(
  communityId: string,
  userId: string,
  roleId: string,
): Promise<void> {
  requireTauri();
  return invoke("members_remove_role", { communityId, userId, roleId });
}

export async function membersKick(communityId: string, userId: string): Promise<void> {
  requireTauri();
  return invoke("members_kick", { communityId, userId });
}

export async function invitesList(communityId: string): Promise<InviteDto[]> {
  requireTauri();
  return invoke<InviteDto[]>("invites_list", { communityId });
}

export async function invitesCreate(
  communityId: string,
  request: { max_uses?: number; expires_in_seconds?: number },
): Promise<InviteDto> {
  requireTauri();
  return invoke<InviteDto>("invites_create", { communityId, request });
}

export async function invitesJoin(code: string): Promise<CommunityDetails> {
  requireTauri();
  return invoke<CommunityDetails>("invites_join", { code });
}

export interface MessageReactionDto {
  emoji: string;
  count: number;
  reacted_by_me: boolean;
}

export interface MessageReplyPreview {
  id: string;
  author_id: string;
  author_display_name: string;
  content_preview: string;
  deleted: boolean;
}

export interface AttachmentDto {
  id: string;
  message_id: string | null;
  uploader_id: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  sha256_hex: string;
  is_inline_image: boolean;
  created_at: string;
}

export interface AttachmentDataDto {
  id: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  base64_data: string;
}

export interface NotificationPreferencesDto {
  desktop_notifications: boolean;
  notification_sounds: boolean;
  show_message_previews: boolean;
  mentions_only: boolean;
  muted_community_ids: string[];
  muted_channel_ids: string[];
}

export interface MessageDto {
  id: string;
  channel_id: string;
  community_id: string | null;
  author_id: string;
  author_username: string;
  author_tag?: string;
  author_display_name: string;
  author_avatar_key?: string;
  reply_to_id: string | null;
  reply_preview: MessageReplyPreview | null;
  client_nonce: string | null;
  content: string;
  mentions_everyone: boolean;
  mentioned_user_ids: string[];
  reactions: MessageReactionDto[];
  attachments?: AttachmentDto[];
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
}

export interface MessagePageResponse {
  items: MessageDto[];
  has_more: boolean;
}

export interface ReadStateDto {
  channel_id: string;
  last_read_msg_id: string | null;
  unread_count: number;
  mention_count: number;
}

export interface DmThreadDto {
  channel_id: string;
  peer_user_id: string;
  peer_username: string;
  peer_tag?: string;
  peer_display_name: string;
  peer_avatar_key?: string;
  peer_banner_key?: string;
  peer_bio?: string;
  peer_status: string;
  last_message_id: string | null;
  last_message_preview: string | null;
  last_message_at: string | null;
  unread_count: number;
}

export interface OutboxMessageDto {
  client_nonce: string;
  channel_id: string;
  content: string;
  reply_to_id: string | null;
  status: string;
  last_error: string | null;
  created_at: string;
}

export interface GatewayStatusPayload {
  status: "disconnected" | "connecting" | "connected" | "reconnecting";
  resync_required: boolean;
  detail: string | null;
}

export type GatewayServerEvent =
  | { t: "MESSAGE_CREATE"; d: MessageDto }
  | { t: "MESSAGE_UPDATE"; d: MessageDto }
  | { t: "MESSAGE_DELETE"; d: { id: string; channel_id: string; deleted_at: string } }
  | {
      t: "REACTION_ADD";
      d: { channel_id: string; message_id: string; user_id: string; emoji: string };
    }
  | {
      t: "REACTION_REMOVE";
      d: { channel_id: string; message_id: string; user_id: string; emoji: string };
    }
  | {
      t: "TYPING_START";
      d: { channel_id: string; user_id: string; display_name: string; expires_in_ms: number };
    }
  | {
      t: "CHANNEL_READ_UPDATE";
      d: {
        channel_id: string;
        last_read_msg_id: string;
        unread_count: number;
        mention_count: number;
      };
    }
  | { t: "DM_CREATE"; d: DmThreadDto }
  | {
      t: "PRESENCE_UPDATE";
      d: { user_id: string; status: string; custom_status: string | null };
    }
  | { t: "FRIEND_REQUEST_CREATE"; d: FriendRequestDto }
  | {
      t: "FRIEND_UPDATE";
      d: { kind: string; user_id: string; request_id: string | null };
    }
  | {
      t: "CALL_INCOMING";
      d: { call: CallSessionDto; from_user_id: string; from_display_name: string };
    }
  | { t: "CALL_ACCEPTED"; d: { call: CallSessionDto; user_id: string } }
  | { t: "CALL_REJECTED"; d: { call_id: string; user_id: string } }
  | { t: "CALL_OFFER"; d: { call_id: string; from_user_id: string; sdp: string } }
  | { t: "CALL_ANSWER"; d: { call_id: string; from_user_id: string; sdp: string } }
  | {
      t: "CALL_ICE_CANDIDATE";
      d: {
        call_id: string;
        from_user_id: string;
        candidate: string;
        sdp_mid: string | null;
        sdp_mline_index: number | null;
      };
    }
  | {
      t: "CALL_MEDIA_STATE";
      d: {
        call_id: string;
        user_id: string;
        muted: boolean;
        deafened: boolean;
        speaking: boolean;
        camera_on?: boolean;
        screen_sharing?: boolean;
      };
    }
  | { t: "CALL_ENDED"; d: { call_id: string; reason: string } }
  | {
      t: "CALL_UPGRADE_REQUIRED";
      d: { call_id: string; participant_count: number; reason: string };
    }
  | {
      t: "CALL_UPGRADE_TO_SFU";
      d: { call: CallSessionDto; livekit_url: string; room_name: string; token: string };
    }
  | { t: "VOICE_CHANNEL_STATE"; d: VoiceChannelStateDto };

export async function gatewayConnect(): Promise<void> {
  requireTauri();
  return invoke("gateway_connect");
}

export async function gatewayDisconnect(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("gateway_disconnect");
}

export async function messagesList(
  channelId: string,
  opts?: { before?: string; after?: string; limit?: number },
): Promise<MessagePageResponse> {
  requireTauri();
  return invoke<MessagePageResponse>("messages_list", {
    channelId,
    before: opts?.before ?? null,
    after: opts?.after ?? null,
    limit: opts?.limit ?? 50,
  });
}

export async function messagesSend(
  channelId: string,
  request: {
    content: string;
    reply_to_id?: string | null;
    client_nonce?: string | null;
    attachment_ids?: string[];
  },
): Promise<MessageDto> {
  requireTauri();
  return invoke<MessageDto>("messages_send", { channelId, request });
}

export async function messagesEdit(
  channelId: string,
  messageId: string,
  content: string,
): Promise<MessageDto> {
  requireTauri();
  return invoke<MessageDto>("messages_edit", { channelId, messageId, request: { content } });
}

export async function messagesDelete(channelId: string, messageId: string): Promise<void> {
  requireTauri();
  return invoke("messages_delete", { channelId, messageId });
}

export async function messagesAddReaction(
  channelId: string,
  messageId: string,
  emoji: string,
): Promise<void> {
  requireTauri();
  return invoke("messages_add_reaction", { channelId, messageId, emoji });
}

export async function messagesRemoveReaction(
  channelId: string,
  messageId: string,
  emoji: string,
): Promise<void> {
  requireTauri();
  return invoke("messages_remove_reaction", { channelId, messageId, emoji });
}

export async function messagesSendTyping(channelId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("messages_send_typing", { channelId });
}

export async function channelsMarkRead(
  channelId: string,
  lastReadMsgId: string,
): Promise<ReadStateDto> {
  requireTauri();
  return invoke<ReadStateDto>("channels_mark_read", { channelId, lastReadMsgId });
}

export async function readStatesList(): Promise<ReadStateDto[]> {
  requireTauri();
  return invoke<ReadStateDto[]>("read_states_list");
}

export async function outboxList(channelId?: string): Promise<OutboxMessageDto[]> {
  requireTauri();
  return invoke<OutboxMessageDto[]>("outbox_list", { channelId: channelId ?? null });
}

export async function outboxRemove(clientNonce: string): Promise<void> {
  requireTauri();
  return invoke("outbox_remove", { clientNonce });
}

export async function dmsList(): Promise<DmThreadDto[]> {
  requireTauri();
  return invoke<DmThreadDto[]>("dms_list");
}

export async function dmsOpen(request: {
  target_user_id?: string;
  target_username?: string;
}): Promise<DmThreadDto> {
  requireTauri();
  return invoke<DmThreadDto>("dms_open", { request });
}

export async function listenGatewayStatus(
  handler: (payload: GatewayStatusPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<GatewayStatusPayload>("vox://gateway-status", (event) => handler(event.payload));
}

export async function listenGatewayEvent(
  handler: (event: GatewayServerEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<GatewayServerEvent>("vox://gateway-event", (event) => handler(event.payload));
}

export interface FriendUserDto {
  user_id: string;
  username: string;
  tag?: string;
  display_name: string;
  avatar_key?: string;
  banner_key?: string;
  bio?: string;
  status: string;
  custom_status: string | null;
  since: string;
}

export interface FriendRequestDto {
  id: string;
  direction: "incoming" | "outgoing" | string;
  user_id: string;
  username: string;
  tag?: string;
  display_name: string;
  avatar_key?: string;
  status: string;
  custom_status: string | null;
  created_at: string;
}

export interface BlockedUserDto {
  user_id: string;
  username: string;
  tag?: string;
  display_name: string;
  avatar_key?: string;
  blocked_at: string;
}

export interface FriendsOverviewResponse {
  friends: FriendUserDto[];
  incoming_requests: FriendRequestDto[];
  outgoing_requests: FriendRequestDto[];
  blocked: BlockedUserDto[];
}

export interface SendFriendRequestResponse {
  status: "pending" | "accepted" | string;
  request: FriendRequestDto | null;
  friend: FriendUserDto | null;
}

export async function friendsList(): Promise<FriendsOverviewResponse> {
  requireTauri();
  return invoke<FriendsOverviewResponse>("friends_list");
}

export async function friendsSendRequest(username: string): Promise<SendFriendRequestResponse> {
  requireTauri();
  return invoke<SendFriendRequestResponse>("friends_send_request", { username });
}

export async function friendsAcceptRequest(requestId: string): Promise<FriendUserDto> {
  requireTauri();
  return invoke<FriendUserDto>("friends_accept_request", { requestId });
}

export async function friendsDeleteRequest(requestId: string): Promise<void> {
  requireTauri();
  return invoke("friends_delete_request", { requestId });
}

export async function friendsRemove(userId: string): Promise<void> {
  requireTauri();
  return invoke("friends_remove", { userId });
}

export async function blocksAdd(userId: string): Promise<BlockedUserDto> {
  requireTauri();
  return invoke<BlockedUserDto>("blocks_add", { userId });
}

export async function blocksRemove(userId: string): Promise<void> {
  requireTauri();
  return invoke("blocks_remove", { userId });
}

export interface IceServerDto {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface IceServersResponse {
  ice_servers: IceServerDto[];
  ttl_seconds: number;
  turn_configured: boolean;
  p2p_allowed: boolean;
}

export interface CallParticipantDto {
  user_id: string;
  username: string;
  display_name: string;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  camera_on?: boolean;
  screen_sharing?: boolean;
}

export interface CallSessionDto {
  call_id: string;
  channel_id: string;
  initiator_id: string;
  topology: string;
  participants: CallParticipantDto[];
  max_p2p_participants: number;
  created_at: string;
}

export interface AudioDeviceDto {
  id: string;
  name: string;
  is_default: boolean;
}

export interface AudioDeviceListDto {
  inputs: AudioDeviceDto[];
  outputs: AudioDeviceDto[];
}

export interface VoiceSettingsDto {
  input_device: string | null;
  output_device: string | null;
  input_gain: number;
  output_gain: number;
  input_mode: "vad" | "ptt" | string;
  vad_threshold_db: number;
  ptt_shortcut: string | null;
  ptt_release_delay_ms: number;
  hide_ip_relay_only: boolean;
  noise_gate_enabled: boolean;
  agc_enabled: boolean;
  routing_preference: "automatic" | "prefer_p2p" | "prefer_sfu" | string;
  camera_device: string | null;
  camera_resolution: "480p30" | "720p30" | "1080p30" | string;
  screen_resolution: "720p30" | "1080p30" | "1080p60" | string;
  screen_share_audio: boolean;
  simulcast_enabled: boolean;
  rnnoise_enabled?: boolean;
}

export interface AudioLevelEvent {
  level_db: number;
  speaking: boolean;
  loopback_active: boolean;
}

export interface VoiceDiagnosticsDto {
  call_id: string | null;
  peer_user_id: string | null;
  connection_state: string;
  ice_connection_state: string;
  candidate_type: string;
  rtt_ms: number | null;
  packets_sent: number;
  packets_received: number;
  packets_lost: number;
  codec: string;
  relay_only: boolean;
}

export async function voiceListDevices(): Promise<AudioDeviceListDto> {
  requireTauri();
  return invoke<AudioDeviceListDto>("voice_list_devices");
}

export async function voiceGetSettings(): Promise<VoiceSettingsDto> {
  requireTauri();
  return invoke<VoiceSettingsDto>("voice_get_settings");
}

export async function voiceUpdateSettings(settings: VoiceSettingsDto): Promise<VoiceSettingsDto> {
  requireTauri();
  return invoke<VoiceSettingsDto>("voice_update_settings", { settings });
}

export async function voiceStartAudioTest(): Promise<void> {
  requireTauri();
  return invoke("voice_start_audio_test");
}

export async function voiceStopAudioTest(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("voice_stop_audio_test");
}

export async function voiceSetPttShortcut(shortcut: string | null): Promise<VoiceSettingsDto> {
  requireTauri();
  return invoke<VoiceSettingsDto>("voice_set_ptt_shortcut", { shortcut });
}

export async function voiceFetchIceServers(): Promise<IceServersResponse> {
  requireTauri();
  return invoke<IceServersResponse>("voice_fetch_ice_servers");
}

export async function callStart(channelId: string, targetUserIds: string[]): Promise<void> {
  requireTauri();
  return invoke("call_start", { channelId, targetUserIds });
}

export async function callAccept(callId: string): Promise<void> {
  requireTauri();
  return invoke("call_accept", { callId });
}

export async function callReject(callId: string): Promise<void> {
  requireTauri();
  return invoke("call_reject", { callId });
}

export async function callHangup(callId: string): Promise<void> {
  requireTauri();
  return invoke("call_hangup", { callId });
}

export async function callSetMute(callId: string | null, muted: boolean): Promise<void> {
  requireTauri();
  return invoke("call_set_mute", { callId, muted });
}

export async function callSetDeafen(callId: string | null, deafened: boolean): Promise<void> {
  requireTauri();
  return invoke("call_set_deafen", { callId, deafened });
}

export async function callSetVideoState(
  callId: string,
  cameraOn: boolean,
  screenSharing: boolean,
): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("call_set_video_state", { callId, cameraOn, screenSharing });
}

export async function callSendOffer(
  callId: string,
  targetUserId: string,
  sdp: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("call_send_offer", { callId, targetUserId, sdp });
}

export async function callSendAnswer(
  callId: string,
  targetUserId: string,
  sdp: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("call_send_answer", { callId, targetUserId, sdp });
}

export async function callSendIceCandidate(
  callId: string,
  targetUserId: string,
  candidate: string,
  sdpMid: string | null,
  sdpMlineIndex: number | null,
): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("call_send_ice_candidate", {
    callId,
    targetUserId,
    candidate,
    sdpMid,
    sdpMlineIndex,
  });
}

export async function voiceGetDiagnostics(): Promise<VoiceDiagnosticsDto> {
  requireTauri();
  return invoke<VoiceDiagnosticsDto>("voice_get_diagnostics");
}

export async function listenAudioLevel(
  handler: (payload: AudioLevelEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<AudioLevelEvent>("vox://audio-level", (event) => handler(event.payload));
}

export async function listenVoiceDiagnostics(
  handler: (payload: VoiceDiagnosticsDto) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<VoiceDiagnosticsDto>("vox://voice-diagnostics", (event) => handler(event.payload));
}

export interface SfuTokenResponse {
  livekit_url: string;
  room_name: string;
  token: string;
  ttl_seconds: number;
  can_publish: boolean;
  can_subscribe: boolean;
  can_publish_video?: boolean;
  can_share_screen?: boolean;
  channel_id?: string | null;
  call_id?: string | null;
}

export interface VoiceChannelParticipantDto {
  user_id: string;
  username: string;
  display_name: string;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  camera_on?: boolean;
  screen_sharing?: boolean;
}

export interface VoiceChannelStateDto {
  channel_id: string;
  community_id: string;
  participants: VoiceChannelParticipantDto[];
}

export async function voiceJoinChannel(channelId: string): Promise<SfuTokenResponse> {
  requireTauri();
  return invoke<SfuTokenResponse>("voice_join_channel", { channelId });
}

export async function voiceLeaveChannel(channelId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("voice_leave_channel", { channelId });
}

export async function voiceSetChannelMediaState(
  channelId: string,
  muted: boolean,
  deafened: boolean,
  speaking: boolean,
  cameraOn?: boolean,
  screenSharing?: boolean,
): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("voice_set_channel_media_state", {
    channelId,
    muted,
    deafened,
    speaking,
    cameraOn: cameraOn ?? false,
    screenSharing: screenSharing ?? false,
  });
}

export async function voiceListCommunityStates(
  communityId: string,
): Promise<VoiceChannelStateDto[]> {
  requireTauri();
  return invoke<VoiceChannelStateDto[]>("voice_list_community_states", { communityId });
}

export async function callMintSfuToken(callId: string): Promise<SfuTokenResponse> {
  requireTauri();
  return invoke<SfuTokenResponse>("call_mint_sfu_token", { callId });
}

export async function voiceTeardownP2p(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("voice_teardown_p2p");
}

export async function listenPttState(
  handler: (payload: { active: boolean }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ active: boolean }>("vox://ptt-state", (event) => handler(event.payload));
}

export async function attachmentUpload(
  channelId: string,
  fileName: string,
  bytes: Uint8Array,
  contentType?: string,
): Promise<AttachmentDto> {
  requireTauri();
  return invoke<AttachmentDto>("attachment_upload", {
    channelId,
    fileName,
    bytes: Array.from(bytes),
    contentType: contentType ?? null,
  });
}

export async function attachmentFetchInline(attachmentId: string): Promise<AttachmentDataDto> {
  requireTauri();
  return invoke<AttachmentDataDto>("attachment_fetch_inline", { attachmentId });
}

export async function attachmentDownload(attachmentId: string): Promise<string> {
  requireTauri();
  return invoke<string>("attachment_download", { attachmentId });
}

export async function notificationsGetPreferences(): Promise<NotificationPreferencesDto> {
  requireTauri();
  return invoke<NotificationPreferencesDto>("notifications_get_preferences");
}

export async function notificationsUpdatePreferences(
  prefs: NotificationPreferencesDto,
): Promise<NotificationPreferencesDto> {
  requireTauri();
  return invoke<NotificationPreferencesDto>("notifications_update_preferences", { prefs });
}

export async function windowRequestAttention(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("window_request_attention");
}

export interface ScreenSourceDto {
  id: string;
  kind: "screen" | "window" | string;
  title: string;
  app_name: string | null;
  pid: number | null;
  width: number;
  height: number;
  thumbnail_data_url: string | null;
}

export async function screenListSources(): Promise<ScreenSourceDto[]> {
  requireTauri();
  return invoke<ScreenSourceDto[]>("screen_list_sources");
}

export async function screenStartCapture(
  params: {
    sourceId: string;
    width: number;
    height: number;
    fps: number;
    shareAudio: boolean;
  },
  onVideoFrame: (frame: ArrayBuffer) => void,
  onAudioChunk?: (pcm: ArrayBuffer) => void,
): Promise<void> {
  requireTauri();
  const videoChannel = new Channel<ArrayBuffer>();
  videoChannel.onmessage = onVideoFrame;
  const audioChannel = new Channel<ArrayBuffer>();
  if (params.shareAudio && onAudioChunk) {
    audioChannel.onmessage = onAudioChunk;
  }
  return invoke("screen_start_capture", {
    sourceId: params.sourceId,
    width: params.width,
    height: params.height,
    fps: params.fps,
    shareAudio: params.shareAudio,
    onVideoFrame: videoChannel,
    onAudioChunk: audioChannel,
  });
}

export async function screenStopCapture(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("screen_stop_capture");
}

export async function notificationsSendOs(title: string, body: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("notifications_send_os", { title, body });
}
