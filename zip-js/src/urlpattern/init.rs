//! The `URLPatternInit` dictionary and its URL / pattern processing.

use crate::urlpattern::Error;
use crate::urlpattern::canonical::{self, is_special_scheme};
use zip_net::Url;

/// The nine components and `baseURL`, holding an absent or present string.
#[derive(Clone, Debug, Default)]
pub(crate) struct Init {
    pub(crate) protocol: Option<String>,
    pub(crate) username: Option<String>,
    pub(crate) password: Option<String>,
    pub(crate) hostname: Option<String>,
    pub(crate) port: Option<String>,
    pub(crate) pathname: Option<String>,
    pub(crate) search: Option<String>,
    pub(crate) hash: Option<String>,
    pub(crate) base_url: Option<String>,
}

impl Init {
    /// Reads the dictionary members from a JavaScript object.
    pub(crate) fn from_object(
        scope: &mut v8::PinScope<'_, '_>,
        value: v8::Local<'_, v8::Value>,
    ) -> Self {
        let mut init = Init::default();
        let Some(object) = v8::Local::<v8::Object>::try_from(value).ok() else {
            return init;
        };
        let fields = [
            ("protocol", 0usize),
            ("username", 1),
            ("password", 2),
            ("hostname", 3),
            ("port", 4),
            ("pathname", 5),
            ("search", 6),
            ("hash", 7),
            ("baseURL", 8),
        ];
        for (name, index) in fields {
            let Some(key) = v8::String::new(scope, name) else {
                continue;
            };
            let Some(found) = object.get(scope, key.into()) else {
                continue;
            };
            if found.is_undefined() {
                continue;
            }
            let text = found.to_rust_string_lossy(scope);
            match index {
                0 => init.protocol = Some(text),
                1 => init.username = Some(text),
                2 => init.password = Some(text),
                3 => init.hostname = Some(text),
                4 => init.port = Some(text),
                5 => init.pathname = Some(text),
                6 => init.search = Some(text),
                7 => init.hash = Some(text),
                _ => init.base_url = Some(text),
            }
        }
        init
    }
}

/// The two types the process-a-URLPatternInit algorithm takes.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum InitType {
    Pattern,
    Url,
}

fn has_any(init: &Init, names: &[&str]) -> bool {
    names.iter().any(|name| match *name {
        "protocol" => init.protocol.is_some(),
        "hostname" => init.hostname.is_some(),
        "port" => init.port.is_some(),
        "username" => init.username.is_some(),
        "password" => init.password.is_some(),
        "pathname" => init.pathname.is_some(),
        "search" => init.search.is_some(),
        "hash" => init.hash.is_some(),
        _ => false,
    })
}

fn base_url_string(input: &str, kind: InitType) -> String {
    match kind {
        InitType::Pattern => canonical::escape_pattern_string(input),
        InitType::Url => input.to_owned(),
    }
}

fn is_absolute_pathname(input: &str, kind: InitType) -> bool {
    if input.is_empty() {
        return false;
    }
    if input.starts_with('/') {
        return true;
    }
    if kind == InitType::Url {
        return false;
    }
    let chars: Vec<char> = input.chars().take(2).collect();
    if chars.len() < 2 {
        return false;
    }
    (chars[0] == '\\' || chars[0] == '{') && chars[1] == '/'
}

fn has_opaque_path(url: &Url) -> bool {
    !url.path().starts_with('/')
}

