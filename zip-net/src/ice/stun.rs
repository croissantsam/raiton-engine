//! The small STUN subset that ICE connectivity checks need.
//!
//! Only Binding requests, success responses and error responses are encoded
//! and decoded, with the attributes ICE uses: `USERNAME`, `PRIORITY`,
//! `USE-CANDIDATE`, `ICE-CONTROLLING`, `ICE-CONTROLLED`, `ERROR-CODE`,
//! `MESSAGE-INTEGRITY` (HMAC-SHA1) and `FINGERPRINT` (CRC-32). TURN and
//! other STUN usages are out of scope.

const MAGIC_COOKIE: u32 = 0x2112_A442;
const HEADER_LEN: usize = 20;

/// A Binding request.
pub const KIND_REQUEST: u16 = 0x0001;
/// A Binding success response.
pub const KIND_RESPONSE: u16 = 0x0101;

const ATTR_USERNAME: u16 = 0x0006;
const ATTR_MESSAGE_INTEGRITY: u16 = 0x0008;
const ATTR_ERROR_CODE: u16 = 0x0009;
const ATTR_PRIORITY: u16 = 0x0024;
const ATTR_USE_CANDIDATE: u16 = 0x0025;
const ATTR_ICE_CONTROLLED: u16 = 0x8029;
const ATTR_ICE_CONTROLLING: u16 = 0x802A;
const ATTR_FINGERPRINT: u16 = 0x8028;

/// Which role the sender of a Binding request claims.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    /// The controlling agent.
    Controlling,
    /// The controlled agent.
    Controlled,
}

/// One decoded STUN message.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Message {
    /// The message kind, one of the `KIND_*` constants.
    pub kind: u16,
    /// The 96-bit transaction identifier.
    pub tid: [u8; 12],
    /// The `USERNAME` attribute, when present.
    pub username: Option<String>,
    /// The `PRIORITY` attribute, when present.
    pub priority: Option<u32>,
    /// The `ICE-CONTROLLING` tie-breaker, when present.
    pub controlling: Option<u64>,
    /// The `ICE-CONTROLLED` tie-breaker, when present.
    pub controlled: Option<u64>,
    /// Whether the `USE-CANDIDATE` attribute was present.
    pub use_candidate: bool,
    /// The error code of an error response, when present.
    pub error: Option<u16>,
}

impl Message {
    /// Returns the role the message claims, when it carries one.
    #[must_use]
    pub fn role(&self) -> Option<(Role, u64)> {
        if let Some(tie) = self.controlling {
            Some((Role::Controlling, tie))
        } else {
            self.controlled.map(|tie| (Role::Controlled, tie))
        }
    }
}

/// Encodes one Binding request.
///
/// `password` keys the `MESSAGE-INTEGRITY` attribute with HMAC-SHA1.
#[must_use]
pub fn encode_request(
    tid: [u8; 12],
    username: &str,
    priority: u32,
    role: Role,
    tie_breaker: u64,
    use_candidate: bool,
    password: &str,
) -> Vec<u8> {
    let mut out = header(KIND_REQUEST, tid);
    let mut attributes = Vec::new();
    put(&mut attributes, ATTR_USERNAME, username.as_bytes());
    put(&mut attributes, ATTR_PRIORITY, &priority.to_be_bytes());
    let role_type = match role {
        Role::Controlling => ATTR_ICE_CONTROLLING,
        Role::Controlled => ATTR_ICE_CONTROLLED,
    };
    put(&mut attributes, role_type, &tie_breaker.to_be_bytes());
    if use_candidate {
        put(&mut attributes, ATTR_USE_CANDIDATE, &[]);
    }
    out.extend_from_slice(&attributes);
    finish(&mut out, password);
    out
}

/// Encodes one Binding success response for the transaction `tid`.
#[must_use]
pub fn encode_success(tid: [u8; 12], password: &str) -> Vec<u8> {
    let mut out = header(KIND_RESPONSE, tid);
    finish(&mut out, password);
    out
}

