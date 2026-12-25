//! Encodings the WebSocket responder needs: pickle, SHA-1 and base64.

/// Formats a 20-byte digest as lowercase hex, for the stash file name.
pub(super) struct Uint20(pub(super) [u8; 20]);

impl std::fmt::LowerHex for Uint20 {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        for byte in self.0 {
            write!(formatter, "{byte:02x}")?;
        }
        Ok(())
    }
}

/// Encodes a byte string as a Python protocol 4 pickle of a `str`.
pub(super) fn pickle_string(value: &str) -> Vec<u8> {
    let bytes = value.as_bytes();
    let mut body = Vec::new();
    if bytes.len() < 256 {
        body.push(0x8c);
        body.push(bytes.len() as u8);
    } else {
        body.push(0x58);
        body.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    }
    body.extend_from_slice(bytes);
    body.push(0x94);
    body.push(0x2e);
    let mut out = vec![0x80, 0x04, 0x95];
    out.extend_from_slice(&(body.len() as u64).to_le_bytes());
    out.extend_from_slice(&body);
    out
}

/// Decodes a Python protocol 4 pickle of a `str`.
pub(super) fn unpickle_string(raw: &[u8]) -> Option<String> {
    let mut position = 0;
    if raw.starts_with(&[0x80, 0x04, 0x95]) {
        position = 11;
    } else if raw.starts_with(&[0x80, 0x04]) {
        position = 2;
    }
    match raw.get(position)? {
        0x8c => {
            let length = usize::from(*raw.get(position + 1)?);
            let start = position + 2;
            String::from_utf8(raw.get(start..start + length)?.to_vec()).ok()
        }
        0x58 => {
            let length =
                u32::from_le_bytes(raw.get(position + 1..position + 5)?.try_into().ok()?) as usize;
            let start = position + 5;
            String::from_utf8(raw.get(start..start + length)?.to_vec()).ok()
        }
        _ => Some(
            String::from_utf8_lossy(raw)
                .trim()
                .trim_matches(['\'', '"'])
                .to_owned(),
        ),
    }
}

/// Returns the SHA-1 digest of `data`.
pub(super) fn sha1(data: &[u8]) -> [u8; 20] {
    let mut data = data.to_vec();
    let bit_length = (data.len() as u64) * 8;
    data.push(0x80);
    while data.len() % 64 != 56 {
        data.push(0);
    }
    data.extend_from_slice(&bit_length.to_be_bytes());
    let mut h: [u32; 5] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
    for block in data.chunks_exact(64) {
        let mut w = [0u32; 80];
        for (index, word) in w.iter_mut().take(16).enumerate() {
            *word = u32::from_be_bytes([
                block[index * 4],
                block[index * 4 + 1],
                block[index * 4 + 2],
                block[index * 4 + 3],
            ]);
        }
        for index in 16..80 {
            w[index] = (w[index - 3] ^ w[index - 8] ^ w[index - 14] ^ w[index - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h[0], h[1], h[2], h[3], h[4]);
        for (index, word) in w.iter().enumerate() {
            let (f, k) = match index {
                0..=19 => ((b & c) | ((!b) & d), 0x5a827999),
                20..=39 => (b ^ c ^ d, 0x6ed9eba1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8f1bbcdc),
                _ => (b ^ c ^ d, 0xca62c1d6),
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
    let mut out = [0u8; 20];
    for (index, value) in h.iter().enumerate() {
        out[index * 4..index * 4 + 4].copy_from_slice(&value.to_be_bytes());
    }
    out
}

/// Encodes bytes with the standard base64 alphabet.
pub(super) fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = chunk.get(1).copied().map(u32::from).unwrap_or(0);
        let b2 = chunk.get(2).copied().map(u32::from).unwrap_or(0);
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 63) as usize] as char);
        out.push(TABLE[((triple >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}
