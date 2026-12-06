use std::{
    collections::{HashMap, VecDeque},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex as AsyncMutex, RwLock, mpsc};
use uuid::Uuid;
use vox_protocol::{
    CallIceCandidateData, CallSdpData, CallSessionDto, GatewayClientFrame, IceServerDto,
    VoiceDiagnosticsDto, VoiceSettingsDto,
};
use webrtc::{
    api::{
        APIBuilder,
        media_engine::{MIME_TYPE_PCMU, MediaEngine},
    },
    ice_transport::{ice_candidate::RTCIceCandidateInit, ice_server::RTCIceServer},
    media::Sample,
    peer_connection::{
        RTCPeerConnection, configuration::RTCConfiguration,
        policy::ice_transport_policy::RTCIceTransportPolicy,
        sdp::session_description::RTCSessionDescription,
    },
    rtp_transceiver::rtp_codec::RTCRtpCodecCapability,
    stats::StatsReportType,
    track::track_local::{TrackLocal, track_local_static_sample::TrackLocalStaticSample},
};

use crate::{
    gateway_client::GatewayHandle,
    media::{
        audio::{AudioEngineHandle, AudioPipelineConfig, start_audio_pipeline},
        codec::{decode_pcmu, resample_mono},
    },
};

struct PeerEntry {
    pc: Arc<RTCPeerConnection>,
    local_track: Arc<TrackLocalStaticSample>,
}

pub struct P2pCallManager {
    active_call: AsyncMutex<Option<ActiveP2pCall>>,
}

struct ActiveP2pCall {
    call_id: Uuid,
    relay_only: bool,
    peers: Arc<AsyncMutex<HashMap<Uuid, PeerEntry>>>,
    audio_handle: Option<AudioEngineHandle>,
    outbound_stop: Arc<AtomicBool>,
    playback_buffer: Arc<Mutex<VecDeque<f32>>>,
}

impl Default for P2pCallManager {
    fn default() -> Self {
        Self {
            active_call: AsyncMutex::new(None),
        }
    }
}

impl P2pCallManager {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn start_or_update_call(
        &self,
        app: Option<AppHandle>,
        call: &CallSessionDto,
        my_user_id: Uuid,
        ice_servers: Vec<IceServerDto>,
        settings: Arc<RwLock<VoiceSettingsDto>>,
        muted: Arc<AtomicBool>,
        deafened: Arc<AtomicBool>,
        ptt_active: Arc<AtomicBool>,
        gateway: Option<GatewayHandle>,
    ) -> Result<(), String> {
        let relay_only = settings.read().await.hide_ip_relay_only;
        let mut guard = self.active_call.lock().await;

        if let Some(existing) = guard.as_ref()
            && existing.call_id != call.call_id
        {
            return Err(String::from("Already in another active call."));
        }

        if guard.is_none() {
            let playback_buffer = Arc::new(Mutex::new(VecDeque::with_capacity(48_000)));
            let (pcmu_tx, mut pcmu_rx) = mpsc::channel::<Vec<u8>>(64);
            let peers = Arc::new(AsyncMutex::new(HashMap::<Uuid, PeerEntry>::new()));
            let outbound_stop = Arc::new(AtomicBool::new(false));

            let audio_handle = start_audio_pipeline(AudioPipelineConfig {
                app: app.clone(),
                settings: Arc::clone(&settings),
                muted: Arc::clone(&muted),
                deafened: Arc::clone(&deafened),
                ptt_active: Arc::clone(&ptt_active),
                loopback_enabled: false,
                playback_buffer: Arc::clone(&playback_buffer),
                outbound_pcmu_tx: Some(pcmu_tx),
            })
            .ok();

            let peers_for_send = Arc::clone(&peers);
            let stop_for_send = Arc::clone(&outbound_stop);
            tauri::async_runtime::spawn(async move {
                while !stop_for_send.load(Ordering::Relaxed) {
                    let Some(frame) = pcmu_rx.recv().await else {
                        break;
                    };
                    let tracks: Vec<Arc<TrackLocalStaticSample>> = {
                        let map = peers_for_send.lock().await;
                        map.values().map(|p| Arc::clone(&p.local_track)).collect()
                    };
                    let sample = Sample {
                        data: frame.into(),
                        duration: Duration::from_millis(20),
                        ..Default::default()
                    };
                    for track in tracks {
                        let _ = track.write_sample(&sample).await;
                    }
                }
            });

            // 1Hz diagnostics emitter
            if let Some(app_handle) = app.clone() {
                let call_id = call.call_id;
                let peers_for_stats = Arc::clone(&peers);
                let stop_for_stats = Arc::clone(&outbound_stop);
                tauri::async_runtime::spawn(async move {
                    let mut interval = tokio::time::interval(Duration::from_secs(1));
                    while !stop_for_stats.load(Ordering::Relaxed) {
                        interval.tick().await;
                        let first_peer: Option<(Uuid, Arc<RTCPeerConnection>)> = {
                            let map = peers_for_stats.lock().await;
                            map.iter().next().map(|(id, e)| (*id, Arc::clone(&e.pc)))
                        };
                        if let Some((peer_id, pc)) = first_peer {
                            let diag = collect_diagnostics(call_id, peer_id, &pc, relay_only).await;
                            let _ = app_handle.emit("vox://voice-diagnostics", diag);
                        }
                    }
                });
            }

            *guard = Some(ActiveP2pCall {
                call_id: call.call_id,
                relay_only,
                peers,
                audio_handle,
                outbound_stop,
                playback_buffer,
            });
        }

        let Some(active) = guard.as_ref() else {
            return Ok(());
        };

        for participant in &call.participants {
            if participant.user_id == my_user_id {
                continue;
            }
            let already = active.peers.lock().await.contains_key(&participant.user_id);
            if already {
                continue;
            }

            let entry = create_peer_connection(
                call.call_id,
                participant.user_id,
                &ice_servers,
                active.relay_only,
                Arc::clone(&active.playback_buffer),
                gateway.clone(),
            )
            .await?;

            // Deterministic offerer rule: smaller UUID initiates the SDP offer.
            let should_offer = my_user_id < participant.user_id;
            let pc_clone = Arc::clone(&entry.pc);
            active.peers.lock().await.insert(participant.user_id, entry);

            if should_offer && let Some(ref gw) = gateway {
                let offer = pc_clone
                    .create_offer(None)
                    .await
                    .map_err(|e| format!("create_offer failed: {e}"))?;
                let sdp = offer.sdp.clone();
                pc_clone
                    .set_local_description(offer)
                    .await
                    .map_err(|e| format!("set_local_description failed: {e}"))?;
                let _ = gw
                    .send(GatewayClientFrame::CallOffer {
                        d: CallSdpData {
                            call_id: call.call_id,
                            target_user_id: participant.user_id,
                            sdp,
                        },
                    })
                    .await;
            }
        }

        Ok(())
    }

