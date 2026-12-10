use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};
use tokio::sync::Mutex as AsyncMutex;

#[derive(Debug, Clone, Serialize)]
pub struct ScreenSourceDto {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub app_name: Option<String>,
    pub pid: Option<u32>,
    pub width: u32,
    pub height: u32,
    pub thumbnail_data_url: Option<String>,
}

pub struct ScreenCaptureManager {
    active_stop: AsyncMutex<Option<Arc<AtomicBool>>>,
}

impl Default for ScreenCaptureManager {
    fn default() -> Self {
        Self {
            active_stop: AsyncMutex::new(None),
        }
    }
}

impl ScreenCaptureManager {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn list_sources(&self) -> Result<Vec<ScreenSourceDto>, String> {
        list_sources_impl()
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn start_capture(
        &self,
        source_id: String,
        width: u32,
        height: u32,
        fps: u32,
        share_audio: bool,
        video_channel: Channel<InvokeResponseBody>,
        audio_channel: Channel<InvokeResponseBody>,
    ) -> Result<(), String> {
        self.stop_capture().await;

        let stop = Arc::new(AtomicBool::new(false));
        *self.active_stop.lock().await = Some(Arc::clone(&stop));

        start_capture_impl(
            source_id,
            width.clamp(320, 1920),
            height.clamp(180, 1080),
            fps.clamp(5, 60),
            share_audio,
            stop,
            video_channel,
            audio_channel,
        )
    }

    pub async fn stop_capture(&self) {
        if let Some(flag) = self.active_stop.lock().await.take() {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn list_sources_impl() -> Result<Vec<ScreenSourceDto>, String> {
    Ok(Vec::new())
}

#[cfg(not(target_os = "windows"))]
#[allow(clippy::too_many_arguments)]
fn start_capture_impl(
    _source_id: String,
    _width: u32,
    _height: u32,
    _fps: u32,
    _share_audio: bool,
    _stop: Arc<AtomicBool>,
    _video_channel: Channel<InvokeResponseBody>,
    _audio_channel: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    Err(String::from(
        "Native screen capture is currently implemented for Windows.",
    ))
}

#[cfg(target_os = "windows")]
mod win_capture {
    use std::{
        ffi::OsString,
        os::windows::ffi::OsStringExt,
        sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
        },
        time::{Duration, Instant},
    };

    use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
    use tauri::ipc::{Channel, InvokeResponseBody};
    use windows::Win32::{
        Foundation::{HWND, LPARAM, RECT},
        Graphics::{
            Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute},
            Gdi::{
                BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CreateCompatibleBitmap,
                CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject, EnumDisplayMonitors,
                GetDC, GetDIBits, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW, ReleaseDC,
                SRCCOPY, SelectObject,
            },
        },
        Storage::Xps::{PRINT_WINDOW_FLAGS, PrintWindow},
        System::Threading::{
            OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
            QueryFullProcessImageNameW,
        },
        UI::WindowsAndMessaging::{
            EnumWindows, GetWindowRect, GetWindowTextLengthW, GetWindowTextW,
            GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible,
        },
    };

    use super::ScreenSourceDto;
    use crate::media::{
        app_audio::start_loopback_audio,
        wgc_capture::{WgcTarget, run_wgc_capture},
    };
    use windows_core::BOOL;

    #[derive(Clone)]
    struct EnumeratedMonitor {
        index: usize,
        hmon: isize,
        name: String,
        rect: RECT,
    }

    unsafe extern "system" fn monitor_enum_proc(
        hmon: HMONITOR,
        _hdc: HDC,
        _rc: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = unsafe { &mut *(data.0 as *mut Vec<EnumeratedMonitor>) };
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if unsafe { GetMonitorInfoW(hmon, &mut info.monitorInfo) }.as_bool() {
            let idx = list.len();
            let is_primary = (info.monitorInfo.dwFlags & 1) != 0;
            let name = if is_primary {
                format!("Display {} (Primary)", idx + 1)
            } else {
                format!("Display {}", idx + 1)
            };
            list.push(EnumeratedMonitor {
                index: idx,
                hmon: hmon.0 as isize,
                name,
                rect: info.monitorInfo.rcMonitor,
            });
        }
        BOOL(1)
    }

    struct EnumWindowCtx {
        my_pid: u32,
        out: Vec<(HWND, u32, String, String, RECT)>,
    }

    fn get_process_exe_name(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = vec![0u16; 512];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(buf.as_mut_ptr()),
                &mut size,
            )
            .is_ok();
            let _ = windows::Win32::Foundation::CloseHandle(handle);
            if !ok || size == 0 {
                return None;
            }
            let path = OsString::from_wide(&buf[..size as usize])
                .to_string_lossy()
                .to_string();
            let file = std::path::Path::new(&path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(&path);
            Some(file.to_string())
        }
    }

