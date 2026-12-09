use std::time::Duration;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use reqwest::Client;
use serde::{Serialize, de::DeserializeOwned};
use uuid::Uuid;
use vox_protocol::{
    ApiErrorEnvelope, AuthTokensResponse, ForgotPasswordRequest, GenericMessageResponse,
    LoginRequest, LogoutRequest, PublicUserProfile, RefreshRequest, RegisterRequest,
    RegisterResponse, ResendVerificationRequest, ResetPasswordRequest, ServerInfoResponse,
    SessionSummary, UpdateProfileRequest, UserProfile, VerifyEmailRequest,
};

#[derive(Debug, Clone)]
pub struct AuthHttpClient {
    pub(crate) http: Client,
}

impl AuthHttpClient {
    pub fn new() -> Result<Self, String> {
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .user_agent(concat!("vox-desktop/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;
        Ok(Self { http })
    }

    pub fn normalize_server_url(raw: &str) -> Result<String, String> {
        let trimmed = raw.trim().trim_end_matches('/');
        if trimmed.is_empty() {
            return Err(String::from("Please enter a Vox server URL."));
        }
        let parsed =
            reqwest::Url::parse(trimmed).map_err(|_| String::from("Invalid server URL format."))?;

        let scheme = parsed.scheme();
        let host = parsed.host_str().unwrap_or_default();
        let is_local = matches!(host, "localhost" | "127.0.0.1" | "[::1]");

        if scheme == "https" || (scheme == "http" && is_local) {
            Ok(trimmed.to_string())
        } else if scheme == "http" {
            Err(String::from(
                "HTTPS is required for remote Vox servers. Plain HTTP is only permitted for localhost.",
            ))
        } else {
            Err(String::from(
                "Server URL must use https:// (or http:// for localhost).",
            ))
        }
    }

    pub(crate) async fn parse_response<T: DeserializeOwned>(
        resp: reqwest::Response,
    ) -> Result<T, String> {
        let status = resp.status();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read server response: {e}"))?;

        if status.is_success() {
            serde_json::from_slice(&bytes)
                .map_err(|e| format!("Unexpected server response format: {e}"))
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&bytes) {
            Err(err.error.message)
        } else {
            Err(format!("Server returned HTTP {status}"))
        }
    }

    pub(crate) async fn post_json<Req: Serialize, Res: DeserializeOwned>(
        &self,
        base_url: &str,
        path: &str,
        body: &Req,
        bearer: Option<&str>,
    ) -> Result<Res, String> {
        let mut req = self.http.post(format!("{base_url}{path}")).json(body);
        if let Some(token) = bearer {
            req = req.bearer_auth(token);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("Could not reach Vox server: {e}"))?;
        Self::parse_response(resp).await
    }

    pub(crate) async fn post_json_idempotent<Req: Serialize, Res: DeserializeOwned>(
        &self,
        base_url: &str,
        path: &str,
        body: &Req,
        access_token: &str,
        idempotency_key: Uuid,
    ) -> Result<Res, String> {
        let resp = self
            .http
            .post(format!("{base_url}{path}"))
            .bearer_auth(access_token)
            .header("Idempotency-Key", idempotency_key.to_string())
            .json(body)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vox server: {e}"))?;
        Self::parse_response(resp).await
    }

    pub(crate) async fn authed_post_empty(
        &self,
        base_url: &str,
        path: &str,
        access_token: &str,
    ) -> Result<(), String> {
        let resp = self
            .http
            .post(format!("{base_url}{path}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vox server: {e}"))?;
        if resp.status().is_success() {
            Ok(())
        } else {
            let bytes = resp
                .bytes()
                .await
                .map_err(|e| format!("Failed to read server response: {e}"))?;
            if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&bytes) {
                Err(err.error.message)
            } else {
                Err(String::from("Request failed"))
            }
        }
    }

    pub(crate) async fn authed_get<Res: DeserializeOwned>(
        &self,
        base_url: &str,
        path: &str,
        access_token: &str,
    ) -> Result<Res, String> {
        let resp = self
            .http
            .get(format!("{base_url}{path}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vox server: {e}"))?;
        Self::parse_response(resp).await
    }

    pub(crate) async fn authed_patch<Req: Serialize, Res: DeserializeOwned>(
        &self,
        base_url: &str,
        path: &str,
        body: &Req,
        access_token: &str,
    ) -> Result<Res, String> {
        let resp = self
            .http
            .patch(format!("{base_url}{path}"))
            .bearer_auth(access_token)
            .json(body)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vox server: {e}"))?;
        Self::parse_response(resp).await
    }

    pub(crate) async fn authed_put_empty(
        &self,
        base_url: &str,
        path: &str,
        access_token: &str,
    ) -> Result<(), String> {
        let resp = self
            .http
            .put(format!("{base_url}{path}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vox server: {e}"))?;
        if resp.status().is_success() {
            Ok(())
        } else {
            let _: serde_json::Value = Self::parse_response(resp).await?;
            Ok(())
        }
    }

    pub(crate) async fn authed_delete(
        &self,
        base_url: &str,
        path: &str,
        access_token: &str,
    ) -> Result<(), String> {
        let resp = self
            .http
            .delete(format!("{base_url}{path}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vox server: {e}"))?;
        if resp.status().is_success() {
            Ok(())
        } else {
            let _: serde_json::Value = Self::parse_response(resp).await?;
            Ok(())
        }
    }

    pub async fn probe_server(
        &self,
        raw_url: &str,
    ) -> Result<(String, ServerInfoResponse), String> {
        let base_url = Self::normalize_server_url(raw_url)?;
        let resp = self
            .http
            .get(format!("{base_url}/api/v1/server/info"))
            .send()
            .await
            .map_err(|e| format!("Could not connect to Vox server: {e}"))?;
        let info: ServerInfoResponse = Self::parse_response(resp).await?;
        Ok((base_url, info))
    }

    pub async fn register(
        &self,
        base_url: &str,
        req: &RegisterRequest,
    ) -> Result<RegisterResponse, String> {
        self.post_json(base_url, "/api/v1/auth/register", req, None)
            .await
    }

    pub async fn verify_email(
        &self,
        base_url: &str,
        req: &VerifyEmailRequest,
    ) -> Result<AuthTokensResponse, String> {
        self.post_json(base_url, "/api/v1/auth/verify-email", req, None)
            .await
    }

    pub async fn resend_verification(
        &self,
        base_url: &str,
        req: &ResendVerificationRequest,
    ) -> Result<GenericMessageResponse, String> {
        self.post_json(base_url, "/api/v1/auth/resend-verification", req, None)
            .await
    }

    pub async fn login(
        &self,
        base_url: &str,
        req: &LoginRequest,
    ) -> Result<AuthTokensResponse, String> {
        self.post_json(base_url, "/api/v1/auth/login", req, None)
            .await
    }

    pub async fn refresh_with_status(
        &self,
        base_url: &str,
        refresh_token: &str,
    ) -> Result<AuthTokensResponse, (Option<u16>, String)> {
        let resp = self
            .http
            .post(format!("{base_url}/api/v1/auth/refresh"))
            .json(&RefreshRequest {
                refresh_token: refresh_token.to_string(),
            })
            .send()
            .await
            .map_err(|e| (None, format!("Could not reach Vox server: {e}")))?;
        let status = resp.status();
        let bytes = resp.bytes().await.map_err(|e| {
            (
                Some(status.as_u16()),
                format!("Failed to read server response: {e}"),
            )
        })?;
        if status.is_success() {
            serde_json::from_slice(&bytes).map_err(|e| {
                (
                    Some(status.as_u16()),
                    format!("Unexpected server response format: {e}"),
                )
            })
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&bytes) {
            Err((Some(status.as_u16()), err.error.message))
        } else {
            Err((
                Some(status.as_u16()),
                format!("Server returned HTTP {status}"),
            ))
        }
    }

    pub async fn refresh(
        &self,
        base_url: &str,
        refresh_token: &str,
    ) -> Result<AuthTokensResponse, String> {
        self.refresh_with_status(base_url, refresh_token)
            .await
            .map_err(|(_, msg)| msg)
    }

    pub async fn logout(
        &self,
        base_url: &str,
        refresh_token: Option<String>,
    ) -> Result<(), String> {
        let resp = self
            .http
            .post(format!("{base_url}/api/v1/auth/logout"))
            .json(&LogoutRequest { refresh_token })
            .send()
            .await
            .map_err(|e| format!("Logout request failed: {e}"))?;
        if resp.status().is_success() {
            Ok(())
        } else {
            Err(format!("Logout failed with HTTP {}", resp.status()))
        }
    }

    pub async fn forgot_password(
        &self,
        base_url: &str,
        req: &ForgotPasswordRequest,
    ) -> Result<GenericMessageResponse, String> {
        self.post_json(base_url, "/api/v1/auth/forgot-password", req, None)
            .await
    }

    pub async fn reset_password(
        &self,
        base_url: &str,
        req: &ResetPasswordRequest,
    ) -> Result<GenericMessageResponse, String> {
        self.post_json(base_url, "/api/v1/auth/reset-password", req, None)
            .await
    }

    pub async fn update_profile(
        &self,
        base_url: &str,
        access_token: &str,
        req: &UpdateProfileRequest,
    ) -> Result<UserProfile, String> {
        let resp = self
            .http
            .patch(format!("{base_url}/api/v1/users/me"))
            .bearer_auth(access_token)
            .json(req)
            .send()
            .await
            .map_err(|e| format!("Profile update failed: {e}"))?;
        Self::parse_response(resp).await
    }

    pub async fn upload_profile_media(
        &self,
        base_url: &str,
        access_token: &str,
        kind: &str,
        file_name: String,
        bytes: Vec<u8>,
    ) -> Result<UserProfile, String> {
        let endpoint = match kind {
            "avatar" => "/api/v1/users/me/avatar",
            "banner" => "/api/v1/users/me/banner",
            _ => return Err(String::from("Unsupported profile media kind.")),
        };
        let part = reqwest::multipart::Part::bytes(bytes).file_name(file_name);
        let form = reqwest::multipart::Form::new().part("file", part);
        let resp = self
            .http
            .post(format!("{base_url}{endpoint}"))
            .bearer_auth(access_token)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Profile media upload failed: {e}"))?;
        Self::parse_response(resp).await
    }

    pub async fn delete_profile_media(
        &self,
        base_url: &str,
        access_token: &str,
        kind: &str,
    ) -> Result<UserProfile, String> {
        let endpoint = match kind {
            "avatar" => "/api/v1/users/me/avatar",
            "banner" => "/api/v1/users/me/banner",
            _ => return Err(String::from("Unsupported profile media kind.")),
        };
        let resp = self
            .http
            .delete(format!("{base_url}{endpoint}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Profile media removal failed: {e}"))?;
        Self::parse_response(resp).await
    }

    pub async fn fetch_profile_media_data_url(
        &self,
        base_url: &str,
        access_token: &str,
        user_id: Uuid,
        kind: &str,
    ) -> Result<String, String> {
        let endpoint = match kind {
            "avatar" => format!("/api/v1/users/{user_id}/media/avatar"),
            "banner" => format!("/api/v1/users/{user_id}/media/banner"),
            _ => return Err(String::from("Unsupported profile media kind.")),
        };
        let resp = self
            .http
            .get(format!("{base_url}{endpoint}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed to fetch profile media: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!(
                "Profile media unavailable (HTTP {})",
                resp.status()
            ));
        }
        let mime = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/png")
            .split(';')
            .next()
            .unwrap_or("image/png")
            .trim()
            .to_string();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading profile media bytes: {e}"))?;
        Ok(format!(
            "data:{mime};base64,{}",
            BASE64_STANDARD.encode(&bytes)
        ))
    }