    pub async fn handle_offer(
        &self,
        call_id: Uuid,
        from_user_id: Uuid,
        sdp: String,
        ice_servers: Vec<IceServerDto>,
        gateway: Option<GatewayHandle>,
    ) -> Result<(), String> {
        let (peers, relay_only, playback_buffer) = {
            let guard = self.active_call.lock().await;
            let Some(active) = guard.as_ref().filter(|c| c.call_id == call_id) else {
                return Ok(());
            };
            (
                Arc::clone(&active.peers),
                active.relay_only,
                Arc::clone(&active.playback_buffer),
            )
        };

        let existing = peers
            .lock()
            .await
            .get(&from_user_id)
            .map(|e| Arc::clone(&e.pc));
        let pc = if let Some(pc) = existing {
            pc
        } else {
            let entry = create_peer_connection(
                call_id,
                from_user_id,
                &ice_servers,
                relay_only,
                playback_buffer,
                gateway.clone(),
            )
            .await?;
            let pc = Arc::clone(&entry.pc);
            peers.lock().await.insert(from_user_id, entry);
            pc
        };

        let desc = RTCSessionDescription::offer(sdp).map_err(|e| format!("bad offer SDP: {e}"))?;
        pc.set_remote_description(desc)
            .await
            .map_err(|e| format!("set_remote_description offer failed: {e}"))?;
        let answer = pc
            .create_answer(None)
            .await
            .map_err(|e| format!("create_answer failed: {e}"))?;
        let answer_sdp = answer.sdp.clone();
        pc.set_local_description(answer)
            .await
            .map_err(|e| format!("set_local_description answer failed: {e}"))?;

        if let Some(gw) = gateway {
            let _ = gw
                .send(GatewayClientFrame::CallAnswer {
                    d: CallSdpData {
                        call_id,
                        target_user_id: from_user_id,
                        sdp: answer_sdp,
                    },
                })
                .await;
        }
        Ok(())
    }