/// Decodes one STUN message. Returns `None` for a malformed datagram.
#[must_use]
pub fn decode(raw: &[u8]) -> Option<Message> {
    if raw.len() < HEADER_LEN {
        return None;
    }
    let kind = u16::from_be_bytes([raw[0], raw[1]]);
    let length = usize::from(u16::from_be_bytes([raw[2], raw[3]]));
    let cookie = u32::from_be_bytes([raw[4], raw[5], raw[6], raw[7]]);
    if cookie != MAGIC_COOKIE || raw.len() < HEADER_LEN + length {
        return None;
    }
    let mut tid = [0u8; 12];
    tid.copy_from_slice(&raw[8..20]);
    let mut message = Message {
        kind,
        tid,
        username: None,
        priority: None,
        controlling: None,
        controlled: None,
        use_candidate: false,
        error: None,
    };
    let end = HEADER_LEN + length;
    let mut offset = HEADER_LEN;
    while offset + 4 <= end {
        let attr_type = u16::from_be_bytes([raw[offset], raw[offset + 1]]);
        let attr_len = usize::from(u16::from_be_bytes([raw[offset + 2], raw[offset + 3]]));
        let value_start = offset + 4;
        let value_end = value_start.checked_add(attr_len)?;
        if value_end > end {
            return None;
        }
        let value = &raw[value_start..value_end];
        match attr_type {
            ATTR_USERNAME => {
                message.username = Some(String::from_utf8_lossy(value).into_owned());
            }
            ATTR_PRIORITY => {
                if value.len() == 4 {
                    message.priority =
                        Some(u32::from_be_bytes([value[0], value[1], value[2], value[3]]));
                }
            }
            ATTR_ICE_CONTROLLING => {
                if value.len() == 8 {
                    let mut bytes = [0u8; 8];
                    bytes.copy_from_slice(value);
                    message.controlling = Some(u64::from_be_bytes(bytes));
                }
            }
            ATTR_ICE_CONTROLLED => {
                if value.len() == 8 {
                    let mut bytes = [0u8; 8];
                    bytes.copy_from_slice(value);
                    message.controlled = Some(u64::from_be_bytes(bytes));
                }
            }
            ATTR_USE_CANDIDATE => message.use_candidate = true,
            ATTR_ERROR_CODE if value.len() >= 4 => {
                let class = u16::from(value[2] & 0x07);
                let number = u16::from(value[3]);
                message.error = Some(class * 100 + number);
            }
            _ => {}
        }
        let padded = (attr_len + 3) & !3;
        offset = value_start + padded;
    }
    Some(message)
}

/// Builds the 20-byte header of one message.
fn header(kind: u16, tid: [u8; 12]) -> Vec<u8> {
    let mut out = Vec::with_capacity(64);
    out.extend_from_slice(&kind.to_be_bytes());
    out.extend_from_slice(&0u16.to_be_bytes());
    out.extend_from_slice(&MAGIC_COOKIE.to_be_bytes());
    out.extend_from_slice(&tid);
    out
}

/// Appends one padded attribute.
fn put(out: &mut Vec<u8>, attr_type: u16, value: &[u8]) {
    out.extend_from_slice(&attr_type.to_be_bytes());
    let len = u16::try_from(value.len()).unwrap_or(u16::MAX);
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(value);
    while out.len() % 4 != 0 {
        out.push(0);
    }
}

/// Appends `MESSAGE-INTEGRITY` and `FINGERPRINT` to a message.
fn finish(out: &mut Vec<u8>, password: &str) {
    let integrity_len = out.len() - HEADER_LEN + 24;
    let integrity_field = u16::try_from(integrity_len).unwrap_or(0);
    out[2..4].copy_from_slice(&integrity_field.to_be_bytes());
    let mac = hmac_sha1(password.as_bytes(), out);
    put(out, ATTR_MESSAGE_INTEGRITY, &mac);
    let fingerprint_len = out.len() - HEADER_LEN + 8;
    let fingerprint_field = u16::try_from(fingerprint_len).unwrap_or(0);
    out[2..4].copy_from_slice(&fingerprint_field.to_be_bytes());
    let crc = crc32(out) ^ 0x5354_554E;
    put(out, ATTR_FINGERPRINT, &crc.to_be_bytes());
}

/// HMAC-SHA1 of `data` under `key`.
fn hmac_sha1(key: &[u8], data: &[u8]) -> [u8; 20] {
    let mut block = [0u8; 64];
    if key.len() > 64 {
        let digest = sha1(key);
        block[..20].copy_from_slice(&digest);
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let mut inner = Vec::with_capacity(64 + data.len());
    let mut outer = Vec::with_capacity(84);
    for byte in block {
        inner.push(byte ^ 0x36);
        outer.push(byte ^ 0x5c);
    }
    inner.extend_from_slice(data);
    outer.extend_from_slice(&sha1(&inner));
    sha1(&outer)
}

/// SHA-1 of `data`, as RFC 3174 defines it.
fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [
        0x6745_2301,
        0xEFCD_AB89,
        0x98BA_DCFE,
        0x1032_5476,
        0xC3D2_E1F0,
    ];
    let mut message = data.to_vec();
    let bit_len = (data.len() as u64).wrapping_mul(8);
    message.push(0x80);
    while message.len() % 64 != 56 {
        message.push(0);
    }
    message.extend_from_slice(&bit_len.to_be_bytes());
    for chunk in message.chunks_exact(64) {
        let mut w = [0u32; 80];
        for (index, word) in chunk.chunks_exact(4).enumerate() {
            w[index] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
        }
        for index in 16..80 {
            w[index] = (w[index - 3] ^ w[index - 8] ^ w[index - 14] ^ w[index - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h[0], h[1], h[2], h[3], h[4]);
        for (index, word) in w.iter().enumerate() {
            let (f, k) = match index {
                0..=19 => ((b & c) | ((!b) & d), 0x5A82_7999),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDC),
                _ => (b ^ c ^ d, 0xCA62_C1D6),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(*word);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
    }
    let mut digest = [0u8; 20];
    for (index, value) in h.iter().enumerate() {
        digest[index * 4..index * 4 + 4].copy_from_slice(&value.to_be_bytes());
    }
    digest
}

/// CRC-32 of `data`, as IEEE 802.3 defines it.
fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for byte in data {
        crc ^= u32::from(*byte);
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}