    pub async fn get_public_profile(
        &self,
        base_url: &str,
        access_token: &str,
        user_id: Uuid,
    ) -> Result<PublicUserProfile, String> {
        let resp = self
            .http
            .get(format!("{base_url}/api/v1/users/{user_id}/profile"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed to fetch public profile: {e}"))?;
        Self::parse_response(resp).await
    }

    pub async fn list_sessions(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<Vec<SessionSummary>, String> {
        let resp = self
            .http
            .get(format!("{base_url}/api/v1/sessions"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed to fetch sessions: {e}"))?;
        Self::parse_response(resp).await
    }

    pub async fn revoke_session(
        &self,
        base_url: &str,
        access_token: &str,
        session_id: Uuid,
    ) -> Result<(), String> {
        let resp = self
            .http
            .delete(format!("{base_url}/api/v1/sessions/{session_id}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed to revoke session: {e}"))?;
        if resp.status().is_success() {
            Ok(())
        } else {
            Err(format!("Revoke session failed with HTTP {}", resp.status()))
        }
    }

    pub async fn revoke_other_sessions(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<GenericMessageResponse, String> {
        let resp = self
            .http
            .delete(format!("{base_url}/api/v1/sessions"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed to revoke other sessions: {e}"))?;
        Self::parse_response(resp).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_https_for_remote_servers_and_allows_localhost_http() {
        assert!(AuthHttpClient::normalize_server_url("https://vox.example.com/").is_ok());
        assert!(AuthHttpClient::normalize_server_url("http://127.0.0.1:8080").is_ok());
        assert!(AuthHttpClient::normalize_server_url("http://localhost:8080").is_ok());
        assert!(AuthHttpClient::normalize_server_url("http://vox.example.com").is_err());
    }
}
