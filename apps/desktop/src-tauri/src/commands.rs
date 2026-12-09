use base64::Engine as _;
use serde::Serialize;
use tauri::Manager;
use tauri_plugin_notification::NotificationExt;
use uuid::Uuid;
use vox_protocol::{
    AppRuntimeInfo, AttachmentDataDto, AttachmentDto, AudioDeviceListDto, AuthTokensResponse,
    BlockedUserDto, CallIceCandidateData, CallIdData, CallInviteData, CallMediaStateData,
    CallSdpData, ChannelDto, CommunityDetails, CommunitySummary, CreateChannelRequest,
    CreateCommunityRequest, CreateInviteRequest, CreateMessageRequest, CreateRoleRequest,
    DmThreadDto, EditMessageRequest, ForgotPasswordRequest, FriendUserDto, FriendsOverviewResponse,
    GatewayClientFrame, GenericMessageResponse, IceServersResponse, InviteDto, LoginRequest,
    MarkReadRequest, MessageDto, MessagePageResponse, NotificationPreferencesDto, OpenDmRequest,
    OutboxMessageDto, PROTOCOL_VERSION, ReadStateDto, RegisterRequest, RegisterResponse,
    ResendVerificationRequest, ResetPasswordRequest, RoleDto, SendFriendRequestResponse,
    ServerInfoResponse, SessionSummary, SfuTokenResponse, UpdateCommunityRequest,
    UpdateProfileRequest, UpdateRoleRequest, UserProfile, VerifyEmailRequest,
    VoiceChannelActionData, VoiceChannelMediaStateData, VoiceChannelStateDto, VoiceDiagnosticsDto,
    VoiceSettingsDto, WizardStepState,
};

use crate::{
    ActiveSession, DesktopState, gateway_client, media::screen_capture::ScreenSourceDto, ptt,
    secrets::KeyringSecretStore,
};

#[derive(Debug, Clone, Serialize)]
pub struct ServerProbeResult {
    pub server_url: String,
    pub info: ServerInfoResponse,
}

#[derive(Debug, Clone, Serialize)]
pub struct AuthSessionResult {
    pub server_url: String,
    pub user: UserProfile,
    pub session_id: Uuid,
    pub server_info: Option<ServerInfoResponse>,
}

#[must_use]
pub fn build_runtime_info(log_directory: &str) -> AppRuntimeInfo {
    AppRuntimeInfo {
        app_name: String::from("Vox"),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        protocol_version: PROTOCOL_VERSION,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        media_engine_target: String::from("Native Rust Media Engine (Planned Phase 8)"),
        log_directory: log_directory.to_string(),
    }
}

#[tauri::command]
pub fn get_app_info(state: tauri::State<'_, DesktopState>) -> AppRuntimeInfo {
    build_runtime_info(&state.log_directory)
}

#[tauri::command]
pub fn ping_core() -> String {
    String::from("pong")
}

#[tauri::command]
pub async fn wizard_get_state(
    state: tauri::State<'_, DesktopState>,
) -> Result<WizardStepState, String> {
    state
        .storage
        .load_wizard_state()
        .await
        .map_err(|e| format!("Failed to load onboarding state: {e}"))
}

#[tauri::command]
pub async fn wizard_save_state(
    state: tauri::State<'_, DesktopState>,
    wizard: WizardStepState,
) -> Result<(), String> {
    state
        .storage
        .save_wizard_state(&wizard)
        .await
        .map_err(|e| format!("Failed to save onboarding state: {e}"))
}

#[tauri::command]
pub async fn wizard_complete(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    let current = state
        .storage
        .load_wizard_state()
        .await
        .map_err(|e| format!("Failed to load onboarding state: {e}"))?;

    state
        .storage
        .save_wizard_state(&WizardStepState {
            step: 7,
            completed: true,
            ..current
        })
        .await
        .map_err(|e| format!("Failed to complete onboarding: {e}"))
}

#[tauri::command]
pub async fn wizard_reset(
    state: tauri::State<'_, DesktopState>,
) -> Result<WizardStepState, String> {
    let reset = WizardStepState {
        step: 1,
        completed: false,
        server_url: None,
        pending_email: None,
    };
    state
        .storage
        .save_wizard_state(&reset)
        .await
        .map_err(|e| format!("Failed to reset onboarding: {e}"))?;
    Ok(reset)
}

