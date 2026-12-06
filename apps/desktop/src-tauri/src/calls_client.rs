use uuid::Uuid;
use vox_protocol::{IceServersResponse, SfuTokenResponse, VoiceChannelStateDto};

use crate::auth_client::AuthHttpClient;

impl AuthHttpClient {
    pub async fn fetch_ice_servers(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<IceServersResponse, String> {
        self.post_json(
            base_url,
            "/api/v1/calls/ice-servers",
            &serde_json::json!({}),
            Some(access_token),
        )
        .await
    }

    pub async fn mint_voice_channel_token(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
    ) -> Result<SfuTokenResponse, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/voice/channels/{channel_id}/token"),
            &serde_json::json!({}),
            Some(access_token),
        )
        .await
    }

    pub async fn list_community_voice_states(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<Vec<VoiceChannelStateDto>, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/communities/{community_id}/voice-states"),
            access_token,
        )
        .await
    }

    pub async fn mint_call_sfu_token(
        &self,
        base_url: &str,
        access_token: &str,
        call_id: Uuid,
    ) -> Result<SfuTokenResponse, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/calls/{call_id}/sfu-token"),
            &serde_json::json!({}),
            Some(access_token),
        )
        .await
    }
}
