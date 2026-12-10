use std::sync::{Arc, atomic::AtomicBool};

use tauri::ipc::{Channel, InvokeResponseBody};

#[derive(Debug, Clone, Copy)]
pub enum WgcTarget {
    Monitor(isize),
    Window(isize),
}

#[cfg(not(target_os = "windows"))]
pub fn run_wgc_capture(
    _target: WgcTarget,
    _target_w: u32,
    _target_h: u32,
    _fps: u32,
    _stop: Arc<AtomicBool>,
    _video_channel: &Channel<InvokeResponseBody>,
) -> Result<(), String> {
    Err(String::from(
        "Windows Graphics Capture is only available on Windows.",
    ))
}

#[cfg(target_os = "windows")]
pub fn run_wgc_capture(
    target: WgcTarget,
    target_w: u32,
    target_h: u32,
    fps: u32,
    stop: Arc<AtomicBool>,
    video_channel: &Channel<InvokeResponseBody>,
) -> Result<(), String> {
    win_wgc::run_wgc_capture_impl(target, target_w, target_h, fps, stop, video_channel)
}

pub(crate) fn scale_bgra_strided_to_rgb(
    bgra: &[u8],
    src_w: usize,
    src_h: usize,
    row_pitch: usize,
    dst_w: usize,
    dst_h: usize,
) -> Vec<u8> {
    let mut rgb = vec![0u8; dst_w * dst_h * 3];
    if src_w == 0 || src_h == 0 || dst_w == 0 || dst_h == 0 || row_pitch < src_w * 4 {
        return rgb;
    }
    let min_required = (src_h - 1)
        .saturating_mul(row_pitch)
        .saturating_add(src_w.saturating_mul(4));
    if bgra.len() < min_required {
        return rgb;
    }

    for dy in 0..dst_h {
        let sy = (dy * src_h) / dst_h;
        let row_start = sy * row_pitch;
        let dst_row = dy * dst_w * 3;
        for dx in 0..dst_w {
            let sx = (dx * src_w) / dst_w;
            let si = row_start + sx * 4;
            let di = dst_row + dx * 3;
            rgb[di] = bgra[si + 2]; // R
            rgb[di + 1] = bgra[si + 1]; // G
            rgb[di + 2] = bgra[si]; // B
        }
    }
    rgb
}