    pub async fn handle_answer(
        &self,
        call_id: Uuid,
        from_user_id: Uuid,
        sdp: String,
    ) -> Result<(), String> {
        let pc = {
            let guard = self.active_call.lock().await;
            let Some(active) = guard.as_ref().filter(|c| c.call_id == call_id) else {
                return Ok(());
            };
            let map = active.peers.lock().await;
            map.get(&from_user_id).map(|e| Arc::clone(&e.pc))
        };
        if let Some(pc) = pc {
            let desc =
                RTCSessionDescription::answer(sdp).map_err(|e| format!("bad answer SDP: {e}"))?;
            pc.set_remote_description(desc)
                .await
                .map_err(|e| format!("set_remote_description answer failed: {e}"))?;
        }
        Ok(())
    }

    pub async fn handle_ice_candidate(
        &self,
        call_id: Uuid,
        from_user_id: Uuid,
        candidate: String,
        sdp_mid: Option<String>,
        sdp_mline_index: Option<u16>,
    ) -> Result<(), String> {
        let pc = {
            let guard = self.active_call.lock().await;
            let Some(active) = guard.as_ref().filter(|c| c.call_id == call_id) else {
                return Ok(());
            };
            let map = active.peers.lock().await;
            map.get(&from_user_id).map(|e| Arc::clone(&e.pc))
        };
        if let Some(pc) = pc {
            let init = RTCIceCandidateInit {
                candidate,
                sdp_mid,
                sdp_mline_index,
                username_fragment: None,
            };
            let _ = pc.add_ice_candidate(init).await;
        }
        Ok(())
    }

    pub async fn get_diagnostics(&self) -> VoiceDiagnosticsDto {
        let guard = self.active_call.lock().await;
        let Some(active) = guard.as_ref() else {
            return VoiceDiagnosticsDto::default();
        };
        let first_peer = {
            let map = active.peers.lock().await;
            map.iter().next().map(|(id, e)| (*id, Arc::clone(&e.pc)))
        };
        match first_peer {
            Some((peer_id, pc)) => {
                collect_diagnostics(active.call_id, peer_id, &pc, active.relay_only).await
            }
            None => VoiceDiagnosticsDto {
                call_id: Some(active.call_id),
                relay_only: active.relay_only,
                ..VoiceDiagnosticsDto::default()
            },
        }
    }

    pub async fn stop_call(&self) {
        let taken = self.active_call.lock().await.take();
        if let Some(mut active) = taken {
            active.outbound_stop.store(true, Ordering::SeqCst);
            if let Some(handle) = active.audio_handle.take() {
                handle.stop();
            }
            let peers: Vec<Arc<RTCPeerConnection>> = {
                let map = active.peers.lock().await;
                map.values().map(|e| Arc::clone(&e.pc)).collect()
            };
            for pc in peers {
                let _ = pc.close().await;
            }
        }
    }
}

async fn create_peer_connection(
    call_id: Uuid,
    peer_user_id: Uuid,
    ice_servers: &[IceServerDto],
    relay_only: bool,
    playback_buffer: Arc<Mutex<VecDeque<f32>>>,
    gateway: Option<GatewayHandle>,
) -> Result<PeerEntry, String> {
    let mut media_engine = MediaEngine::default();
    media_engine
        .register_default_codecs()
        .map_err(|e| format!("register_default_codecs failed: {e}"))?;
    let api = APIBuilder::new().with_media_engine(media_engine).build();

    let rtc_ice_servers: Vec<RTCIceServer> = ice_servers
        .iter()
        .map(|s| RTCIceServer {
            urls: s.urls.clone(),
            username: s.username.clone().unwrap_or_default(),
            credential: s.credential.clone().unwrap_or_default(),
        })
        .collect();

    let config = RTCConfiguration {
        ice_servers: rtc_ice_servers,
        ice_transport_policy: if relay_only {
            RTCIceTransportPolicy::Relay
        } else {
            RTCIceTransportPolicy::All
        },
        ..Default::default()
    };

    let pc = Arc::new(
        api.new_peer_connection(config)
            .await
            .map_err(|e| format!("new_peer_connection failed: {e}"))?,
    );

    let local_track = Arc::new(TrackLocalStaticSample::new(
        RTCRtpCodecCapability {
            mime_type: MIME_TYPE_PCMU.to_owned(),
            clock_rate: 8000,
            channels: 1,
            sdp_fmtp_line: String::new(),
            rtcp_feedback: Vec::new(),
        },
        String::from("audio"),
        String::from("vox-audio"),
    ));

    pc.add_track(Arc::clone(&local_track) as Arc<dyn TrackLocal + Send + Sync>)
        .await
        .map_err(|e| format!("add_track failed: {e}"))?;

    if let Some(gw) = gateway {
        pc.on_ice_candidate(Box::new(move |cand| {
            let gw = gw.clone();
            Box::pin(async move {
                if let Some(c) = cand
                    && let Ok(json) = c.to_json()
                {
                    let _ = gw
                        .send(GatewayClientFrame::CallIceCandidate {
                            d: CallIceCandidateData {
                                call_id,
                                target_user_id: peer_user_id,
                                candidate: json.candidate,
                                sdp_mid: json.sdp_mid,
                                sdp_mline_index: json.sdp_mline_index,
                            },
                        })
                        .await;
                }
            })
        }));
    }

    pc.on_track(Box::new(move |track, _receiver, _transceiver| {
        let playback = Arc::clone(&playback_buffer);
        Box::pin(async move {
            while let Ok((rtp_pkt, _)) = track.read_rtp().await {
                let pcm_8k = decode_pcmu(rtp_pkt.payload.as_ref());
                let pcm_48k = resample_mono(&pcm_8k, 8_000, 48_000);
                let mut buf = match playback.lock() {
                    Ok(g) => g,
                    Err(p) => p.into_inner(),
                };
                for s in pcm_48k {
                    if buf.len() >= 48_000 / 2 {
                        buf.pop_front();
                    }
                    buf.push_back(s);
                }
            }
        })
    }));

    Ok(PeerEntry { pc, local_track })
}

