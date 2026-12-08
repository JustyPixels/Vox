use std::sync::{Arc, atomic::AtomicBool};

#[cfg(target_os = "windows")]
pub fn start_loopback_audio(
    target_pid: Option<u32>,
    stop: Arc<AtomicBool>,
    mut on_chunk: Box<dyn FnMut(Vec<u8>) + Send>,
) -> Result<(), String> {
    std::thread::Builder::new()
        .name(String::from("vox-wasapi-loopback"))
        .spawn(move || {
            if let Err(err) = run_windows_loopback(target_pid, &stop, &mut on_chunk) {
                tracing::warn!(%err, ?target_pid, "WASAPI loopback capture stopped");
            }
        })
        .map_err(|e| format!("Failed to spawn audio loopback thread: {e}"))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn start_loopback_audio(
    _target_pid: Option<u32>,
    _stop: Arc<AtomicBool>,
    _on_chunk: Box<dyn FnMut(Vec<u8>) + Send>,
) -> Result<(), String> {
    Err(String::from("Native WASAPI loopback is Windows-only."))
}

#[cfg(target_os = "windows")]
mod win_impl {
    use std::{
        mem::size_of,
        sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
        },
        time::Duration,
    };

    use windows::Win32::{
        Media::Audio::{
            AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
            AUDCLNT_STREAMFLAGS_LOOPBACK, AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
            AUDIOCLIENT_ACTIVATION_PARAMS, AUDIOCLIENT_ACTIVATION_PARAMS_0,
            AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS,
            ActivateAudioInterfaceAsync, IActivateAudioInterfaceAsyncOperation,
            IActivateAudioInterfaceCompletionHandler,
            IActivateAudioInterfaceCompletionHandler_Impl, IAudioCaptureClient, IAudioClient,
            IMMDeviceEnumerator, MMDeviceEnumerator,
            PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
            PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
            VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, WAVEFORMATEX, eConsole, eRender,
        },
        Media::Multimedia::WAVE_FORMAT_IEEE_FLOAT,
        System::{
            Com::{
                BLOB, CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
                CoUninitialize, StructuredStorage::PROPVARIANT,
            },
            Threading::{CreateEventW, INFINITE, SetEvent, WaitForSingleObject},
            Variant::VT_BLOB,
        },
    };
    use windows_core::{HRESULT, IUnknown, Interface, implement};

    #[implement(IActivateAudioInterfaceCompletionHandler)]
    struct ActivationHandler {
        event: windows::Win32::Foundation::HANDLE,
    }

    impl IActivateAudioInterfaceCompletionHandler_Impl for ActivationHandler_Impl {
        fn ActivateCompleted(
            &self,
            _activateoperation: windows_core::Ref<'_, IActivateAudioInterfaceAsyncOperation>,
        ) -> windows_core::Result<()> {
            unsafe {
                let _ = SetEvent(self.event);
            }
            Ok(())
        }
    }

    struct ComGuard;
    impl Drop for ComGuard {
        fn drop(&mut self) {
            unsafe {
                CoUninitialize();
            }
        }
    }

    pub fn run_windows_loopback(
        target_pid: Option<u32>,
        stop: &Arc<AtomicBool>,
        on_chunk: &mut Box<dyn FnMut(Vec<u8>) + Send>,
    ) -> Result<(), String> {
        unsafe {
            let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
            if hr.is_err() {
                return Err(format!("CoInitializeEx failed: {hr:?}"));
            }
        }
        let _com = ComGuard;

        // Try Windows 10/11 Process Loopback first (supports per-app isolation AND excluding Vox from system audio)
        let client = match activate_process_loopback(target_pid) {
            Ok(c) => c,
            Err(err) => {
                if target_pid.is_some() {
                    return Err(format!("Per-app audio capture failed: {err}"));
                }
                activate_default_render_loopback()?
            }
        };

        unsafe {
            let wfx = WAVEFORMATEX {
                wFormatTag: WAVE_FORMAT_IEEE_FLOAT as u16,
                nChannels: 2,
                nSamplesPerSec: 48_000,
                nAvgBytesPerSec: 48_000 * 2 * 4,
                nBlockAlign: 8,
                wBitsPerSample: 32,
                cbSize: 0,
            };

            let flags = AUDCLNT_STREAMFLAGS_LOOPBACK
                | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
                | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
            let buffer_duration = 1_000_000_i64; // 100ms in 100ns units

            client
                .Initialize(
                    AUDCLNT_SHAREMODE_SHARED,
                    flags,
                    buffer_duration,
                    0,
                    &wfx,
                    None,
                )
                .map_err(|e| format!("IAudioClient::Initialize failed: {e}"))?;

            let capture: IAudioCaptureClient = client
                .GetService()
                .map_err(|e| format!("GetService(IAudioCaptureClient) failed: {e}"))?;

            client
                .Start()
                .map_err(|e| format!("IAudioClient::Start failed: {e}"))?;

            let mut silence_chunk = vec![0u8; 480 * 2 * 4]; // 10ms silence keepalive if app is idle
            let mut ticks_without_data = 0u32;

            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(10));
                let mut packet_len = capture.GetNextPacketSize().unwrap_or(0);
                let mut got_audio = false;

                while packet_len > 0 && !stop.load(Ordering::Relaxed) {
                    let mut data_ptr: *mut u8 = std::ptr::null_mut();
                    let mut num_frames = 0u32;
                    let mut buf_flags = 0u32;
                    if capture
                        .GetBuffer(&mut data_ptr, &mut num_frames, &mut buf_flags, None, None)
                        .is_err()
                    {
                        break;
                    }

                    if num_frames > 0 && !data_ptr.is_null() {
                        let byte_len = (num_frames as usize) * 8;
                        let is_silent = (buf_flags & 0x2) != 0; // AUDCLNT_BUFFERFLAGS_SILENT
                        if is_silent {
                            on_chunk(vec![0u8; byte_len]);
                        } else {
                            let slice = std::slice::from_raw_parts(data_ptr, byte_len);
                            on_chunk(slice.to_vec());
                        }
                        got_audio = true;
                    }

                    let _ = capture.ReleaseBuffer(num_frames);
                    packet_len = capture.GetNextPacketSize().unwrap_or(0);
                }

                if got_audio {
                    ticks_without_data = 0;
                } else {
                    ticks_without_data += 1;
                    if ticks_without_data >= 5 {
                        ticks_without_data = 0;
                        silence_chunk.fill(0);
                        on_chunk(silence_chunk.clone());
                    }
                }
            }

            let _ = client.Stop();
        }

        Ok(())
    }

    fn activate_process_loopback(target_pid: Option<u32>) -> Result<IAudioClient, String> {
        unsafe {
            let (pid, mode) = match target_pid {
                Some(p) => (p, PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE),
                None => (
                    std::process::id(),
                    PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
                ),
            };

            let mut params = AUDIOCLIENT_ACTIVATION_PARAMS {
                ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
                Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
                    ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                        TargetProcessId: pid,
                        ProcessLoopbackMode: mode,
                    },
                },
            };

            let mut propvar: PROPVARIANT = std::mem::zeroed();
            (*propvar.Anonymous.Anonymous).vt = VT_BLOB;
            (*propvar.Anonymous.Anonymous).Anonymous.blob = BLOB {
                cbSize: size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
                pBlobData: (&mut params as *mut AUDIOCLIENT_ACTIVATION_PARAMS).cast::<u8>(),
            };

            let event = CreateEventW(None, false, false, None)
                .map_err(|e| format!("CreateEventW failed: {e}"))?;
            let handler: IActivateAudioInterfaceCompletionHandler =
                ActivationHandler { event }.into();

            let op = ActivateAudioInterfaceAsync(
                VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
                &IAudioClient::IID,
                Some(&propvar),
                &handler,
            )
            .map_err(|e| format!("ActivateAudioInterfaceAsync failed: {e}"))?;

            WaitForSingleObject(event, INFINITE);
            let _ = windows::Win32::Foundation::CloseHandle(event);

            let mut activate_hr = HRESULT(0);
            let mut activated: Option<IUnknown> = None;
            op.GetActivateResult(&mut activate_hr, &mut activated)
                .map_err(|e| format!("GetActivateResult failed: {e}"))?;
            activate_hr
                .ok()
                .map_err(|e| format!("Process loopback activation rejected: {e}"))?;

            let unk = activated.ok_or_else(|| String::from("No IAudioClient returned"))?;
            unk.cast::<IAudioClient>()
                .map_err(|e| format!("Cast to IAudioClient failed: {e}"))
        }
    }

    fn activate_default_render_loopback() -> Result<IAudioClient, String> {
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("CoCreateInstance(MMDeviceEnumerator) failed: {e}"))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|e| format!("GetDefaultAudioEndpoint failed: {e}"))?;
            device
                .Activate::<IAudioClient>(CLSCTX_ALL, None)
                .map_err(|e| format!("IMMDevice::Activate(IAudioClient) failed: {e}"))
        }
    }
}

#[cfg(target_os = "windows")]
use win_impl::run_windows_loopback;
