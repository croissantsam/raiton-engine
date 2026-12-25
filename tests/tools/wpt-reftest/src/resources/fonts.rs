//! Decodes a WOFF2 font to the TrueType or OpenType form the engine reads.

use std::cell::Cell;
use std::fs;
use std::io::Cursor;
use std::panic::{self, AssertUnwindSafe};
use std::path::Path;
use std::sync::{Once, OnceLock};

use zip_engine::Page;

/// One face of a test font the harness installs on the host.
pub(crate) struct InstalledFace {
    /// Lower-case family name of the face, as the engine reads it.
    pub(crate) family: String,
    /// Font bytes the engine parses.
    pub(crate) data: Vec<u8>,
}

thread_local! {
    /// True while one WOFF2 file is unpacked on this thread.
    static DECODING: Cell<bool> = const { Cell::new(false) };
}

/// Installs the panic hook once.
///
/// The WOFF2 unpacker can panic on a malformed file. The test suite holds such
/// files on purpose, and a malformed font is ignored by a browser, so the
/// panic is caught and the hook stays quiet while one file is unpacked.
fn install_hook() {
    static HOOK: Once = Once::new();
    HOOK.call_once(|| {
        let previous = panic::take_hook();
        panic::set_hook(Box::new(move |info| {
            if !DECODING.with(Cell::get) {
                previous(info);
            }
        }));
    });
}

/// Clears the decoding flag when it leaves scope, even on a panic.
struct Decoding;

impl Drop for Decoding {
    fn drop(&mut self) {
        DECODING.with(|flag| flag.set(false));
    }
}

/// The faces of the CSSTest fonts the suite ships, read once from the checkout.
///
/// WPT writes its font tests for a host that has the CSSTest faces installed.
/// The suite ships them under `fonts/CSSTest`, so the harness registers the
/// ones a page names as host-installed faces, as a browser does.
pub(crate) fn installed_faces(suite: &Path) -> &'static [InstalledFace] {
    static FACES: OnceLock<Vec<InstalledFace>> = OnceLock::new();
    FACES
        .get_or_init(|| {
            let dir = suite.join("fonts/CSSTest");
            let Ok(entries) = fs::read_dir(&dir) else {
                return Vec::new();
            };
            let mut paths: Vec<_> = entries
                .filter_map(Result::ok)
                .map(|entry| entry.path())
                .filter(|path| {
                    path.extension()
                        .and_then(|ext| ext.to_str())
                        .is_some_and(|ext| {
                            ext.eq_ignore_ascii_case("ttf") || ext.eq_ignore_ascii_case("otf")
                        })
                })
                .collect();
            paths.sort();
            let mut faces = Vec::new();
            for path in paths {
                let Ok(bytes) = fs::read(&path) else {
                    continue;
                };
                let Some(data) = decode_font(bytes) else {
                    continue;
                };
                let Some(family) = sfnt_family(&data) else {
                    continue;
                };
                faces.push(InstalledFace { family, data });
            }
            faces
        })
        .as_slice()
}

/// Returns the lower-case family names of the installed test fonts.
pub(crate) fn installed_families(suite: &Path) -> Vec<String> {
    let mut families: Vec<String> = Vec::new();
    for face in installed_faces(suite) {
        if !families.contains(&face.family) {
            families.push(face.family.clone());
        }
    }
    families
}

/// Registers every installed face whose family the page names.
pub(crate) fn register_installed_fonts(page: &mut Page, suite: &Path, html: &str) {
    let lower = html.to_ascii_lowercase();
    for face in installed_faces(suite) {
        if lower.contains(face.family.as_str()) {
            page.add_font_family("", &face.data);
        }
    }
}

