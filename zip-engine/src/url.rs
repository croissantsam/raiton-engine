//! Navigation targets for the current milestone.

use crate::blob::{BlobStore, is_html_media_type};
use crate::error::EngineError;
use std::sync::Arc;
use zip_net::{DataUrl, Url, decode_html_with_charset};

/// A validated navigation target.
pub(crate) struct NavigationTarget {
    pub(crate) url: Arc<str>,
    pub(crate) html: Option<String>,
    /// True when `html` still has to be fetched from a network.
    pub(crate) network: bool,
}

/// Validates a URL and prepares the document source for the navigation.
///
/// `about:blank` loads an empty document. A `data:text/html` URL is decoded,
/// in its percent or its base64 form, and loaded directly. A `blob:` URL reads
/// the document a host registered in `blobs`. An `http:` or `https:` URL is
/// marked for a network fetch in [`load_network_document`]. Other schemes and
/// media types return explicit unsupported errors.
pub(crate) fn prepare_navigation(
    raw: &str,
    blobs: &BlobStore,
) -> Result<NavigationTarget, EngineError> {
    let url = Url::parse(raw).map_err(|_| EngineError::InvalidUrl {
        url: raw.to_owned(),
    })?;

    match url.scheme() {
        "about" => {
            if url.host().is_some()
                || !url.path().eq_ignore_ascii_case("blank")
                || url.query().is_some()
                || url.fragment().is_some()
            {
                return Err(EngineError::UnsupportedUrl {
                    url: raw.trim().to_owned(),
                });
            }
            Ok(NavigationTarget {
                url: Arc::from("about:blank"),
                html: None,
                network: false,
            })
        }
        "data" => {
            let data = match DataUrl::parse(&url) {
                Ok(Some(data)) => data,
                Ok(None) | Err(_) => {
                    return Err(EngineError::InvalidUrl {
                        url: raw.to_owned(),
                    });
                }
            };
            if !data.is_html() {
                return Err(EngineError::UnsupportedUrl {
                    url: raw.trim().to_owned(),
                });
            }
            let decoded = decode_html_with_charset(data.bytes(), data.charset()).map_err(|_| {
                EngineError::UnsupportedUrl {
                    url: raw.trim().to_owned(),
                }
            })?;
            Ok(NavigationTarget {
                url: Arc::from(url.as_str()),
                html: Some(decoded.text),
                network: false,
            })
        }
        "http" | "https" => Ok(NavigationTarget {
            url: Arc::from(url.as_str()),
            html: None,
            network: true,
        }),
        "blob" => {
            let address = url.as_str();
            let document = blobs.get(address).ok_or_else(|| EngineError::UnknownBlob {
                url: address.to_owned(),
            })?;
            if !is_html_media_type(document.media_type()) {
                return Err(EngineError::UnsupportedUrl {
                    url: raw.trim().to_owned(),
                });
            }
            let decoded = decode_html_with_charset(
                document.bytes(),
                charset_parameter(document.media_type()),
            )
            .map_err(|_| EngineError::UnsupportedUrl {
                url: raw.trim().to_owned(),
            })?;
            Ok(NavigationTarget {
                url: Arc::from(address),
                html: Some(decoded.text),
                network: false,
            })
        }
        scheme => Err(EngineError::UnsupportedScheme {
            scheme: scheme.to_owned(),
        }),
    }
}

/// Returns the `charset` parameter of the `Content-Type` response field.
pub(crate) fn content_type_charset(headers: &[(String, String)]) -> Option<&str> {
    headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-type"))
        .and_then(|(_, value)| charset_parameter(value))
}

/// Returns the `charset` parameter of a media type, in lowercase.
fn charset_parameter(media_type: &str) -> Option<&str> {
    media_type.split(';').skip(1).find_map(|parameter| {
        let (name, value) = parameter.split_once('=')?;
        if !name.trim().eq_ignore_ascii_case("charset") {
            return None;
        }
        let value = value.trim().trim_matches(|character| character == '"');
        (!value.is_empty()).then_some(value)
    })
}