#[tauri::command]
pub async fn auth_probe_server(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
) -> Result<ServerProbeResult, String> {
    let (normalized_url, info) = state.http.probe_server(&server_url).await?;
    if info.protocol_version != PROTOCOL_VERSION {
        return Err(format!(
            "Incompatible server protocol v{} (client expects v{}).",
            info.protocol_version, PROTOCOL_VERSION
        ));
    }

    state
        .storage
        .save_server_profile(&normalized_url, &info.server_name, None)
        .await
        .map_err(|e| format!("Failed to save server profile: {e}"))?;

    Ok(ServerProbeResult {
        server_url: normalized_url,
        info,
    })
}

#[tauri::command]
pub async fn auth_register(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    request: RegisterRequest,
) -> Result<RegisterResponse, String> {
    state.http.register(&server_url, &request).await
}

async fn store_active_session(
    state: &DesktopState,
    server_url: &str,
    tokens: AuthTokensResponse,
) -> Result<AuthSessionResult, String> {
    KeyringSecretStore::save_refresh_token(server_url, &tokens.refresh_token)?;
    let probed = state
        .http
        .probe_server(server_url)
        .await
        .ok()
        .map(|(_, info)| info);
    let server_name = probed
        .as_ref()
        .map(|i| i.server_name.as_str())
        .unwrap_or(server_url);
    let user_id_str = tokens.user.id.to_string();
    let _ = state
        .storage
        .save_server_profile(server_url, server_name, Some(&user_id_str))
        .await;

    let mut guard = state.session.write().await;
    *guard = Some(ActiveSession {
        server_url: server_url.to_string(),
        access_token: tokens.access_token,
        user: tokens.user.clone(),
    });

    Ok(AuthSessionResult {
        server_url: server_url.to_string(),
        user: tokens.user,
        session_id: tokens.session_id,
        server_info: probed,
    })
}

#[tauri::command]
pub async fn auth_verify_email(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    request: VerifyEmailRequest,
) -> Result<AuthSessionResult, String> {
    let tokens = state.http.verify_email(&server_url, &request).await?;
    store_active_session(&state, &server_url, tokens).await
}

#[tauri::command]
pub async fn auth_resend_verification(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    email: String,
) -> Result<GenericMessageResponse, String> {
    state
        .http
        .resend_verification(&server_url, &ResendVerificationRequest { email })
        .await
}

#[tauri::command]
pub async fn auth_login(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    request: LoginRequest,
) -> Result<AuthSessionResult, String> {
    let tokens = state.http.login(&server_url, &request).await?;
    store_active_session(&state, &server_url, tokens).await
}

#[tauri::command]
pub async fn auth_restore_session(
    state: tauri::State<'_, DesktopState>,
) -> Result<Option<AuthSessionResult>, String> {
    let Some(profile) = state
        .storage
        .load_active_server_profile()
        .await
        .map_err(|e| format!("Failed to load server profile: {e}"))?
    else {
        return Ok(None);
    };

    let Some(refresh_token) = KeyringSecretStore::load_refresh_token(&profile.server_url)? else {
        return Ok(None);
    };

    match state
        .http
        .refresh_with_status(&profile.server_url, &refresh_token)
        .await
    {
        Ok(tokens) => {
            let session = store_active_session(&state, &profile.server_url, tokens).await?;
            Ok(Some(session))
        }
        Err((status, _err)) => {
            if matches!(status, Some(401 | 403)) {
                let _ = KeyringSecretStore::delete_refresh_token(&profile.server_url);
            }
            Ok(None)
        }
    }
}

#[tauri::command]
pub async fn auth_logout(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    state.media.stop_all().await;
    if let Some(handle) = state.gateway.write().await.take() {
        handle.disconnect();
    }
    let active = {
        let mut guard = state.session.write().await;
        guard.take()
    };

    if let Some(session) = active {
        let refresh = KeyringSecretStore::load_refresh_token(&session.server_url)
            .ok()
            .flatten();
        let _ = state.http.logout(&session.server_url, refresh).await;
        let _ = KeyringSecretStore::delete_refresh_token(&session.server_url);
    }

    Ok(())
}

