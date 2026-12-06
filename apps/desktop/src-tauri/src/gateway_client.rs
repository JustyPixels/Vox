use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{
        Message as WsMessage,
        client::IntoClientRequest,
        http::header::{AUTHORIZATION, HeaderValue},
    },
};
use vox_protocol::{GatewayClientFrame, GatewayResumeData, GatewayServerEvent, GatewayServerFrame};

use crate::{DesktopState, secrets::KeyringSecretStore};

#[derive(Debug, Clone, Serialize)]
pub struct GatewayStatusPayload {
    pub status: String,
    pub resync_required: bool,
    pub detail: Option<String>,
}

#[derive(Clone)]
pub struct GatewayHandle {
    shutdown_tx: watch::Sender<bool>,
    outbound_tx: mpsc::Sender<GatewayClientFrame>,
}

impl GatewayHandle {
    pub fn disconnect(&self) {
        let _ = self.shutdown_tx.send(true);
    }

    pub async fn send(&self, frame: GatewayClientFrame) -> Result<(), String> {
        self.outbound_tx
            .send(frame)
            .await
            .map_err(|_| String::from("Gateway outbound channel closed"))
    }
}

fn build_ws_url(server_url: &str) -> Result<String, String> {
    let trimmed = server_url.trim().trim_end_matches('/');
    if let Some(rest) = trimmed.strip_prefix("https://") {
        Ok(format!("wss://{rest}/ws/v1"))
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        Ok(format!("ws://{rest}/ws/v1"))
    } else {
        Err(String::from("Invalid server URL scheme for WebSocket"))
    }
}

fn emit_status(app: &AppHandle, status: &str, resync_required: bool, detail: Option<String>) {
    let _ = app.emit(
        "vox://gateway-status",
        GatewayStatusPayload {
            status: status.to_string(),
            resync_required,
            detail,
        },
    );
}

pub(crate) fn compute_reconnect_backoff_ms(attempt: u32, jitter_unit: f64) -> u64 {
    let shift = attempt.min(5);
    let base_ms = (1_000u64 << shift).min(30_000);
    let clamped_jitter = jitter_unit.clamp(0.0, 1.0);
    let factor = 0.75 + 0.5 * clamped_jitter;
    ((base_ms as f64) * factor).round().clamp(500.0, 37_500.0) as u64
}

async fn try_refresh_gateway_token(app: &AppHandle, server_url: &str) -> Option<String> {
    let refresh_token = KeyringSecretStore::load_refresh_token(server_url).ok()??;
    let state = app.state::<DesktopState>();
    let tokens = state.http.refresh(server_url, &refresh_token).await.ok()?;
    let _ = KeyringSecretStore::save_refresh_token(server_url, &tokens.refresh_token);
    let new_access = tokens.access_token.clone();
    if let Some(active) = state.session.write().await.as_mut() {
        active.access_token = new_access.clone();
        active.user = tokens.user;
    }
    Some(new_access)
}

