//! HTML byte decoding for the supported encoding subset.

use std::fmt;

/// A text encoding supported by the decoder.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TextEncoding {
    /// UTF-8.
    Utf8,
    /// Windows-1252, which also covers the common ISO-8859-1 and ASCII labels.
    Windows1252,
}

impl TextEncoding {
    /// Returns the encoding name.
    pub fn name(self) -> &'static str {
        match self {
            Self::Utf8 => "utf-8",
            Self::Windows1252 => "windows-1252",
        }
    }

    /// Resolves a supported charset label without allocating.
    pub fn from_label(label: &str) -> Option<Self> {
        if label.eq_ignore_ascii_case("utf-8") || label.eq_ignore_ascii_case("utf8") {
            Some(Self::Utf8)
        } else if [
            "windows-1252",
            "cp1252",
            "iso-8859-1",
            "latin1",
            "us-ascii",
            "ascii",
        ]
        .iter()
        .any(|name| label.eq_ignore_ascii_case(name))
        {
            Some(Self::Windows1252)
        } else {
            None
        }
    }

    /// Returns the canonical name that an HTML `charset` label declares.
    ///
    /// The table is the WHATWG encoding list as the HTML standard applies it to
    /// a document: `utf-16`, `utf-16le` and `utf-16be` name UTF-8, and
    /// `x-user-defined` names Windows-1252. A label that selects an encoding
    /// this module cannot decode still has its name, because a page reads the
    /// name of its document and not the bytes of it.
    pub fn canonical_name_of_label(label: &str) -> Option<&'static str> {
        let label = label.trim();
        ENCODING_NAMES.iter().find_map(|(name, labels)| {
            labels
                .iter()
                .any(|candidate| candidate.eq_ignore_ascii_case(label))
                .then_some(*name)
        })
    }
}

/// The canonical name of every encoding and the labels that select it.
///
/// The labels are lowercase, so a lookup compares without regard to case. This
/// is the table of the WHATWG encoding standard with the two rules HTML adds
/// for a document: UTF-16 is UTF-8 and `x-user-defined` is Windows-1252.
#[rustfmt::skip]
const ENCODING_NAMES: &[(&str, &[&str])] = &[
    ("UTF-8", &["unicode-1-1-utf-8", "utf-8", "utf8", "utf-16", "utf-16le", "utf-16be"]),
    ("IBM866", &["866", "cp866", "csibm866", "ibm866"]),
    ("ISO-8859-2", &["csisolatin2", "iso-8859-2", "iso-ir-101", "iso8859-2", "iso88592", "iso_8859-2", "iso_8859-2:1987", "l2", "latin2"]),
    ("ISO-8859-3", &["csisolatin3", "iso-8859-3", "iso-ir-109", "iso8859-3", "iso88593", "iso_8859-3", "iso_8859-3:1988", "l3", "latin3"]),
    ("ISO-8859-4", &["csisolatin4", "iso-8859-4", "iso-ir-110", "iso8859-4", "iso88594", "iso_8859-4", "iso_8859-4:1988", "l4", "latin4"]),
    ("ISO-8859-5", &["csisolatincyrillic", "cyrillic", "iso-8859-5", "iso-ir-144", "iso8859-5", "iso88595", "iso_8859-5", "iso_8859-5:1988"]),
    ("ISO-8859-6", &["arabic", "asmo-708", "csiso88596e", "csiso88596i", "csisolatinarabic", "ecma-114", "iso-8859-6", "iso-8859-6-e", "iso-8859-6-i", "iso-ir-127", "iso8859-6", "iso88596", "iso_8859-6", "iso_8859-6:1987"]),
    ("ISO-8859-7", &["csisolatingreek", "ecma-118", "elot_928", "greek", "greek8", "iso-8859-7", "iso-ir-126", "iso8859-7", "iso88597", "iso_8859-7", "iso_8859-7:1987", "sun_eu_greek"]),
    ("ISO-8859-8", &["csiso88598e", "csisolatinhebrew", "hebrew", "iso-8859-8", "iso-8859-8-e", "iso-ir-138", "iso8859-8", "iso88598", "iso_8859-8", "iso_8859-8:1988", "visual"]),
    ("ISO-8859-8-I", &["csiso88598i", "iso-8859-8-i", "logical"]),
    ("ISO-8859-10", &["csisolatin6", "iso-8859-10", "iso-ir-157", "iso8859-10", "iso885910", "l6", "latin6"]),
    ("ISO-8859-13", &["iso-8859-13", "iso8859-13", "iso885913"]),
    ("ISO-8859-14", &["iso-8859-14", "iso8859-14", "iso885914"]),
    ("ISO-8859-15", &["csisolatin9", "iso-8859-15", "iso8859-15", "iso885915", "iso_8859-15", "l9"]),
    ("ISO-8859-16", &["iso-8859-16"]),
    ("KOI8-R", &["cskoi8r", "koi", "koi8", "koi8-r", "koi8_r"]),
    ("KOI8-U", &["koi8-ru", "koi8-u"]),
    ("macintosh", &["csmacintosh", "mac", "macintosh", "x-mac-roman"]),
    ("windows-874", &["dos-874", "iso-8859-11", "iso8859-11", "iso885911", "tis-620", "windows-874"]),
    ("windows-1250", &["cp1250", "windows-1250", "x-cp1250"]),
    ("windows-1251", &["cp1251", "windows-1251", "x-cp1251"]),
    ("windows-1252", &["ansi_x3.4-1968", "ascii", "cp1252", "cp819", "csisolatin1", "ibm819", "iso-8859-1", "iso-ir-100", "iso8859-1", "iso88591", "iso_8859-1", "iso_8859-1:1987", "l1", "latin1", "us-ascii", "windows-1252", "x-cp1252", "x-user-defined"]),
    ("windows-1253", &["cp1253", "windows-1253", "x-cp1253"]),
    ("windows-1254", &["cp1254", "csisolatin5", "iso-8859-9", "iso-ir-148", "iso8859-9", "iso88599", "iso_8859-9", "iso_8859-9:1989", "l5", "latin5", "windows-1254", "x-cp1254"]),
    ("windows-1255", &["cp1255", "windows-1255", "x-cp1255"]),
    ("windows-1256", &["cp1256", "windows-1256", "x-cp1256"]),
    ("windows-1257", &["cp1257", "windows-1257", "x-cp1257"]),
    ("windows-1258", &["cp1258", "windows-1258", "x-cp1258"]),
    ("x-mac-cyrillic", &["x-mac-cyrillic", "x-mac-ukrainian"]),
    ("GBK", &["chinese", "csgb2312", "csiso58gb231280", "gb2312", "gb_2312", "gb_2312-80", "gbk", "iso-ir-58", "x-gbk"]),
    ("gb18030", &["gb18030"]),
    ("Big5", &["big5", "big5-hkscs", "cn-big5", "csbig5", "x-x-big5"]),
    ("EUC-JP", &["cseucpkdfmtjapanese", "euc-jp", "x-euc-jp"]),
    ("ISO-2022-JP", &["csiso2022jp", "iso-2022-jp"]),
    ("Shift_JIS", &["csshiftjis", "ms932", "ms_kanji", "shift-jis", "shift_jis", "sjis", "windows-31j", "x-sjis"]),
    ("EUC-KR", &["cseuckr", "csksc56011987", "euc-kr", "iso-ir-149", "korean", "ks_c_5601-1987", "ks_c_5601-1989", "ksc5601", "ksc_5601", "windows-949"]),
    ("replacement", &["csiso2022kr", "hz-gb-2312", "iso-2022-cn", "iso-2022-cn-ext", "iso-2022-kr"]),
];