#[tauri::command]
pub async fn auth_forgot_password(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    email: String,
) -> Result<GenericMessageResponse, String> {
    state
        .http
        .forgot_password(&server_url, &ForgotPasswordRequest { email })
        .await
}

#[tauri::command]
pub async fn auth_reset_password(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    request: ResetPasswordRequest,
) -> Result<GenericMessageResponse, String> {
    state.http.reset_password(&server_url, &request).await
}

async fn require_active_session(state: &DesktopState) -> Result<ActiveSession, String> {
    state
        .session
        .read()
        .await
        .clone()
        .ok_or_else(|| String::from("Not signed in to a Vox server."))
}

#[tauri::command]
pub async fn profile_update(
    state: tauri::State<'_, DesktopState>,
    request: UpdateProfileRequest,
) -> Result<UserProfile, String> {
    let session = require_active_session(&state).await?;
    let updated = state
        .http
        .update_profile(&session.server_url, &session.access_token, &request)
        .await?;

    let mut guard = state.session.write().await;
    if let Some(active) = guard.as_mut() {
        active.user = updated.clone();
    }
    Ok(updated)
}

#[tauri::command]
pub async fn profile_upload_media(
    state: tauri::State<'_, DesktopState>,
    kind: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<UserProfile, String> {
    let session = require_active_session(&state).await?;
    let updated = state
        .http
        .upload_profile_media(
            &session.server_url,
            &session.access_token,
            &kind,
            file_name,
            bytes,
        )
        .await?;

    let mut guard = state.session.write().await;
    if let Some(active) = guard.as_mut() {
        active.user = updated.clone();
    }
    Ok(updated)
}

#[tauri::command]
pub async fn profile_delete_media(
    state: tauri::State<'_, DesktopState>,
    kind: String,
) -> Result<UserProfile, String> {
    let session = require_active_session(&state).await?;
    let updated = state
        .http
        .delete_profile_media(&session.server_url, &session.access_token, &kind)
        .await?;

    let mut guard = state.session.write().await;
    if let Some(active) = guard.as_mut() {
        active.user = updated.clone();
    }
    Ok(updated)
}

#[tauri::command]
pub async fn profile_fetch_media(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
    kind: String,
) -> Result<String, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .fetch_profile_media_data_url(&session.server_url, &session.access_token, user_id, &kind)
        .await
}

#[tauri::command]
pub async fn profile_get_public(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
) -> Result<vox_protocol::PublicUserProfile, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .get_public_profile(&session.server_url, &session.access_token, user_id)
        .await
}

