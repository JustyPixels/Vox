use uuid::Uuid;
use vox_protocol::{
    ChannelDto, CommunityDetails, CommunitySummary, CreateChannelRequest, CreateCommunityRequest,
    CreateInviteRequest, CreateRoleRequest, InviteDto, RoleDto, UpdateCommunityRequest,
    UpdateRoleRequest,
};

use crate::auth_client::AuthHttpClient;

impl AuthHttpClient {
    pub async fn list_communities(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<Vec<CommunitySummary>, String> {
        self.authed_get(base_url, "/api/v1/communities", access_token)
            .await
    }

    pub async fn create_community(
        &self,
        base_url: &str,
        access_token: &str,
        req: &CreateCommunityRequest,
    ) -> Result<CommunityDetails, String> {
        self.post_json(base_url, "/api/v1/communities", req, Some(access_token))
            .await
    }

    pub async fn get_community_details(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<CommunityDetails, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/communities/{community_id}"),
            access_token,
        )
        .await
    }

    pub async fn update_community(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &UpdateCommunityRequest,
    ) -> Result<CommunityDetails, String> {
        self.authed_patch(
            base_url,
            &format!("/api/v1/communities/{community_id}"),
            req,
            access_token,
        )
        .await
    }

    pub async fn delete_community(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/communities/{community_id}"),
            access_token,
        )
        .await
    }

    pub async fn leave_community(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<(), String> {
        let _: serde_json::Value = self
            .post_json(
                base_url,
                &format!("/api/v1/communities/{community_id}/leave"),
                &serde_json::json!({}),
                Some(access_token),
            )
            .await?;
        Ok(())
    }

    pub async fn create_channel(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &CreateChannelRequest,
    ) -> Result<ChannelDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/communities/{community_id}/channels"),
            req,
            Some(access_token),
        )
        .await
    }

    pub async fn delete_channel(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/channels/{channel_id}"),
            access_token,
        )
        .await
    }

    pub async fn create_role(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &CreateRoleRequest,
    ) -> Result<RoleDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/communities/{community_id}/roles"),
            req,
            Some(access_token),
        )
        .await
    }

    pub async fn update_role(
        &self,
        base_url: &str,
        access_token: &str,
        role_id: Uuid,
        req: &UpdateRoleRequest,
    ) -> Result<RoleDto, String> {
        self.authed_patch(
            base_url,
            &format!("/api/v1/roles/{role_id}"),
            req,
            access_token,
        )
        .await
    }

    pub async fn delete_role(
        &self,
        base_url: &str,
        access_token: &str,
        role_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(base_url, &format!("/api/v1/roles/{role_id}"), access_token)
            .await
    }

    pub async fn assign_member_role(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
        role_id: Uuid,
    ) -> Result<(), String> {
        self.authed_put_empty(
            base_url,
            &format!("/api/v1/communities/{community_id}/members/{user_id}/roles/{role_id}"),
            access_token,
        )
        .await
    }

    pub async fn remove_member_role(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
        role_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/communities/{community_id}/members/{user_id}/roles/{role_id}"),
            access_token,
        )
        .await
    }

    pub async fn kick_member(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/communities/{community_id}/members/{user_id}"),
            access_token,
        )
        .await
    }

    pub async fn list_invites(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<Vec<InviteDto>, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/communities/{community_id}/invites"),
            access_token,
        )
        .await
    }

    pub async fn create_invite(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &CreateInviteRequest,
    ) -> Result<InviteDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/communities/{community_id}/invites"),
            req,
            Some(access_token),
        )
        .await
    }

    pub async fn join_by_invite(
        &self,
        base_url: &str,
        access_token: &str,
        code: &str,
    ) -> Result<CommunityDetails, String> {
        let trimmed = code.trim();
        self.post_json(
            base_url,
            &format!("/api/v1/invites/{trimmed}/join"),
            &serde_json::json!({}),
            Some(access_token),
        )
        .await
    }
}