#[cfg(target_os = "windows")]
mod win_wgc {
    use std::{
        sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
        },
        time::{Duration, Instant},
    };

    use tauri::ipc::{Channel, InvokeResponseBody};
    use windows::{
        Graphics::{
            Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem},
            DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat},
            SizeInt32,
        },
        Win32::{
            Foundation::HWND,
            Graphics::{
                Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_FEATURE_LEVEL_11_0},
                Direct3D11::{
                    D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAP_READ,
                    D3D11_MAPPED_SUBRESOURCE, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC,
                    D3D11_USAGE_STAGING, D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext,
                    ID3D11Texture2D,
                },
                Dxgi::{Common::DXGI_FORMAT_B8G8R8A8_UNORM, IDXGIDevice},
                Gdi::HMONITOR,
            },
            System::WinRT::{
                Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess},
                Graphics::Capture::IGraphicsCaptureItemInterop,
                RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize,
            },
        },
    };
    use windows_core::Interface;

    use super::{WgcTarget, scale_bgra_strided_to_rgb};
    use crate::media::screen_capture::encode_jpeg_rgb_public;

    struct RoGuard(bool);
    impl Drop for RoGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    RoUninitialize();
                }
            }
        }
    }

    fn create_d3d11_device() -> Result<(ID3D11Device, ID3D11DeviceContext), String> {
        let mut device: Option<ID3D11Device> = None;
        let mut context: Option<ID3D11DeviceContext> = None;
        let feature_levels = [D3D_FEATURE_LEVEL_11_0];
        unsafe {
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                Default::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                Some(&feature_levels),
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )
            .map_err(|e| format!("D3D11CreateDevice failed: {e}"))?;
        }
        let device = device.ok_or_else(|| String::from("D3D11CreateDevice returned no device"))?;
        let context =
            context.ok_or_else(|| String::from("D3D11CreateDevice returned no context"))?;
        Ok((device, context))
    }

    fn create_staging_texture(
        device: &ID3D11Device,
        width: u32,
        height: u32,
    ) -> Result<ID3D11Texture2D, String> {
        let desc = D3D11_TEXTURE2D_DESC {
            Width: width,
            Height: height,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: windows::Win32::Graphics::Dxgi::Common::DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Usage: D3D11_USAGE_STAGING,
            BindFlags: 0,
            CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
            MiscFlags: 0,
        };
        let mut tex: Option<ID3D11Texture2D> = None;
        unsafe {
            device
                .CreateTexture2D(&desc, None, Some(&mut tex))
                .map_err(|e| format!("CreateTexture2D(staging) failed: {e}"))?;
        }
        tex.ok_or_else(|| String::from("CreateTexture2D returned no staging texture"))
    }

    pub fn run_wgc_capture_impl(
        target: WgcTarget,
        target_w: u32,
        target_h: u32,
        fps: u32,
        stop: Arc<AtomicBool>,
        video_channel: &Channel<InvokeResponseBody>,
    ) -> Result<(), String> {
        let ro_init_ok = unsafe { RoInitialize(RO_INIT_MULTITHREADED).is_ok() };
        let _ro_guard = RoGuard(ro_init_ok);

        let (d3d_device, d3d_context) = create_d3d11_device()?;
        let dxgi_device: IDXGIDevice = d3d_device
            .cast()
            .map_err(|e| format!("Cast IDXGIDevice failed: {e}"))?;
        let inspectable = unsafe {
            CreateDirect3D11DeviceFromDXGIDevice(&dxgi_device)
                .map_err(|e| format!("CreateDirect3D11DeviceFromDXGIDevice failed: {e}"))?
        };
        let winrt_device: IDirect3DDevice = inspectable
            .cast()
            .map_err(|e| format!("Cast IDirect3DDevice failed: {e}"))?;

        let interop =
            windows_core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()
                .map_err(|e| format!("GraphicsCaptureItem interop factory unavailable: {e}"))?;

        let item: GraphicsCaptureItem = unsafe {
            match target {
                WgcTarget::Monitor(raw) => interop
                    .CreateForMonitor(HMONITOR(raw as *mut core::ffi::c_void))
                    .map_err(|e| format!("CreateForMonitor failed: {e}"))?,
                WgcTarget::Window(raw) => interop
                    .CreateForWindow(HWND(raw as *mut core::ffi::c_void))
                    .map_err(|e| format!("CreateForWindow failed: {e}"))?,
            }
        };

        let mut pool_size = item
            .Size()
            .map_err(|e| format!("GraphicsCaptureItem::Size failed: {e}"))?;
        if pool_size.Width <= 0 || pool_size.Height <= 0 {
            return Err(String::from("Capture item has zero dimensions"));
        }

        let frame_pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &winrt_device,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            pool_size,
        )
        .map_err(|e| format!("CreateFreeThreaded failed: {e}"))?;

        let session = frame_pool
            .CreateCaptureSession(&item)
            .map_err(|e| format!("CreateCaptureSession failed: {e}"))?;
        let _ = session.SetIsCursorCaptureEnabled(true);
        let _ = session.SetIsBorderRequired(false);
        session
            .StartCapture()
            .map_err(|e| format!("StartCapture failed: {e}"))?;

        let frame_interval = Duration::from_nanos(1_000_000_000 / u64::from(fps.max(5)));
        let mut staging_tex: Option<(u32, u32, ID3D11Texture2D)> = None;

        while !stop.load(Ordering::Relaxed) {
            let started = Instant::now();

            if let Ok(frame) = frame_pool.TryGetNextFrame() {
                if let Ok(content_size) = frame.ContentSize()
                    && content_size.Width > 0
                    && content_size.Height > 0
                {
                    let cw = content_size.Width as u32;
                    let ch = content_size.Height as u32;

                    if content_size.Width != pool_size.Width
                        || content_size.Height != pool_size.Height
                    {
                        pool_size = SizeInt32 {
                            Width: content_size.Width,
                            Height: content_size.Height,
                        };
                        let _ = frame_pool.Recreate(
                            &winrt_device,
                            DirectXPixelFormat::B8G8R8A8UIntNormalized,
                            2,
                            pool_size,
                        );
                        staging_tex = None;
                    }

                    let need_new = staging_tex
                        .as_ref()
                        .is_none_or(|(w, h, _)| *w != cw || *h != ch);
                    if need_new && let Ok(new_tex) = create_staging_texture(&d3d_device, cw, ch) {
                        staging_tex = Some((cw, ch, new_tex));
                    }

                    if let Some((_, _, ref staging)) = staging_tex
                        && let Ok(surface) = frame.Surface()
                        && let Ok(access) = surface.cast::<IDirect3DDxgiInterfaceAccess>()
                        && let Ok(src_tex) = unsafe { access.GetInterface::<ID3D11Texture2D>() }
                    {
                        unsafe {
                            d3d_context.CopyResource(staging, &src_tex);
                            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
                            if d3d_context
                                .Map(staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
                                .is_ok()
                            {
                                let row_pitch = mapped.RowPitch as usize;
                                let total_bytes = row_pitch.saturating_mul(ch as usize);
                                if !mapped.pData.is_null() && total_bytes > 0 {
                                    let bgra = std::slice::from_raw_parts(
                                        mapped.pData.cast::<u8>(),
                                        total_bytes,
                                    );
                                    let rgb = scale_bgra_strided_to_rgb(
                                        bgra,
                                        cw as usize,
                                        ch as usize,
                                        row_pitch,
                                        target_w as usize,
                                        target_h as usize,
                                    );
                                    d3d_context.Unmap(staging, 0);
                                    if let Some(jpg) = encode_jpeg_rgb_public(
                                        &rgb,
                                        target_w as u16,
                                        target_h as u16,
                                        80,
                                    ) && video_channel
                                        .send(InvokeResponseBody::Raw(jpg))
                                        .is_err()
                                    {
                                        break;
                                    }
                                } else {
                                    d3d_context.Unmap(staging, 0);
                                }
                            }
                        }
                    }
                }
                let _ = frame.Close();
            }

            let elapsed = started.elapsed();
            if elapsed < frame_interval {
                std::thread::sleep(frame_interval - elapsed);
            }
        }

        let _ = session.Close();
        let _ = frame_pool.Close();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::scale_bgra_strided_to_rgb;

    #[test]
    fn strided_bgra_scaling_handles_row_pitch_padding() {
        let src_w = 2usize;
        let src_h = 2usize;
        let row_pitch = 16usize; // padded beyond src_w * 4 (8)
        let mut bgra = vec![0u8; row_pitch * src_h];
        // Pixel (0, 0): B=10, G=20, R=30
        bgra[0] = 10;
        bgra[1] = 20;
        bgra[2] = 30;
        // Pixel (1, 1): B=40, G=50, R=60 at offset row_pitch + 4
        bgra[row_pitch + 4] = 40;
        bgra[row_pitch + 5] = 50;
        bgra[row_pitch + 6] = 60;

        let rgb = scale_bgra_strided_to_rgb(&bgra, src_w, src_h, row_pitch, 2, 2);
        assert_eq!(rgb[0..3], [30, 20, 10]);
        assert_eq!(rgb[9..12], [60, 50, 40]);
    }
}