    unsafe extern "system" fn window_enum_proc(hwnd: HWND, data: LPARAM) -> BOOL {
        let ctx = unsafe { &mut *(data.0 as *mut EnumWindowCtx) };
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
                return BOOL(1);
            }
            let mut cloaked: u32 = 0;
            if DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                (&mut cloaked as *mut u32).cast(),
                std::mem::size_of::<u32>() as u32,
            )
            .is_ok()
                && cloaked != 0
            {
                return BOOL(1);
            }

            let len = GetWindowTextLengthW(hwnd);
            if len <= 0 {
                return BOOL(1);
            }
            let mut buf = vec![0u16; (len as usize) + 1];
            let copied = GetWindowTextW(hwnd, &mut buf);
            if copied <= 0 {
                return BOOL(1);
            }
            let title = OsString::from_wide(&buf[..copied as usize])
                .to_string_lossy()
                .trim()
                .to_string();
            if title.is_empty() || title == "Program Manager" || title == "Windows Input Experience"
            {
                return BOOL(1);
            }

            let mut rect = RECT::default();
            if GetWindowRect(hwnd, &mut rect).is_err() {
                return BOOL(1);
            }
            let w = rect.right - rect.left;
            let h = rect.bottom - rect.top;
            if w < 120 || h < 80 {
                return BOOL(1);
            }

            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == ctx.my_pid {
                return BOOL(1);
            }