pub fn spawn_gateway(
    app: AppHandle,
    server_url: String,
    access_token: String,
) -> Result<GatewayHandle, String> {
    let ws_url = build_ws_url(&server_url)?;
    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
    let (outbound_tx, mut outbound_rx) = mpsc::channel::<GatewayClientFrame>(64);
    let handle_for_loop = GatewayHandle {
        shutdown_tx: shutdown_tx.clone(),
        outbound_tx: outbound_tx.clone(),
    };

    tauri::async_runtime::spawn(async move {
        let mut last_seq: u64 = 0;
        let mut attempt: u32 = 0;
        let mut has_connected_once = false;
        let mut current_token = access_token;

        loop {
            if *shutdown_rx.borrow() {
                emit_status(&app, "disconnected", false, None);
                break;
            }

            if let Some(session_token) = app
                .state::<DesktopState>()
                .session
                .read()
                .await
                .as_ref()
                .map(|s| s.access_token.clone())
            {
                current_token = session_token;
            }

            emit_status(
                &app,
                if has_connected_once {
                    "reconnecting"
                } else {
                    "connecting"
                },
                false,
                None,
            );

            let Ok(mut request) = ws_url.as_str().into_client_request() else {
                emit_status(
                    &app,
                    "disconnected",
                    false,
                    Some(String::from("Invalid WebSocket URL")),
                );
                break;
            };
            let Ok(auth_value) = HeaderValue::from_str(&format!("Bearer {current_token}")) else {
                emit_status(
                    &app,
                    "disconnected",
                    false,
                    Some(String::from("Invalid authorization header")),
                );
                break;
            };
            request.headers_mut().insert(AUTHORIZATION, auth_value);

            match connect_async(request).await {
                Ok((ws_stream, _)) => {
                    let (mut write, mut read) = ws_stream.split();
                    let mut heartbeat_interval_ms: u64 = 30_000;
                    let mut heartbeat_timer =
                        tokio::time::interval(Duration::from_millis(heartbeat_interval_ms));
                    heartbeat_timer.tick().await;
                    let mut awaiting_ack = false;

                    if has_connected_once && last_seq > 0 {
                        let resume = GatewayClientFrame::Resume {
                            d: GatewayResumeData { last_seq },
                        };
                        if let Ok(text) = serde_json::to_string(&resume) {
                            let _ = write.send(WsMessage::Text(text.into())).await;
                        }
                    }

                    has_connected_once = true;
                    attempt = 0;
                    emit_status(&app, "connected", false, None);

                    loop {
                        tokio::select! {
                            _ = shutdown_rx.changed() => {
                                if *shutdown_rx.borrow() {
                                    let _ = write.send(WsMessage::Close(None)).await;
                                    emit_status(&app, "disconnected", false, None);
                                    return;
                                }
                            }
                            _ = heartbeat_timer.tick() => {
                                if awaiting_ack {
                                    tracing::warn!("gateway heartbeat ACK timed out; reconnecting");
                                    let _ = write.send(WsMessage::Close(None)).await;
                                    break;
                                }
                                let hb = GatewayClientFrame::Heartbeat {
                                    d: if last_seq > 0 { Some(last_seq) } else { None },
                                };
                                if let Ok(text) = serde_json::to_string(&hb) {
                                    if write.send(WsMessage::Text(text.into())).await.is_err() {
                                        break;
                                    }
                                    awaiting_ack = true;
                                }
                            }
                            maybe_out = outbound_rx.recv() => {
                                if let Some(out_frame) = maybe_out
                                    && let Ok(text) = serde_json::to_string(&out_frame)
                                    && write.send(WsMessage::Text(text.into())).await.is_err()
                                {
                                    break;
                                }
                            }
                            maybe_msg = read.next() => {
                                match maybe_msg {
                                    Some(Ok(WsMessage::Text(text))) => {
                                        if let Ok(frame) = serde_json::from_str::<GatewayServerFrame>(&text) {
                                            match frame {
                                                GatewayServerFrame::Hello { d } => {
                                                    heartbeat_interval_ms = d.heartbeat_interval_ms.max(5_000);
                                                    heartbeat_timer = tokio::time::interval(Duration::from_millis(heartbeat_interval_ms));
                                                    heartbeat_timer.tick().await;
                                                    awaiting_ack = false;
                                                }
                                                GatewayServerFrame::HeartbeatAck => {
                                                    awaiting_ack = false;
                                                }
                                                GatewayServerFrame::Dispatch { seq, event } => {
                                                    awaiting_ack = false;
                                                    last_seq = last_seq.max(seq);
                                                    dispatch_voice_event(&app, &event, &handle_for_loop);
                                                    let _ = app.emit("vox://gateway-event", event);
                                                }
                                                GatewayServerFrame::InvalidSession { d } => {
                                                    last_seq = 0;
                                                    emit_status(&app, "connected", d.resync_required, Some(d.reason));
                                                }
                                            }
                                        }
                                    }
                                    Some(Ok(WsMessage::Close(_))) | None | Some(Err(_)) => {
                                        break;
                                    }
                                    Some(Ok(_)) => {}
                                }
                            }
                        }
                    }
                }
                Err(err) => {
                    let is_unauthorized = matches!(
                        &err,
                        tokio_tungstenite::tungstenite::Error::Http(resp)
                            if resp.status().as_u16() == 401
                    );
                    if is_unauthorized
                        && let Some(refreshed) = try_refresh_gateway_token(&app, &server_url).await
                    {
                        current_token = refreshed;
                    }
                    tracing::warn!(?err, "gateway connection failed");
                }
            }

            if *shutdown_rx.borrow() {
                emit_status(&app, "disconnected", false, None);
                break;
            }

            emit_status(&app, "reconnecting", false, None);
            let jitter = f64::from(vox_protocol::new_id().as_bytes()[0]) / 255.0;
            let delay_ms = compute_reconnect_backoff_ms(attempt, jitter);
            tokio::select! {
                _ = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        emit_status(&app, "disconnected", false, None);
                        break;
                    }
                }
                _ = tokio::time::sleep(Duration::from_millis(delay_ms)) => {}
            }
            attempt = attempt.saturating_add(1);
        }
    });

    Ok(GatewayHandle {
        shutdown_tx,
        outbound_tx,
    })
}

