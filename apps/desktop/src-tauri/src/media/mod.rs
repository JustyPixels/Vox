pub mod app_audio;
pub mod audio;
pub mod codec;
pub mod dsp;
pub mod p2p;
pub mod screen_capture;
pub mod wgc_capture;

use std::{
    collections::VecDeque,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
};

use tauri::AppHandle;
use tokio::sync::{Mutex as AsyncMutex, RwLock};
use uuid::Uuid;
use vox_protocol::{
    AudioDeviceListDto, CallSessionDto, IceServerDto, VoiceDiagnosticsDto, VoiceSettingsDto,
};

use crate::{
    gateway_client::GatewayHandle,
    media::{
        audio::{AudioEngineHandle, AudioPipelineConfig, list_audio_devices, start_audio_pipeline},
        p2p::P2pCallManager,
    },
};

pub struct NativeMediaEngine {
    pub settings: Arc<RwLock<VoiceSettingsDto>>,
    pub muted: Arc<AtomicBool>,
    pub deafened: Arc<AtomicBool>,
    pub ptt_active: Arc<AtomicBool>,
    loopback_handle: AsyncMutex<Option<AudioEngineHandle>>,
    ice_servers: RwLock<Vec<IceServerDto>>,
    p2p: P2pCallManager,
}

impl Default for NativeMediaEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl NativeMediaEngine {
    #[must_use]
    pub fn new() -> Self {
        Self {
            settings: Arc::new(RwLock::new(VoiceSettingsDto::default())),
            muted: Arc::new(AtomicBool::new(false)),
            deafened: Arc::new(AtomicBool::new(false)),
            ptt_active: Arc::new(AtomicBool::new(false)),
            loopback_handle: AsyncMutex::new(None),
            ice_servers: RwLock::new(Vec::new()),
            p2p: P2pCallManager::new(),
        }
    }

    #[must_use]
    pub fn list_devices(&self) -> AudioDeviceListDto {
        list_audio_devices()
    }

    pub async fn get_settings(&self) -> VoiceSettingsDto {
        self.settings.read().await.clone()
    }

    pub async fn update_settings(&self, next: VoiceSettingsDto) -> VoiceSettingsDto {
        *self.settings.write().await = next.clone();
        next
    }

    pub async fn set_ice_servers(&self, servers: Vec<IceServerDto>) {
        *self.ice_servers.write().await = servers;
    }

    pub async fn start_audio_test(&self, app: AppHandle) -> Result<(), String> {
        self.stop_audio_test().await;
        let settings_snapshot = self.settings.read().await.clone();
        let handle = start_audio_pipeline(AudioPipelineConfig {
            app: Some(app),
            settings: Arc::clone(&self.settings),
            settings_snapshot,
            muted: Arc::clone(&self.muted),
            deafened: Arc::clone(&self.deafened),
            ptt_active: Arc::clone(&self.ptt_active),
            loopback_enabled: true,
            playback_buffer: Arc::new(Mutex::new(VecDeque::with_capacity(48_000))),
            output_sample_rate: Arc::new(AtomicU32::new(48_000)),
            outbound_pcmu_tx: None,
        })?;
        *self.loopback_handle.lock().await = Some(handle);
        Ok(())
    }

    pub async fn stop_audio_test(&self) {
        if let Some(handle) = self.loopback_handle.lock().await.take() {
            handle.stop();
        }
    }

    pub fn set_muted(&self, muted: bool) {
        self.muted.store(muted, Ordering::SeqCst);
    }

    pub fn set_deafened(&self, deafened: bool) {
        self.deafened.store(deafened, Ordering::SeqCst);
    }

    pub fn set_ptt_active(&self, active: bool) {
        self.ptt_active.store(active, Ordering::SeqCst);
    }

    pub async fn sync_call_session(
        &self,
        app: AppHandle,
        call: &CallSessionDto,
        my_user_id: Uuid,
        gateway: Option<GatewayHandle>,
    ) -> Result<(), String> {
        let servers = self.ice_servers.read().await.clone();
        self.p2p
            .start_or_update_call(
                Some(app),
                call,
                my_user_id,
                servers,
                Arc::clone(&self.settings),
                Arc::clone(&self.muted),
                Arc::clone(&self.deafened),
                Arc::clone(&self.ptt_active),
                gateway,
            )
            .await
    }

    pub async fn handle_offer(
        &self,
        call_id: Uuid,
        from_user_id: Uuid,
        sdp: String,
        gateway: Option<GatewayHandle>,
    ) -> Result<(), String> {
        let servers = self.ice_servers.read().await.clone();
        self.p2p
            .handle_offer(call_id, from_user_id, sdp, servers, gateway)
            .await
    }

    pub async fn handle_answer(
        &self,
        call_id: Uuid,
        from_user_id: Uuid,
        sdp: String,
    ) -> Result<(), String> {
        self.p2p.handle_answer(call_id, from_user_id, sdp).await
    }

    pub async fn handle_ice_candidate(
        &self,
        call_id: Uuid,
        from_user_id: Uuid,
        candidate: String,
        sdp_mid: Option<String>,
        sdp_mline_index: Option<u16>,
    ) -> Result<(), String> {
        self.p2p
            .handle_ice_candidate(call_id, from_user_id, candidate, sdp_mid, sdp_mline_index)
            .await
    }

    pub async fn get_diagnostics(&self) -> VoiceDiagnosticsDto {
        self.p2p.get_diagnostics().await
    }

    pub async fn stop_all(&self) {
        self.stop_audio_test().await;
        self.p2p.stop_call().await;
    }
}
