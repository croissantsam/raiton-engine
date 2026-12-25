//! Document fingerprint for the render cache.

use zip_dom::{Document, NodeId};

/// Hashes the structure, text and attributes of the document.
pub(super) fn document_fingerprint(document: &Document) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    hash_node(document, document.root(), &mut hash);
    hash
}

fn hash_bytes(hash: &mut u64, bytes: &[u8]) {
    for byte in bytes {
        *hash ^= u64::from(*byte);
        *hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
}

fn hash_byte(hash: &mut u64, byte: u8) {
    hash_bytes(hash, &[byte]);
}

fn hash_node(document: &Document, node: NodeId, hash: &mut u64) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(element) = current.as_element() {
        hash_byte(hash, 1);
        hash_bytes(hash, element.qualified_name().as_bytes());
        for attribute in element.attributes() {
            hash_byte(hash, 2);
            hash_bytes(hash, attribute.name().as_bytes());
            hash_byte(hash, 3);
            hash_bytes(hash, attribute.value().as_bytes());
        }
    } else if let Some(text) = current.data().as_text() {
        hash_byte(hash, 4);
        hash_bytes(hash, text.as_bytes());
    } else {
        hash_byte(hash, 5);
    }
    let children = current.children();
    hash_bytes(hash, &(children.len() as u64).to_le_bytes());
    for child in children {
        hash_node(document, *child, hash);
    }
}