/// Decoded HTML text with the chosen encoding.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DecodedHtml {
    /// Decoded text.
    pub text: String,
    /// Encoding used for decoding.
    pub encoding: TextEncoding,
    /// Whether a UTF-8 byte order mark was removed.
    pub had_bom: bool,
}

/// A decoding failure.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DecodeError {
    /// The input starts with a UTF-16 byte order mark, which is not supported.
    UnsupportedBom,
}

impl fmt::Display for DecodeError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnsupportedBom => formatter.write_str("UTF-16 HTML input is not supported"),
        }
    }
}

impl std::error::Error for DecodeError {}

/// Decodes HTML bytes with BOM and `<meta charset>` sniffing.
///
/// The detector reads at most the first 1024 bytes. An unknown charset label is
/// ignored and the Windows-1252 fallback is used.
pub fn decode_html(bytes: &[u8]) -> Result<DecodedHtml, DecodeError> {
    decode_html_with_charset(bytes, None)
}

/// Decodes HTML bytes with an optional transport charset hint.
///
/// A byte order mark wins over the hint, the hint wins over `<meta charset>`,
/// and an unknown hint is ignored. This order follows HTML encoding sniffing.
pub fn decode_html_with_charset(
    bytes: &[u8],
    charset: Option<&str>,
) -> Result<DecodedHtml, DecodeError> {
    let (bytes, had_bom) = if let Some(rest) = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]) {
        (rest, true)
    } else if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        return Err(DecodeError::UnsupportedBom);
    } else {
        (bytes, false)
    };

    let encoding = if had_bom {
        TextEncoding::Utf8
    } else if let Some(encoding) = charset.and_then(TextEncoding::from_label) {
        encoding
    } else {
        sniff_meta_charset(bytes).unwrap_or(TextEncoding::Windows1252)
    };
    let text = match encoding {
        TextEncoding::Utf8 => String::from_utf8_lossy(bytes).into_owned(),
        TextEncoding::Windows1252 => decode_windows_1252(bytes),
    };
    Ok(DecodedHtml {
        text,
        encoding,
        had_bom,
    })
}

