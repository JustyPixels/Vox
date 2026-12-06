use uuid::Uuid;
use vox_protocol::{
    BlockedUserDto, FriendUserDto, FriendsOverviewResponse, SendFriendRequestPayload,
    SendFriendRequestResponse,
};

use crate::auth_client::AuthHttpClient;

impl AuthHttpClient {
    pub async fn list_friends(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<FriendsOverviewResponse, String> {
        self.authed_get(base_url, "/api/v1/friends", access_token)
            .await
    }

    pub async fn send_friend_request(
        &self,
        base_url: &str,
        access_token: &str,
        username: &str,
    ) -> Result<SendFriendRequestResponse, String> {
        self.post_json(
            base_url,
            "/api/v1/friends/requests",
            &SendFriendRequestPayload {
                username: username.to_string(),
            },
            Some(access_token),
        )
        .await
    }

    pub async fn accept_friend_request(
        &self,
        base_url: &str,
        access_token: &str,
        request_id: Uuid,
    ) -> Result<FriendUserDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/friends/requests/{request_id}/accept"),
            &serde_json::json!({}),
            Some(access_token),
        )
        .await
    }

    pub async fn delete_friend_request(
        &self,
        base_url: &str,
        access_token: &str,
        request_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/friends/requests/{request_id}"),
            access_token,
        )
        .await
    }

    pub async fn remove_friend(
        &self,
        base_url: &str,
        access_token: &str,
        user_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/friends/{user_id}"),
            access_token,
        )
        .await
    }

    pub async fn block_user(
        &self,
        base_url: &str,
        access_token: &str,
        user_id: Uuid,
    ) -> Result<BlockedUserDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/blocks/{user_id}"),
            &serde_json::json!({}),
            Some(access_token),
        )
        .await
    }

    pub async fn unblock_user(
        &self,
        base_url: &str,
        access_token: &str,
        user_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(base_url, &format!("/api/v1/blocks/{user_id}"), access_token)
            .await
    }
}