            let app_name = get_process_exe_name(pid).unwrap_or_else(|| String::from("Application"));
            ctx.out.push((hwnd, pid, title, app_name, rect));
        }
        BOOL(1)
    }

    fn capture_bgra_rect(src_hdc: HDC, x: i32, y: i32, w: i32, h: i32) -> Option<Vec<u8>> {
        if src_hdc.is_invalid() || w <= 0 || h <= 0 || w > 8192 || h > 8192 {
            return None;
        }
        unsafe {
            let mem_dc = CreateCompatibleDC(Some(src_hdc));
            if mem_dc.is_invalid() {
                return None;
            }
            let bmp = CreateCompatibleBitmap(src_hdc, w, h);
            if bmp.is_invalid() {
                let _ = DeleteDC(mem_dc);
                return None;
            }
            let old = SelectObject(mem_dc, bmp.into());
            let ok = BitBlt(mem_dc, 0, 0, w, h, Some(src_hdc), x, y, SRCCOPY).is_ok();
            // Windows GDI requires the bitmap to be deselected from mem_dc before GetDIBits
            SelectObject(mem_dc, old);
            let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];
            if ok {
                let mut bmi = BITMAPINFO::default();
                bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                bmi.bmiHeader.biWidth = w;
                bmi.bmiHeader.biHeight = -h; // top-down
                bmi.bmiHeader.biPlanes = 1;
                bmi.bmiHeader.biBitCount = 32;
                bmi.bmiHeader.biCompression = BI_RGB.0;
                let lines = GetDIBits(
                    mem_dc,
                    bmp,
                    0,
                    h as u32,
                    Some(pixels.as_mut_ptr().cast()),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                if lines == 0 {
                    pixels.clear();
                }
            } else {
                pixels.clear();
            }
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(mem_dc);
            if pixels.is_empty() {
                None
            } else {
                Some(pixels)
            }
        }
    }

    fn buffer_has_visible_pixels(bgra: &[u8]) -> bool {
        bgra.chunks_exact(4)
            .step_by(97)
            .any(|px| px[0] != 0 || px[1] != 0 || px[2] != 0)
    }

    fn capture_window_bgra(hwnd: HWND, rect: RECT, w: i32, h: i32) -> Option<Vec<u8>> {
        if w <= 0 || h <= 0 || w > 8192 || h > 8192 {
            return None;
        }
        unsafe {
            if !IsWindow(Some(hwnd)).as_bool() {
                return None;
            }
            let screen_dc = GetDC(None);
            if screen_dc.is_invalid() {
                return None;
            }
            let mem_dc = CreateCompatibleDC(Some(screen_dc));
            if mem_dc.is_invalid() {
                ReleaseDC(None, screen_dc);
                return None;
            }
            let bmp = CreateCompatibleBitmap(screen_dc, w, h);
            if bmp.is_invalid() {
                let _ = DeleteDC(mem_dc);
                ReleaseDC(None, screen_dc);
                return None;
            }
            let old = SelectObject(mem_dc, bmp.into());
            let ok = PrintWindow(hwnd, mem_dc, PRINT_WINDOW_FLAGS(2)).as_bool();
            // Deselect bitmap before calling GetDIBits per Win32 GDI contract
            SelectObject(mem_dc, old);
            let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];
            if ok {
                let mut bmi = BITMAPINFO::default();
                bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                bmi.bmiHeader.biWidth = w;
                bmi.bmiHeader.biHeight = -h;
                bmi.bmiHeader.biPlanes = 1;
                bmi.bmiHeader.biBitCount = 32;
                bmi.bmiHeader.biCompression = BI_RGB.0;
                let lines = GetDIBits(
                    mem_dc,
                    bmp,
                    0,
                    h as u32,
                    Some(pixels.as_mut_ptr().cast()),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                if lines == 0 {
                    pixels.clear();
                }
            } else {
                pixels.clear();
            }
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(mem_dc);

            let result = if !pixels.is_empty() && buffer_has_visible_pixels(&pixels) {
                Some(pixels)
            } else {
                // Fallback for GPU-accelerated/DirectX windows where PrintWindow returns black
                capture_bgra_rect(screen_dc, rect.left, rect.top, w, h)
            };
            ReleaseDC(None, screen_dc);
            result
        }
    }

    pub(super) fn scale_bgra_to_rgb(
        bgra: &[u8],
        src_w: usize,
        src_h: usize,
        dst_w: usize,
        dst_h: usize,
    ) -> Vec<u8> {
        let mut rgb = vec![0u8; dst_w * dst_h * 3];
        let expected = src_w.saturating_mul(src_h).saturating_mul(4);
        if src_w == 0 || src_h == 0 || dst_w == 0 || dst_h == 0 || bgra.len() < expected {
            return rgb;
        }
        for dy in 0..dst_h {
            let sy = (dy * src_h) / dst_h;
            let row_off = sy * src_w;
            let dst_row = dy * dst_w * 3;
            for dx in 0..dst_w {
                let sx = (dx * src_w) / dst_w;
                let si = (row_off + sx) * 4;
                let di = dst_row + dx * 3;
                rgb[di] = bgra[si + 2]; // R
                rgb[di + 1] = bgra[si + 1]; // G
                rgb[di + 2] = bgra[si]; // B
            }
        }
        rgb
    }

    pub(super) fn encode_jpeg_rgb(rgb: &[u8], w: u16, h: u16, quality: u8) -> Option<Vec<u8>> {
        let mut out = Vec::with_capacity((w as usize) * (h as usize) / 2);
        let encoder = jpeg_encoder::Encoder::new(&mut out, quality);
        encoder
            .encode(rgb, w, h, jpeg_encoder::ColorType::Rgb)
            .ok()?;
        Some(out)
    }

    fn make_thumbnail_data_url(bgra: &[u8], src_w: i32, src_h: i32) -> Option<String> {
        let thumb_w = 320usize;
        let thumb_h = 180usize;
        let rgb = scale_bgra_to_rgb(bgra, src_w as usize, src_h as usize, thumb_w, thumb_h);
        let jpg = encode_jpeg_rgb(&rgb, thumb_w as u16, thumb_h as u16, 70)?;
        Some(format!(
            "data:image/jpeg;base64,{}",
            BASE64_STANDARD.encode(jpg)
        ))
    }

    pub fn list_sources_impl() -> Result<Vec<ScreenSourceDto>, String> {
        let mut monitors = Vec::<EnumeratedMonitor>::new();
        unsafe {
            let _ = EnumDisplayMonitors(
                None,
                None,
                Some(monitor_enum_proc),
                LPARAM(&mut monitors as *mut _ as isize),
            );
        }

        let mut results = Vec::new();
        unsafe {
            let screen_dc = GetDC(None);
            if !screen_dc.is_invalid() {
                for mon in &monitors {
                    let w = mon.rect.right - mon.rect.left;
                    let h = mon.rect.bottom - mon.rect.top;
                    let thumb = capture_bgra_rect(screen_dc, mon.rect.left, mon.rect.top, w, h)
                        .and_then(|bgra| make_thumbnail_data_url(&bgra, w, h));
                    results.push(ScreenSourceDto {
                        id: format!("screen:{}", mon.index),
                        kind: String::from("screen"),
                        title: mon.name.clone(),
                        app_name: Some(String::from("Entire Display")),
                        pid: None,
                        width: w.max(0) as u32,
                        height: h.max(0) as u32,
                        thumbnail_data_url: thumb,
                    });
                }
                ReleaseDC(None, screen_dc);
            }
        }

        let mut win_ctx = EnumWindowCtx {
            my_pid: std::process::id(),
            out: Vec::new(),
        };
        unsafe {
            let _ = EnumWindows(
                Some(window_enum_proc),
                LPARAM(&mut win_ctx as *mut _ as isize),
            );
        }

        for (hwnd, pid, title, app_name, rect) in win_ctx.out.into_iter().take(48) {
            let w = rect.right - rect.left;
            let h = rect.bottom - rect.top;
            let thumb = capture_window_bgra(hwnd, rect, w, h)
                .and_then(|bgra| make_thumbnail_data_url(&bgra, w, h));
            results.push(ScreenSourceDto {
                id: format!("window:{}:{}", hwnd.0 as isize, pid),
                kind: String::from("window"),
                title,
                app_name: Some(app_name),
                pid: Some(pid),
                width: w.max(0) as u32,
                height: h.max(0) as u32,
                thumbnail_data_url: thumb,
            });
        }

        Ok(results)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn start_capture_impl(
        source_id: String,
        target_w: u32,
        target_h: u32,
        fps: u32,
        share_audio: bool,
        stop: Arc<AtomicBool>,
        video_channel: Channel<InvokeResponseBody>,
        audio_channel: Channel<InvokeResponseBody>,
    ) -> Result<(), String> {
        let mut target_pid: Option<u32> = None;

        if let Some(rest) = source_id.strip_prefix("screen:") {
            let mon_idx: usize = rest
                .parse()
                .map_err(|_| String::from("Invalid screen source ID"))?;
            let mut monitors = Vec::<EnumeratedMonitor>::new();
            unsafe {
                let _ = EnumDisplayMonitors(
                    None,
                    None,
                    Some(monitor_enum_proc),
                    LPARAM(&mut monitors as *mut _ as isize),
                );
            }
            let mon = monitors
                .get(mon_idx)
                .cloned()
                .ok_or_else(|| String::from("Selected display not found"))?;

            let stop_video = Arc::clone(&stop);
            std::thread::Builder::new()
                .name(String::from("vox-screen-video"))
                .spawn(move || {
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        if let Err(wgc_err) = run_wgc_capture(
                            WgcTarget::Monitor(mon.hmon),
                            target_w,
                            target_h,
                            fps,
                            Arc::clone(&stop_video),
                            &video_channel,
                        ) {
                            tracing::warn!(%wgc_err, "WGC monitor capture unavailable; falling back to GDI");
                        } else {
                            return;
                        }
                        if stop_video.load(Ordering::Relaxed) {
                            return;
                        }
                        let frame_interval =
                            Duration::from_nanos(1_000_000_000 / u64::from(fps.clamp(5, 30)));
                        let w = mon.rect.right - mon.rect.left;
                        let h = mon.rect.bottom - mon.rect.top;
                        unsafe {
                            let screen_dc = GetDC(None);
                            if screen_dc.is_invalid() {
                                return;
                            }
                            while !stop_video.load(Ordering::Relaxed) {
                                let started = Instant::now();
                                if let Some(bgra) =
                                    capture_bgra_rect(screen_dc, mon.rect.left, mon.rect.top, w, h)
                                {
                                    let rgb = scale_bgra_to_rgb(
                                        &bgra,
                                        w as usize,
                                        h as usize,
                                        target_w as usize,
                                        target_h as usize,
                                    );
                                    if let Some(jpg) =
                                        encode_jpeg_rgb(&rgb, target_w as u16, target_h as u16, 78)
                                        && video_channel.send(InvokeResponseBody::Raw(jpg)).is_err()
                                    {
                                        break;
                                    }
                                }
                                let elapsed = started.elapsed();
                                if elapsed < frame_interval {
                                    std::thread::sleep(frame_interval - elapsed);
                                }
                            }
                            ReleaseDC(None, screen_dc);
                        }
                    }));
                })
                .map_err(|e| format!("Failed to start screen video thread: {e}"))?;
        } else if let Some(rest) = source_id.strip_prefix("window:") {
            let mut parts = rest.split(':');
            let hwnd_val: isize = parts
                .next()
                .and_then(|s| s.parse().ok())
                .ok_or_else(|| String::from("Invalid window handle"))?;
            let pid_val: u32 = parts
                .next()
                .and_then(|s| s.parse().ok())
                .ok_or_else(|| String::from("Invalid window PID"))?;
            target_pid = Some(pid_val);

            let stop_video = Arc::clone(&stop);
            std::thread::Builder::new()
                .name(String::from("vox-window-video"))
                .spawn(move || {
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        if let Err(wgc_err) = run_wgc_capture(
                            WgcTarget::Window(hwnd_val),
                            target_w,
                            target_h,
                            fps,
                            Arc::clone(&stop_video),
                            &video_channel,
                        ) {
                            tracing::warn!(%wgc_err, "WGC window capture unavailable; falling back to GDI");
                        } else {
                            return;
                        }
                        if stop_video.load(Ordering::Relaxed) {
                            return;
                        }
                        let hwnd = HWND(hwnd_val as *mut core::ffi::c_void);
                        let frame_interval =
                            Duration::from_nanos(1_000_000_000 / u64::from(fps.clamp(5, 30)));
                        while !stop_video.load(Ordering::Relaxed) {
                            let started = Instant::now();
                            let is_valid = unsafe { IsWindow(Some(hwnd)).as_bool() };
                            if !is_valid {
                                break;
                            }
                            let is_minimized = unsafe { IsIconic(hwnd).as_bool() };
                            if is_minimized {
                                std::thread::sleep(Duration::from_millis(200));
                                continue;
                            }
                            let mut rect = RECT::default();
                            if unsafe { GetWindowRect(hwnd, &mut rect) }.is_ok() {
                                let w = rect.right - rect.left;
                                let h = rect.bottom - rect.top;
                                if w > 0
                                    && h > 0
                                    && let Some(bgra) = capture_window_bgra(hwnd, rect, w, h)
                                {
                                    let rgb = scale_bgra_to_rgb(
                                        &bgra,
                                        w as usize,
                                        h as usize,
                                        target_w as usize,
                                        target_h as usize,
                                    );
                                    if let Some(jpg) =
                                        encode_jpeg_rgb(&rgb, target_w as u16, target_h as u16, 78)
                                        && video_channel.send(InvokeResponseBody::Raw(jpg)).is_err()
                                    {
                                        break;
                                    }
                                }
                            }
                            let elapsed = started.elapsed();
                            if elapsed < frame_interval {
                                std::thread::sleep(frame_interval - elapsed);
                            }
                        }
                    }));
                })
                .map_err(|e| format!("Failed to start window video thread: {e}"))?;
        } else {
            return Err(String::from("Unsupported capture source ID"));
        }

        if share_audio
            && let Err(err) = start_loopback_audio(
                target_pid,
                stop,
                Box::new(move |pcm_bytes| {
                    let _ = audio_channel.send(InvokeResponseBody::Raw(pcm_bytes));
                }),
            )
        {
            tracing::warn!(%err, "Native screen-share audio failed; continuing with video only");
        }

        Ok(())
    }
}

#[cfg(target_os = "windows")]
use win_capture::{list_sources_impl, start_capture_impl};

#[cfg(target_os = "windows")]
pub(crate) fn encode_jpeg_rgb_public(rgb: &[u8], w: u16, h: u16, quality: u8) -> Option<Vec<u8>> {
    win_capture::encode_jpeg_rgb(rgb, w, h, quality)
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::win_capture::{encode_jpeg_rgb, scale_bgra_to_rgb};

    #[test]
    fn scale_and_encode_produces_valid_jpeg() {
        let mut bgra = vec![0u8; 4 * 4 * 4];
        for px in bgra.chunks_exact_mut(4) {
            px[0] = 200; // B
            px[1] = 120; // G
            px[2] = 40; // R
            px[3] = 255; // A
        }
        let rgb = scale_bgra_to_rgb(&bgra, 4, 4, 8, 8);
        assert_eq!(rgb.len(), 8 * 8 * 3);
        let jpg = encode_jpeg_rgb(&rgb, 8, 8, 75).expect("jpeg encode should succeed");
        assert!(jpg.len() > 16);
        assert_eq!(&jpg[0..3], &[0xFF, 0xD8, 0xFF]);
    }
}
