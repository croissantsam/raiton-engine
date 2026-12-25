//! Decoder for WOFF 1.0 font files.
//!
//! A WOFF file holds the same tables as an sfnt file, zlib-compressed or not.
//! The decoder rebuilds an sfnt byte stream that `ttf-parser` reads as an
//! OpenType or TrueType file. A malformed file returns `None`.

/// Decodes WOFF 1.0 `data` into an sfnt file.
pub(crate) fn decode(data: &[u8]) -> Option<Vec<u8>> {
    if data.len() < 44 || &data[0..4] != b"wOFF" {
        return None;
    }
    let flavor = u32::from_be_bytes(data[4..8].try_into().ok()?);
    let num_tables = usize::from(u16::from_be_bytes(data[12..14].try_into().ok()?));
    let directory_end = 44usize.checked_add(num_tables.checked_mul(20)?)?;
    if num_tables == 0 || data.len() < directory_end {
        return None;
    }
    let mut tables: Vec<(u32, u32, Vec<u8>)> = Vec::with_capacity(num_tables);
    for index in 0..num_tables {
        let offset = 44 + index * 20;
        let entry = data.get(offset..offset + 20)?;
        let tag = u32::from_be_bytes(entry[0..4].try_into().ok()?);
        let table_offset = u32::from_be_bytes(entry[4..8].try_into().ok()?) as usize;
        let compressed_length = u32::from_be_bytes(entry[8..12].try_into().ok()?) as usize;
        let original_length = u32::from_be_bytes(entry[12..16].try_into().ok()?) as usize;
        let checksum = u32::from_be_bytes(entry[16..20].try_into().ok()?);
        let end = table_offset.checked_add(compressed_length)?;
        let raw = data.get(table_offset..end)?;
        let bytes = if compressed_length < original_length {
            miniz_oxide::inflate::decompress_to_vec_zlib(raw).ok()?
        } else {
            raw.to_vec()
        };
        if bytes.len() != original_length {
            return None;
        }
        tables.push((tag, checksum, bytes));
    }
    tables.sort_by_key(|(tag, _, _)| *tag);

    let header_size = 12usize.checked_add(num_tables.checked_mul(16)?)?;
    let mut out = Vec::with_capacity(header_size);
    out.extend_from_slice(&flavor.to_be_bytes());
    out.extend_from_slice(&(num_tables as u16).to_be_bytes());
    let mut search_range = 1usize;
    let mut entry_selector = 0u16;
    while search_range * 2 <= num_tables {
        search_range *= 2;
        entry_selector += 1;
    }
    let search_range = (search_range * 16) as u16;
    let range_shift = (num_tables * 16) as u16 - search_range;
    out.extend_from_slice(&search_range.to_be_bytes());
    out.extend_from_slice(&entry_selector.to_be_bytes());
    out.extend_from_slice(&range_shift.to_be_bytes());

    let mut offset = header_size;
    for (tag, checksum, bytes) in &tables {
        out.extend_from_slice(&tag.to_be_bytes());
        out.extend_from_slice(&checksum.to_be_bytes());
        out.extend_from_slice(&(offset as u32).to_be_bytes());
        out.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
        offset += (bytes.len() + 3) & !3;
    }
    for (_, _, bytes) in &tables {
        out.extend_from_slice(bytes);
        let padding = (4 - (bytes.len() % 4)) % 4;
        out.resize(out.len() + padding, 0);
    }
    Some(out)
}