/// Reads the family name of a TrueType or OpenType face from its `name` table.
///
/// The typographic family (name ID 16) wins over the legacy family (name ID 1),
/// as the engine resolves it.
fn sfnt_family(data: &[u8]) -> Option<String> {
    if data.len() < 12 {
        return None;
    }
    let tables = usize::from(u16::from_be_bytes([data[4], data[5]]));
    let mut name_table = None;
    for index in 0..tables {
        let offset = 12 + index * 16;
        let entry = data.get(offset..offset + 16)?;
        if &entry[0..4] == b"name" {
            let start = u32::from_be_bytes(entry[8..12].try_into().ok()?) as usize;
            let length = u32::from_be_bytes(entry[12..16].try_into().ok()?) as usize;
            name_table = data.get(start..start.checked_add(length)?);
            break;
        }
    }
    let table = name_table?;
    if table.len() < 6 {
        return None;
    }
    let count = usize::from(u16::from_be_bytes([table[2], table[3]]));
    let strings = usize::from(u16::from_be_bytes([table[4], table[5]]));
    let mut typographic = None;
    let mut family = None;
    for index in 0..count {
        let record = table.get(6 + index * 12..6 + index * 12 + 12)?;
        let platform = u16::from_be_bytes([record[0], record[1]]);
        let encoding = u16::from_be_bytes([record[2], record[3]]);
        let name_id = u16::from_be_bytes([record[6], record[7]]);
        let length = usize::from(u16::from_be_bytes([record[8], record[9]]));
        let offset = usize::from(u16::from_be_bytes([record[10], record[11]]));
        if name_id != 1 && name_id != 16 {
            continue;
        }
        let start = strings.checked_add(offset)?;
        let bytes = table.get(start..start.checked_add(length)?)?;
        let text = if platform == 3 {
            let mut text = String::new();
            for pair in bytes.chunks_exact(2) {
                let code = u32::from(u16::from_be_bytes([pair[0], pair[1]]));
                text.push(char::from_u32(code)?);
            }
            text
        } else if platform == 1 && encoding == 0 {
            bytes.iter().map(|&byte| char::from(byte)).collect()
        } else {
            continue;
        };
        let text = text.trim().to_ascii_lowercase();
        if text.is_empty() {
            continue;
        }
        if name_id == 16 && platform == 3 {
            typographic = Some(text);
            break;
        }
        if name_id == 1 && platform == 3 && family.is_none() {
            family = Some(text);
        }
    }
    typographic.or(family)
}

/// The monospaced face the suite ships, read once from the pinned checkout.
///
/// WPT ships Hasubi Mono as a WOFF2 file for its tests. Unpacking it once and
/// registering it under `monospace` gives the pages that name the generic
/// monospaced family its real advance, instead of the default face.
pub(crate) fn mono_font(suite: &Path) -> Option<&'static [u8]> {
    static FONT: OnceLock<Option<Vec<u8>>> = OnceLock::new();
    FONT.get_or_init(|| {
        let bytes = fs::read(suite.join("fonts/hasubi-mono/HasubiMono-Regular.woff2")).ok()?;
        decode_font(bytes)
    })
    .as_deref()
}

/// Returns the font bytes the engine reads.
///
/// A WOFF2 web font is unpacked to TrueType or OpenType, so the engine loads
/// it with its own font parser. Other bytes pass through unchanged. Returns
/// `None` when a WOFF2 font cannot be unpacked, which a browser treats as a
/// font that failed to load, so the page uses its fallback.
pub(crate) fn decode_font(bytes: Vec<u8>) -> Option<Vec<u8>> {
    if !is_woff2(&bytes) {
        return Some(bytes);
    }
    install_hook();
    DECODING.with(|flag| flag.set(true));
    let _guard = Decoding;
    let mut cursor = Cursor::new(bytes);
    panic::catch_unwind(AssertUnwindSafe(|| {
        woff2_patched::decode::convert_woff2_to_ttf(&mut cursor)
    }))
    .ok()
    .and_then(Result::ok)
}

/// Reports whether `bytes` start with the WOFF2 signature.
fn is_woff2(bytes: &[u8]) -> bool {
    bytes.starts_with(b"wOF2")
}