async fn collect_diagnostics(
    call_id: Uuid,
    peer_user_id: Uuid,
    pc: &RTCPeerConnection,
    relay_only: bool,
) -> VoiceDiagnosticsDto {
    let report = pc.get_stats().await;
    let mut candidate_type = String::from("none");
    let mut rtt_ms: Option<f64> = None;
    let mut packets_sent: u64 = 0;
    let mut packets_received: u64 = 0;
    let packets_lost: i64 = 0;

    for stat in report.reports.values() {
        match stat {
            StatsReportType::CandidatePair(pair) if pair.nominated => {
                rtt_ms = Some(pair.current_round_trip_time * 1000.0);
                if let Some(StatsReportType::LocalCandidate(local)) =
                    report.reports.get(&pair.local_candidate_id)
                {
                    candidate_type = format!("{:?}", local.candidate_type).to_ascii_lowercase();
                }
            }
            StatsReportType::OutboundRTP(out) => {
                packets_sent += out.packets_sent;
            }
            StatsReportType::InboundRTP(inp) => {
                packets_received += inp.packets_received;
            }
            _ => {}
        }
    }

    VoiceDiagnosticsDto {
        call_id: Some(call_id),
        peer_user_id: Some(peer_user_id),
        connection_state: format!("{:?}", pc.connection_state()).to_ascii_lowercase(),
        ice_connection_state: format!("{:?}", pc.ice_connection_state()).to_ascii_lowercase(),
        candidate_type,
        rtt_ms,
        packets_sent,
        packets_received,
        packets_lost,
        codec: String::from("PCMU/8000"),
        relay_only,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn webrtc_p2p_local_offer_answer_negotiation() {
        let mut me1 = MediaEngine::default();
        me1.register_default_codecs().expect("codecs1");
        let api1 = APIBuilder::new().with_media_engine(me1).build();
        let pc1 = api1
            .new_peer_connection(RTCConfiguration::default())
            .await
            .expect("pc1");

        let mut me2 = MediaEngine::default();
        me2.register_default_codecs().expect("codecs2");
        let api2 = APIBuilder::new().with_media_engine(me2).build();
        let pc2 = api2
            .new_peer_connection(RTCConfiguration::default())
            .await
            .expect("pc2");

        let track1 = Arc::new(TrackLocalStaticSample::new(
            RTCRtpCodecCapability {
                mime_type: MIME_TYPE_PCMU.to_owned(),
                clock_rate: 8000,
                channels: 1,
                ..Default::default()
            },
            String::from("audio"),
            String::from("test-stream"),
        ));
        pc1.add_track(track1 as Arc<dyn TrackLocal + Send + Sync>)
            .await
            .expect("add track");

        let offer = pc1.create_offer(None).await.expect("offer");
        pc1.set_local_description(offer.clone())
            .await
            .expect("set local offer");
        pc2.set_remote_description(offer)
            .await
            .expect("set remote offer");

        let answer = pc2.create_answer(None).await.expect("answer");
        pc2.set_local_description(answer.clone())
            .await
            .expect("set local answer");
        pc1.set_remote_description(answer)
            .await
            .expect("set remote answer");

        assert!(pc1.remote_description().await.is_some());
        assert!(pc2.remote_description().await.is_some());

        let _ = pc1.close().await;
        let _ = pc2.close().await;
    }
}
