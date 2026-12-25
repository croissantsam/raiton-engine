//! Chromium as the reference browser.
//!
//! The runner can ask Chromium to render a page and take a screenshot, then
//! compare the engine's render of the test page with what a real browser
//! paints. A screenshot is cached as a PNG under the references directory, so a
//! second run costs nothing.
//!
//! A screenshot is 8-bit sRGB at device pixel ratio 1, which is what the engine
//! produces too. Text is excluded from the comparison by the runner, so the
//! font raster of the two browsers never has to agree.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};

/// A rendered page: width, height and RGBA bytes, row-major.
pub(crate) struct Frame {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) pixels: Vec<u8>,
}

/// Chromium settings for one run.
#[derive(Clone, Debug)]
pub struct Chrome {
    binary: PathBuf,
    references: PathBuf,
    refresh: bool,
    profile: PathBuf,
}

/// Counter that keeps two screenshots of one run apart.
static SEQUENCE: AtomicU64 = AtomicU64::new(0);

impl Chrome {
    /// Creates the settings of a Chromium reference.
    ///
    /// `references` is the directory of the cached screenshots. `refresh`
    /// discards a cached image and takes a new screenshot.
    #[must_use]
    pub fn new(binary: impl Into<PathBuf>, references: impl Into<PathBuf>, refresh: bool) -> Self {
        Self {
            binary: binary.into(),
            references: references.into(),
            refresh,
            profile: std::env::temp_dir().join("zip-reftest-chrome"),
        }
    }

    /// Returns a copy that uses its own browser profile, for one worker.
    ///
    /// Two Chromium processes cannot share a profile at the same time, so each
    /// parallel worker takes one. The screenshot cache stays shared: it is
    /// written through a unique temporary file and renamed, so a reader sees a
    /// complete image or no image.
    #[must_use]
    pub fn worker(&self, index: usize) -> Self {
        Self {
            profile: std::env::temp_dir().join(format!("zip-reftest-chrome-{index}")),
            ..self.clone()
        }
    }

    /// Finds a Chromium binary, or `None` when this machine has none.
    #[must_use]
    pub fn detect() -> Option<PathBuf> {
        const CANDIDATES: [&str; 6] = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/google-chrome",
        ];
        CANDIDATES
            .iter()
            .map(PathBuf::from)
            .find(|path| path.is_file())
    }

    /// Returns the reference image of one page, from the cache when it holds a
    /// readable image.
    ///
    /// The page path is relative to the suite root and uses `/` separators.
    pub(crate) fn reference(
        &self,
        suite: &Path,
        page: &str,
        width: u32,
        height: u32,
    ) -> Result<Frame, String> {
        // Chromium reads `file://tests/wpt/...` as a host name, so the path
        // must be absolute. The cache path comes from that path, so two suites
        // that both hold `ref.html` keep their own screenshot.
        let page_path = std::path::absolute(suite.join(page))
            .map_err(|error| format!("cannot resolve {page}: {error}"))?;
        let cache = self
            .references
            .join(format!("{}.png", cache_key(&page_path)));
        if !self.refresh
            && let Ok(bytes) = fs::read(&cache)
            && let Ok(frame) = decode(&bytes)
        {
            return Ok(frame);
        }

        if let Some(parent) = cache.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("cannot create {}: {error}", parent.display()))?;
        }
        // Chromium writes the screenshot of one worker at a time, so it goes to
        // a unique temporary name first. The rename into the cache is atomic on
        // one filesystem, which keeps a half-written PNG out of a reader's way.
        // The name keeps its `.png` ending, because Chromium writes no image to
        // a path it does not recognise as a screenshot.
        let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let name = cache
            .file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
        let screenshot =
            cache.with_file_name(format!(".tmp-{}-{sequence}-{name}", std::process::id()));
        let output = Command::new(&self.binary)
            .args([
                "--headless=new",
                "--disable-gpu",
                "--hide-scrollbars",
                "--no-first-run",
                "--no-default-browser-check",
                "--allow-file-access-from-files",
                "--force-device-scale-factor=1",
            ])
            .arg(format!("--window-size={width},{height}"))
            .arg(format!("--screenshot={}", screenshot.display()))
            .arg(format!("--user-data-dir={}", self.profile.display()))
            .arg(format!(
                "file://{}",
                percent_encode(&page_path.display().to_string())
            ))
            .output()
            .map_err(|error| format!("cannot run {}: {error}", self.binary.display()))?;

        if !screenshot.is_file() {
            let message = String::from_utf8_lossy(&output.stderr);
            let first = message.lines().next().unwrap_or("no output");
            return Err(format!("chromium wrote no screenshot: {first}"));
        }
        fs::rename(&screenshot, &cache).map_err(|error| {
            let _ = fs::remove_file(&screenshot);
            format!("cannot cache {}: {error}", cache.display())
        })?;

        let bytes = fs::read(&cache)
            .map_err(|error| format!("cannot read {}: {error}", cache.display()))?;
        decode(&bytes)
    }
}

/// Names the screenshot of one page after its path.
///
/// A path under the working directory keeps its own relative form, so a cache
/// is readable. A path outside it gets a fingerprint, which keeps two pages of
/// the same name apart.
fn cache_key(page_path: &Path) -> String {
    if let Ok(directory) = std::env::current_dir()
        && let Ok(relative) = page_path.strip_prefix(&directory)
    {
        return relative.display().to_string();
    }
    let mut hash: u64 = 14_695_981_039_346_656_037;
    for byte in page_path.to_string_lossy().bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(1_099_511_628_211);
    }
    let name = page_path
        .file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
    format!("{hash:016x}/{name}")
}

/// Escapes the characters that end a `file:` URL early.
fn percent_encode(path: &str) -> String {
    let mut encoded = String::with_capacity(path.len());
    for character in path.chars() {
        match character {
            '%' => encoded.push_str("%25"),
            '#' => encoded.push_str("%23"),
            '?' => encoded.push_str("%3F"),
            ' ' => encoded.push_str("%20"),
            other => encoded.push(other),
        }
    }
    encoded
}

/// Reads a PNG into RGBA bytes.
fn decode(bytes: &[u8]) -> Result<Frame, String> {
    let decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    let mut reader = decoder
        .read_info()
        .map_err(|error| format!("cannot read the screenshot: {error}"))?;
    let mut buffer = vec![0; reader.output_buffer_size()];
    let info = reader
        .next_frame(&mut buffer)
        .map_err(|error| format!("cannot decode the screenshot: {error}"))?;
    let data = &buffer[..info.buffer_size()];

    let mut pixels = Vec::with_capacity((info.width as usize) * (info.height as usize) * 4);
    match info.color_type {
        png::ColorType::Rgba => pixels.extend_from_slice(data),
        png::ColorType::Rgb => {
            for pixel in data.chunks_exact(3) {
                pixels.extend_from_slice(pixel);
                pixels.push(255);
            }
        }
        png::ColorType::Grayscale => {
            for value in data {
                pixels.extend_from_slice(&[*value, *value, *value, 255]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            for pixel in data.chunks_exact(2) {
                pixels.extend_from_slice(&[pixel[0], pixel[0], pixel[0], pixel[1]]);
            }
        }
        png::ColorType::Indexed => {
            return Err("indexed PNG is not supported".to_owned());
        }
    }

    Ok(Frame {
        width: info.width,
        height: info.height,
        pixels,
    })
}