#[tauri::command]
pub async fn sessions_list(
    state: tauri::State<'_, DesktopState>,
) -> Result<Vec<SessionSummary>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_sessions(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn sessions_revoke(
    state: tauri::State<'_, DesktopState>,
    session_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .revoke_session(&session.server_url, &session.access_token, session_id)
        .await
}

#[tauri::command]
pub async fn sessions_revoke_others(
    state: tauri::State<'_, DesktopState>,
) -> Result<GenericMessageResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .revoke_other_sessions(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn communities_list(
    state: tauri::State<'_, DesktopState>,
) -> Result<Vec<CommunitySummary>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_communities(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn communities_create(
    state: tauri::State<'_, DesktopState>,
    request: CreateCommunityRequest,
) -> Result<CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_community(&session.server_url, &session.access_token, &request)
        .await
}

#[tauri::command]
pub async fn communities_get(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .get_community_details(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn communities_update(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    request: UpdateCommunityRequest,
) -> Result<CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .update_community(
            &session.server_url,
            &session.access_token,
            community_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn communities_delete(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_community(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn communities_leave(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .leave_community(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn channels_create(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    request: CreateChannelRequest,
) -> Result<ChannelDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_channel(
            &session.server_url,
            &session.access_token,
            community_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn channels_delete(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_channel(&session.server_url, &session.access_token, channel_id)
        .await
}

#[tauri::command]
pub async fn roles_create(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    request: CreateRoleRequest,
) -> Result<RoleDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_role(
            &session.server_url,
            &session.access_token,
            community_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn roles_update(
    state: tauri::State<'_, DesktopState>,
    role_id: Uuid,
    request: UpdateRoleRequest,
) -> Result<RoleDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .update_role(
            &session.server_url,
            &session.access_token,
            role_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn roles_delete(
    state: tauri::State<'_, DesktopState>,
    role_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_role(&session.server_url, &session.access_token, role_id)
        .await
}

#[tauri::command]
pub async fn members_assign_role(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
    role_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .assign_member_role(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
            role_id,
        )
        .await
}

#[tauri::command]
pub async fn members_remove_role(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
    role_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .remove_member_role(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
            role_id,
        )
        .await
}

#[tauri::command]
pub async fn members_kick(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .kick_member(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
        )
        .await
}

#[tauri::command]
pub async fn invites_list(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<Vec<InviteDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_invites(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn invites_create(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    request: CreateInviteRequest,
) -> Result<InviteDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_invite(
            &session.server_url,
            &session.access_token,
            community_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn invites_join(
    state: tauri::State<'_, DesktopState>,
    code: String,
) -> Result<CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .join_by_invite(&session.server_url, &session.access_token, &code)
        .await
}

#[tauri::command]
pub async fn gateway_connect(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    let mut guard = state.gateway.write().await;
    if let Some(existing) = guard.take() {
        existing.disconnect();
    }
    let handle = gateway_client::spawn_gateway(app, session.server_url, session.access_token)?;
    *guard = Some(handle);
    Ok(())
}

#[tauri::command]
pub async fn gateway_disconnect(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    if let Some(existing) = state.gateway.write().await.take() {
        existing.disconnect();
    }
    Ok(())
}

#[tauri::command]
pub async fn messages_list(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    before: Option<Uuid>,
    after: Option<Uuid>,
    limit: Option<i64>,
) -> Result<MessagePageResponse, String> {
    let session = require_active_session(&state).await?;
    match state
        .http
        .list_messages(
            &session.server_url,
            &session.access_token,
            channel_id,
            before,
            after,
            limit,
        )
        .await
    {
        Ok(page) => {
            let _ = state.storage.cache_messages(&page.items).await;
            Ok(page)
        }
        Err(err) => {
            if before.is_none()
                && after.is_none()
                && let Ok(cached) = state
                    .storage
                    .load_cached_messages(channel_id, limit.unwrap_or(50))
                    .await
                && !cached.is_empty()
            {
                return Ok(MessagePageResponse {
                    items: cached,
                    has_more: false,
                });
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn messages_send(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    mut request: CreateMessageRequest,
) -> Result<MessageDto, String> {
    let session = require_active_session(&state).await?;
    let nonce = request.client_nonce.unwrap_or_else(vox_protocol::new_id);
    request.client_nonce = Some(nonce);

    let _ = state
        .storage
        .enqueue_outbox(nonce, channel_id, &request.content, request.reply_to_id)
        .await;

    match state
        .http
        .send_message(
            &session.server_url,
            &session.access_token,
            channel_id,
            &request,
            nonce,
        )
        .await
    {
        Ok(msg) => {
            let _ = state.storage.remove_outbox(nonce).await;
            let _ = state
                .storage
                .cache_messages(std::slice::from_ref(&msg))
                .await;
            Ok(msg)
        }
        Err(err) => {
            let _ = state.storage.mark_outbox_failed(nonce, &err).await;
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn messages_edit(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
    request: EditMessageRequest,
) -> Result<MessageDto, String> {
    let session = require_active_session(&state).await?;
    let msg = state
        .http
        .edit_message(
            &session.server_url,
            &session.access_token,
            channel_id,
            message_id,
            &request,
        )
        .await?;
    let _ = state
        .storage
        .cache_messages(std::slice::from_ref(&msg))
        .await;
    Ok(msg)
}

#[tauri::command]
pub async fn messages_delete(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_message(
            &session.server_url,
            &session.access_token,
            channel_id,
            message_id,
        )
        .await
}

#[tauri::command]
pub async fn messages_add_reaction(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
    emoji: String,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .add_reaction(
            &session.server_url,
            &session.access_token,
            channel_id,
            message_id,
            &emoji,
        )
        .await
}

#[tauri::command]
pub async fn messages_remove_reaction(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
    emoji: String,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .remove_reaction(
            &session.server_url,
            &session.access_token,
            channel_id,
            message_id,
            &emoji,
        )
        .await
}

#[tauri::command]
pub async fn messages_send_typing(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .send_typing(&session.server_url, &session.access_token, channel_id)
        .await
}

#[tauri::command]
pub async fn channels_mark_read(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    last_read_msg_id: Uuid,
) -> Result<ReadStateDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .mark_read(
            &session.server_url,
            &session.access_token,
            channel_id,
            &MarkReadRequest { last_read_msg_id },
        )
        .await
}

#[tauri::command]
pub async fn read_states_list(
    state: tauri::State<'_, DesktopState>,
) -> Result<Vec<ReadStateDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_read_states(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn outbox_list(
    state: tauri::State<'_, DesktopState>,
    channel_id: Option<Uuid>,
) -> Result<Vec<OutboxMessageDto>, String> {
    state
        .storage
        .list_outbox(channel_id)
        .await
        .map_err(|e| format!("Failed to read local outbox: {e}"))
}

#[tauri::command]
pub async fn outbox_remove(
    state: tauri::State<'_, DesktopState>,
    client_nonce: Uuid,
) -> Result<(), String> {
    state
        .storage
        .remove_outbox(client_nonce)
        .await
        .map_err(|e| format!("Failed to remove outbox item: {e}"))
}

#[tauri::command]
pub async fn dms_list(state: tauri::State<'_, DesktopState>) -> Result<Vec<DmThreadDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_dms(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn dms_open(
    state: tauri::State<'_, DesktopState>,
    request: OpenDmRequest,
) -> Result<DmThreadDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .open_dm(&session.server_url, &session.access_token, &request)
        .await
}

#[tauri::command]
pub async fn friends_list(
    state: tauri::State<'_, DesktopState>,
) -> Result<FriendsOverviewResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_friends(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn friends_send_request(
    state: tauri::State<'_, DesktopState>,
    username: String,
) -> Result<SendFriendRequestResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .send_friend_request(&session.server_url, &session.access_token, &username)
        .await
}

#[tauri::command]
pub async fn friends_accept_request(
    state: tauri::State<'_, DesktopState>,
    request_id: Uuid,
) -> Result<FriendUserDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .accept_friend_request(&session.server_url, &session.access_token, request_id)
        .await
}

#[tauri::command]
pub async fn friends_delete_request(
    state: tauri::State<'_, DesktopState>,
    request_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_friend_request(&session.server_url, &session.access_token, request_id)
        .await
}

#[tauri::command]
pub async fn friends_remove(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .remove_friend(&session.server_url, &session.access_token, user_id)
        .await
}

#[tauri::command]
pub async fn blocks_add(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
) -> Result<BlockedUserDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .block_user(&session.server_url, &session.access_token, user_id)
        .await
}

#[tauri::command]
pub async fn blocks_remove(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .unblock_user(&session.server_url, &session.access_token, user_id)
        .await
}

#[tauri::command]
pub async fn voice_list_devices(
    state: tauri::State<'_, DesktopState>,
) -> Result<AudioDeviceListDto, String> {
    Ok(state.media.list_devices())
}

#[tauri::command]
pub async fn voice_get_settings(
    state: tauri::State<'_, DesktopState>,
) -> Result<VoiceSettingsDto, String> {
    Ok(state.media.get_settings().await)
}

#[tauri::command]
pub async fn voice_update_settings(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
    settings: VoiceSettingsDto,
) -> Result<VoiceSettingsDto, String> {
    let saved = state.media.update_settings(settings).await;
    if saved.input_mode == "ptt" {
        let _ = ptt::register_ptt_shortcut(&app, saved.ptt_shortcut.as_deref());
    } else {
        let _ = ptt::register_ptt_shortcut(&app, None);
    }
    Ok(saved)
}

#[tauri::command]
pub async fn voice_start_audio_test(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
) -> Result<(), String> {
    state.media.start_audio_test(app).await
}

#[tauri::command]
pub async fn voice_stop_audio_test(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    state.media.stop_audio_test().await;
    Ok(())
}

#[tauri::command]
pub async fn voice_set_ptt_shortcut(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
    shortcut: Option<String>,
) -> Result<VoiceSettingsDto, String> {
    let mut current = state.media.get_settings().await;
    current.ptt_shortcut = shortcut.clone();
    let saved = state.media.update_settings(current).await;
    ptt::register_ptt_shortcut(&app, shortcut.as_deref())?;
    Ok(saved)
}

#[tauri::command]
pub async fn voice_fetch_ice_servers(
    state: tauri::State<'_, DesktopState>,
) -> Result<IceServersResponse, String> {
    let session = require_active_session(&state).await?;
    let resp = state
        .http
        .fetch_ice_servers(&session.server_url, &session.access_token)
        .await?;
    state.media.set_ice_servers(resp.ice_servers.clone()).await;
    Ok(resp)
}

async fn require_gateway_handle(
    state: &DesktopState,
) -> Result<gateway_client::GatewayHandle, String> {
    state
        .gateway
        .read()
        .await
        .clone()
        .ok_or_else(|| String::from("Gateway is not connected."))
}

#[tauri::command]
pub async fn call_start(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    target_user_ids: Vec<Uuid>,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    if let Ok(resp) = state
        .http
        .fetch_ice_servers(&session.server_url, &session.access_token)
        .await
    {
        state.media.set_ice_servers(resp.ice_servers).await;
    }
    let routing_preference = state.media.get_settings().await.routing_preference;
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallInvite {
        d: CallInviteData {
            channel_id,
            target_user_ids,
            routing_preference: Some(routing_preference),
        },
    })
    .await
}

#[tauri::command]
pub async fn call_accept(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    if let Ok(resp) = state
        .http
        .fetch_ice_servers(&session.server_url, &session.access_token)
        .await
    {
        state.media.set_ice_servers(resp.ice_servers).await;
    }
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallAccept {
        d: CallIdData { call_id },
    })
    .await
}

#[tauri::command]
pub async fn call_reject(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallReject {
        d: CallIdData { call_id },
    })
    .await
}

#[tauri::command]
pub async fn call_hangup(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
) -> Result<(), String> {
    state.media.stop_all().await;
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallHangup {
        d: CallIdData { call_id },
    })
    .await
}

#[tauri::command]
pub async fn call_set_mute(
    state: tauri::State<'_, DesktopState>,
    call_id: Option<Uuid>,
    muted: bool,
) -> Result<(), String> {
    state.media.set_muted(muted);
    if let Some(cid) = call_id
        && let Ok(gw) = require_gateway_handle(&state).await
    {
        let deafened = state
            .media
            .deafened
            .load(std::sync::atomic::Ordering::Relaxed);
        let _ = gw
            .send(GatewayClientFrame::CallMediaState {
                d: CallMediaStateData {
                    call_id: cid,
                    muted,
                    deafened,
                    speaking: false,
                    camera_on: false,
                    screen_sharing: false,
                },
            })
            .await;
    }
    Ok(())
}

#[tauri::command]
pub async fn call_set_deafen(
    state: tauri::State<'_, DesktopState>,
    call_id: Option<Uuid>,
    deafened: bool,
) -> Result<(), String> {
    state.media.set_deafened(deafened);
    if deafened {
        state.media.set_muted(true);
    }
    if let Some(cid) = call_id
        && let Ok(gw) = require_gateway_handle(&state).await
    {
        let muted = state.media.muted.load(std::sync::atomic::Ordering::Relaxed);
        let _ = gw
            .send(GatewayClientFrame::CallMediaState {
                d: CallMediaStateData {
                    call_id: cid,
                    muted,
                    deafened,
                    speaking: false,
                    camera_on: false,
                    screen_sharing: false,
                },
            })
            .await;
    }
    Ok(())
}

#[tauri::command]
pub async fn call_set_video_state(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
    camera_on: bool,
    screen_sharing: bool,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    let muted = state.media.muted.load(std::sync::atomic::Ordering::Relaxed);
    let deafened = state
        .media
        .deafened
        .load(std::sync::atomic::Ordering::Relaxed);
    gw.send(GatewayClientFrame::CallMediaState {
        d: CallMediaStateData {
            call_id,
            muted,
            deafened,
            speaking: false,
            camera_on,
            screen_sharing,
        },
    })
    .await
}

#[tauri::command]
pub async fn call_send_offer(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
    target_user_id: Uuid,
    sdp: String,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallOffer {
        d: CallSdpData {
            call_id,
            target_user_id,
            sdp,
        },
    })
    .await
}

#[tauri::command]
pub async fn call_send_answer(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
    target_user_id: Uuid,
    sdp: String,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallAnswer {
        d: CallSdpData {
            call_id,
            target_user_id,
            sdp,
        },
    })
    .await
}

#[tauri::command]
pub async fn call_send_ice_candidate(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
    target_user_id: Uuid,
    candidate: String,
    sdp_mid: Option<String>,
    sdp_mline_index: Option<u16>,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallIceCandidate {
        d: CallIceCandidateData {
            call_id,
            target_user_id,
            candidate,
            sdp_mid,
            sdp_mline_index,
        },
    })
    .await
}

#[tauri::command]
pub async fn voice_get_diagnostics(
    state: tauri::State<'_, DesktopState>,
) -> Result<VoiceDiagnosticsDto, String> {
    Ok(state.media.get_diagnostics().await)
}

#[tauri::command]
pub async fn voice_join_channel(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<SfuTokenResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .mint_voice_channel_token(&session.server_url, &session.access_token, channel_id)
        .await
}

#[tauri::command]
pub async fn voice_leave_channel(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::VoiceChannelLeave {
        d: VoiceChannelActionData { channel_id },
    })
    .await
}

#[tauri::command]
pub async fn voice_set_channel_media_state(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    muted: bool,
    deafened: bool,
    speaking: bool,
    camera_on: Option<bool>,
    screen_sharing: Option<bool>,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::VoiceChannelMediaState {
        d: VoiceChannelMediaStateData {
            channel_id,
            muted,
            deafened,
            speaking,
            camera_on: camera_on.unwrap_or(false),
            screen_sharing: screen_sharing.unwrap_or(false),
        },
    })
    .await
}

#[tauri::command]
pub async fn voice_list_community_states(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<Vec<VoiceChannelStateDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_community_voice_states(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn call_mint_sfu_token(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
) -> Result<SfuTokenResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .mint_call_sfu_token(&session.server_url, &session.access_token, call_id)
        .await
}

#[tauri::command]
pub async fn voice_teardown_p2p(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    state.media.stop_all().await;
    Ok(())
}

#[tauri::command]
pub async fn attachment_upload(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    file_name: String,
    bytes: Vec<u8>,
    content_type: Option<String>,
) -> Result<AttachmentDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .upload_attachment(
            &session.server_url,
            &session.access_token,
            channel_id,
            file_name,
            bytes,
            content_type,
        )
        .await
}

#[tauri::command]
pub async fn attachment_fetch_inline(
    state: tauri::State<'_, DesktopState>,
    attachment_id: Uuid,
) -> Result<AttachmentDataDto, String> {
    let session = require_active_session(&state).await?;
    let (original_name, mime_type, bytes) = state
        .http
        .download_attachment_bytes(
            &session.server_url,
            &session.access_token,
            attachment_id,
            true,
        )
        .await?;

    if bytes.len() > 10 * 1024 * 1024 {
        return Err(String::from("Inline preview exceeds 10 MiB limit."));
    }

    let size_bytes = i64::try_from(bytes.len()).unwrap_or(i64::MAX);
    let base64_data = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(AttachmentDataDto {
        id: attachment_id,
        original_name,
        mime_type,
        size_bytes,
        base64_data,
    })
}

fn sanitize_local_filename(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
    let cleaned: String = base
        .chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(
                    c,
                    '/' | '\\' | '"' | '\0' | ':' | '*' | '?' | '<' | '>' | '|'
                )
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        String::from("attachment")
    } else {
        trimmed.chars().take(180).collect()
    }
}

#[tauri::command]
pub async fn attachment_download(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
    attachment_id: Uuid,
) -> Result<String, String> {
    let session = require_active_session(&state).await?;
    let (original_name, _mime_type, bytes) = state
        .http
        .download_attachment_bytes(
            &session.server_url,
            &session.access_token,
            attachment_id,
            false,
        )
        .await?;

    let download_dir = app
        .path()
        .download_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("vox-downloads"));
    tokio::fs::create_dir_all(&download_dir)
        .await
        .map_err(|e| format!("Failed creating downloads directory: {e}"))?;

    let safe_name = sanitize_local_filename(&original_name);
    let mut dest = download_dir.join(&safe_name);
    if tokio::fs::try_exists(&dest).await.unwrap_or(false) {
        let stem = std::path::Path::new(&safe_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("attachment");
        let ext = std::path::Path::new(&safe_name)
            .extension()
            .and_then(|s| s.to_str());
        let unique_name = match ext {
            Some(e) => format!("{stem}_{}.{e}", vox_protocol::new_id()),
            None => format!("{stem}_{}", vox_protocol::new_id()),
        };
        dest = download_dir.join(unique_name);
    }

    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(|e| format!("Failed saving downloaded file: {e}"))?;

    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn notifications_get_preferences(
    state: tauri::State<'_, DesktopState>,
) -> Result<NotificationPreferencesDto, String> {
    if let Ok(session) = require_active_session(&state).await
        && let Ok(remote) = state
            .http
            .get_notification_preferences(&session.server_url, &session.access_token)
            .await
    {
        let _ = state.storage.save_notification_preferences(&remote).await;
        return Ok(remote);
    }

    state
        .storage
        .load_notification_preferences()
        .await
        .map_err(|e| format!("Failed loading notification preferences: {e}"))
}

#[tauri::command]
pub async fn notifications_update_preferences(
    state: tauri::State<'_, DesktopState>,
    prefs: NotificationPreferencesDto,
) -> Result<NotificationPreferencesDto, String> {
    state
        .storage
        .save_notification_preferences(&prefs)
        .await
        .map_err(|e| format!("Failed saving local notification preferences: {e}"))?;

    if let Ok(session) = require_active_session(&state).await {
        let synced = state
            .http
            .update_notification_preferences(&session.server_url, &session.access_token, &prefs)
            .await?;
        let _ = state.storage.save_notification_preferences(&synced).await;
        return Ok(synced);
    }

    Ok(prefs)
}

#[tauri::command]
pub fn notifications_send_os(
    app: tauri::AppHandle,
    title: String,
    body: String,
) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| format!("Failed showing OS notification: {e}"))
}

#[tauri::command]
pub fn window_request_attention(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
    }
    Ok(())
}

#[tauri::command]
pub fn screen_list_sources(
    state: tauri::State<'_, DesktopState>,
) -> Result<Vec<ScreenSourceDto>, String> {
    state.screen_capture.list_sources()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn screen_start_capture(
    state: tauri::State<'_, DesktopState>,
    source_id: String,
    width: u32,
    height: u32,
    fps: u32,
    share_audio: bool,
    on_video_frame: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
    on_audio_chunk: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
) -> Result<(), String> {
    state
        .screen_capture
        .start_capture(
            source_id,
            width,
            height,
            fps,
            share_audio,
            on_video_frame,
            on_audio_chunk,
        )
        .await
}

#[tauri::command]
pub async fn screen_stop_capture(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    state.screen_capture.stop_capture().await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runtime_info_reports_expected_protocol_and_media_target() {
        let info = build_runtime_info("E:/VoxChat/logs");
        assert_eq!(info.app_name, "Vox");
        assert_eq!(info.protocol_version, 1);
        assert_eq!(
            info.media_engine_target,
            "Native Rust Media Engine (Planned Phase 8)"
        );
        assert_eq!(info.log_directory, "E:/VoxChat/logs");
    }

    #[test]
    fn ping_core_returns_pong() {
        assert_eq!(ping_core(), "pong");
    }
}