/// Runs the spec's process a URLPatternInit algorithm.
pub(crate) fn process(init: &Init, kind: InitType) -> Result<Init, Error> {
    let mut result = Init::default();
    if kind == InitType::Url {
        result.protocol = Some(String::new());
        result.username = Some(String::new());
        result.password = Some(String::new());
        result.hostname = Some(String::new());
        result.port = Some(String::new());
        result.pathname = Some(String::new());
        result.search = Some(String::new());
        result.hash = Some(String::new());
    }
    let mut base: Option<Url> = None;
    if let Some(base_text) = &init.base_url {
        let parsed = Url::parse(base_text).map_err(|_| Error)?;
        base = Some(parsed);
    }
    if let Some(url) = &base {
        if init.protocol.is_none() {
            result.protocol = Some(base_url_string(url.scheme(), kind));
        }
        if kind != InitType::Pattern
            && !has_any(init, &["protocol", "hostname", "port", "username"])
        {
            result.username = Some(base_url_string(url.username().unwrap_or(""), kind));
        }
        if kind != InitType::Pattern
            && !has_any(
                init,
                &["protocol", "hostname", "port", "username", "password"],
            )
        {
            result.password = Some(base_url_string(url.password().unwrap_or(""), kind));
        }
        if !has_any(init, &["protocol", "hostname"]) {
            let host = url.host().unwrap_or("");
            result.hostname = Some(base_url_string(host, kind));
        }
        if !has_any(init, &["protocol", "hostname", "port"]) {
            result.port = Some(url.port().map(|port| port.to_string()).unwrap_or_default());
        }
        if !has_any(init, &["protocol", "hostname", "port", "pathname"]) {
            result.pathname = Some(base_url_string(url.path(), kind));
        }
        if !has_any(
            init,
            &["protocol", "hostname", "port", "pathname", "search"],
        ) {
            result.search = Some(base_url_string(url.query().unwrap_or(""), kind));
        }
        if !has_any(
            init,
            &["protocol", "hostname", "port", "pathname", "search", "hash"],
        ) {
            result.hash = Some(base_url_string(url.fragment().unwrap_or(""), kind));
        }
    }
    if let Some(protocol) = &init.protocol {
        let stripped = protocol.strip_suffix(':').unwrap_or(protocol);
        result.protocol = Some(match kind {
            InitType::Pattern => stripped.to_owned(),
            InitType::Url => canonical::protocol(stripped)?,
        });
    }
    if let Some(username) = &init.username {
        result.username = Some(match kind {
            InitType::Pattern => username.clone(),
            InitType::Url => canonical::userinfo(username),
        });
    }
    if let Some(password) = &init.password {
        result.password = Some(match kind {
            InitType::Pattern => password.clone(),
            InitType::Url => canonical::userinfo(password),
        });
    }
    if let Some(hostname) = &init.hostname {
        result.hostname = Some(match kind {
            InitType::Pattern => hostname.clone(),
            InitType::Url => canonical::hostname(hostname)?,
        });
    }
    let result_protocol = result.protocol.clone().unwrap_or_default();
    if let Some(port) = &init.port {
        result.port = Some(match kind {
            InitType::Pattern => port.clone(),
            InitType::Url => canonical::port(port, Some(&result_protocol))?,
        });
    }
    if let Some(pathname) = &init.pathname {
        let mut pathname = pathname.clone();
        if let Some(url) = &base
            && !has_opaque_path(url)
            && !is_absolute_pathname(&pathname, kind)
        {
            let base_path = base_url_string(url.path(), kind);
            if let Some(slash) = base_path.rfind('/') {
                let mut joined = base_path[..=slash].to_owned();
                joined.push_str(&pathname);
                pathname = joined;
            }
        }
        result.pathname = Some(match kind {
            InitType::Pattern => pathname,
            InitType::Url => {
                if result_protocol.is_empty() || is_special_scheme(&result_protocol) {
                    canonical::pathname(&pathname)?
                } else {
                    canonical::opaque_pathname(&pathname)
                }
            }
        });
    }
    if let Some(search) = &init.search {
        let stripped = search.strip_prefix('?').unwrap_or(search);
        result.search = Some(match kind {
            InitType::Pattern => stripped.to_owned(),
            InitType::Url => canonical::search(stripped),
        });
    }
    if let Some(hash) = &init.hash {
        let stripped = hash.strip_prefix('#').unwrap_or(hash);
        result.hash = Some(match kind {
            InitType::Pattern => stripped.to_owned(),
            InitType::Url => canonical::hash(stripped),
        });
    }
    Ok(result)
}