fn dispatch_voice_event(app: &AppHandle, event: &GatewayServerEvent, handle: &GatewayHandle) {
    let app = app.clone();
    let gw = handle.clone();
    match event {
        GatewayServerEvent::CallAccepted { call, .. } => {
            let call = (**call).clone();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<DesktopState>();
                let my_id = state.session.read().await.as_ref().map(|s| s.user.id);
                if let Some(uid) = my_id {
                    let _ = state
                        .media
                        .sync_call_session(app.clone(), &call, uid, Some(gw))
                        .await;
                }
            });
        }
        GatewayServerEvent::CallOffer {
            call_id,
            from_user_id,
            sdp,
        } => {
            let call_id = *call_id;
            let from_user_id = *from_user_id;
            let sdp = sdp.clone();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<DesktopState>();
                let _ = state
                    .media
                    .handle_offer(call_id, from_user_id, sdp, Some(gw))
                    .await;
            });
        }
        GatewayServerEvent::CallAnswer {
            call_id,
            from_user_id,
            sdp,
        } => {
            let call_id = *call_id;
            let from_user_id = *from_user_id;
            let sdp = sdp.clone();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<DesktopState>();
                let _ = state.media.handle_answer(call_id, from_user_id, sdp).await;
            });
        }
        GatewayServerEvent::CallIceCandidate {
            call_id,
            from_user_id,
            candidate,
            sdp_mid,
            sdp_mline_index,
        } => {
            let call_id = *call_id;
            let from_user_id = *from_user_id;
            let candidate = candidate.clone();
            let sdp_mid = sdp_mid.clone();
            let sdp_mline_index = *sdp_mline_index;
            tauri::async_runtime::spawn(async move {
                let state = app.state::<DesktopState>();
                let _ = state
                    .media
                    .handle_ice_candidate(
                        call_id,
                        from_user_id,
                        candidate,
                        sdp_mid,
                        sdp_mline_index,
                    )
                    .await;
            });
        }
        GatewayServerEvent::CallEnded { .. } | GatewayServerEvent::CallUpgradeRequired { .. } => {
            tauri::async_runtime::spawn(async move {
                let state = app.state::<DesktopState>();
                state.media.stop_all().await;
            });
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_exponential_backoff_with_jitter_and_cap() {
        assert_eq!(compute_reconnect_backoff_ms(0, 0.5), 1_000);
        assert_eq!(compute_reconnect_backoff_ms(0, 0.0), 750);
        assert_eq!(compute_reconnect_backoff_ms(0, 1.0), 1_250);
        assert_eq!(compute_reconnect_backoff_ms(3, 0.5), 8_000);
        assert_eq!(compute_reconnect_backoff_ms(10, 0.5), 30_000);
        assert_eq!(compute_reconnect_backoff_ms(10, 1.0), 37_500);
    }

    #[test]
    fn builds_ws_url_for_http_and_https() {
        assert_eq!(
            build_ws_url("https://vox.example.com/").unwrap(),
            "wss://vox.example.com/ws/v1"
        );
        assert_eq!(
            build_ws_url("http://127.0.0.1:8080").unwrap(),
            "ws://127.0.0.1:8080/ws/v1"
        );
        assert!(build_ws_url("ftp://example.com").is_err());
    }
}