fn sniff_meta_charset(bytes: &[u8]) -> Option<TextEncoding> {
    let end = bytes.len().min(1024);
    let prefix: Vec<u8> = bytes[..end].to_ascii_lowercase();
    let mut index = 0;
    while index < prefix.len() {
        if prefix[index..].starts_with(b"<!--") {
            let comment_end = find_subslice(&prefix[index + 4..], b"-->")?;
            index += 4 + comment_end + 3;
            continue;
        }
        if starts_with_tag(&prefix[index..], b"script") {
            index = skip_element(&prefix, index, b"script");
            continue;
        }
        if starts_with_tag(&prefix[index..], b"style") {
            index = skip_element(&prefix, index, b"style");
            continue;
        }
        if starts_with_tag(&prefix[index..], b"meta") {
            let tag_end = prefix[index..]
                .iter()
                .position(|byte| *byte == b'>')
                .map_or(prefix.len(), |offset| index + offset);
            if let Some(label) = charset_label(&prefix[index..tag_end]) {
                if let Some(encoding) = encoding_from_label(&label) {
                    return Some(encoding);
                }
            }
            index = tag_end.saturating_add(1);
            continue;
        }
        index += 1;
    }
    None
}

fn starts_with_tag(input: &[u8], name: &[u8]) -> bool {
    input
        .strip_prefix(b"<")
        .and_then(|rest| rest.get(..name.len()))
        .is_some_and(|candidate| candidate == name)
}

fn skip_element(input: &[u8], start: usize, name: &[u8]) -> usize {
    let Some(tag_end) = input[start..]
        .iter()
        .position(|byte| *byte == b'>')
        .map(|offset| start + offset)
    else {
        return input.len();
    };
    let mut closing = Vec::with_capacity(name.len() + 2);
    closing.extend_from_slice(b"</");
    closing.extend_from_slice(name);
    let Some(relative) = find_subslice(&input[tag_end + 1..], &closing) else {
        return input.len();
    };
    let closing_start = tag_end + 1 + relative;
    input[closing_start..]
        .iter()
        .position(|byte| *byte == b'>')
        .map_or(input.len(), |offset| closing_start + offset + 1)
}

fn charset_label(tag: &[u8]) -> Option<String> {
    let mut search = 0;
    while let Some(position) = find_subslice(&tag[search..], b"charset") {
        let mut index = search + position + "charset".len();
        while tag
            .get(index)
            .is_some_and(|byte| byte.is_ascii_whitespace())
        {
            index += 1;
        }
        if tag.get(index) != Some(&b'=') {
            search = index;
            continue;
        }
        index += 1;
        while tag
            .get(index)
            .is_some_and(|byte| byte.is_ascii_whitespace())
        {
            index += 1;
        }
        if tag
            .get(index)
            .is_some_and(|byte| *byte == b'"' || *byte == b'\'')
        {
            index += 1;
        }
        let start = index;
        while tag.get(index).is_some_and(|byte| {
            !byte.is_ascii_whitespace() && !matches!(byte, b';' | b'"' | b'\'' | b'>')
        }) {
            index += 1;
        }
        if index > start {
            return Some(String::from_utf8_lossy(&tag[start..index]).into_owned());
        }
        search = start.max(search + 1);
    }
    None
}

fn encoding_from_label(label: &str) -> Option<TextEncoding> {
    TextEncoding::from_label(label)
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

fn decode_windows_1252(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len());
    for &byte in bytes {
        let character = if (0x80..=0x9f).contains(&byte) {
            windows_1252_character(byte)
        } else {
            char::from(byte)
        };
        output.push(character);
    }
    output
}

fn windows_1252_character(byte: u8) -> char {
    match byte {
        0x80 => '\u{20ac}',
        0x82 => '\u{201a}',
        0x83 => '\u{0192}',
        0x84 => '\u{201e}',
        0x85 => '\u{2026}',
        0x86 => '\u{2020}',
        0x87 => '\u{2021}',
        0x88 => '\u{02c6}',
        0x89 => '\u{2030}',
        0x8a => '\u{0160}',
        0x8b => '\u{2039}',
        0x8c => '\u{0152}',
        0x8e => '\u{017d}',
        0x91 => '\u{2018}',
        0x92 => '\u{2019}',
        0x93 => '\u{201c}',
        0x94 => '\u{201d}',
        0x95 => '\u{2022}',
        0x96 => '\u{2013}',
        0x97 => '\u{2014}',
        0x98 => '\u{02dc}',
        0x99 => '\u{2122}',
        0x9a => '\u{0161}',
        0x9b => '\u{203a}',
        0x9c => '\u{0153}',
        0x9e => '\u{017e}',
        0x9f => '\u{0178}',
        _ => char::from(byte),
    }
}
