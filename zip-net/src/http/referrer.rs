use super::*;

/// How much of the page URL a request tells the servers it reaches.
///
/// The names are the ones of the Fetch standard, so a page that sets
/// `referrerPolicy` passes its value here unchanged. An empty or unknown name
/// reads as the default, `strict-origin-when-cross-origin`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) enum ReferrerPolicy {
    /// Sends no `Referer`.
    NoReferrer,
    /// Sends the URL, except towards a less safe scheme.
    NoReferrerWhenDowngrade,
    /// Sends the origin only.
    Origin,
    /// Sends the origin when the target is another origin.
    OriginWhenCrossOrigin,
    /// Sends the URL to the same origin only.
    SameOrigin,
    /// Sends the origin, except towards a less safe scheme.
    StrictOrigin,
    /// Sends the URL to the same origin and the origin otherwise.
    #[default]
    StrictOriginWhenCrossOrigin,
    /// Always sends the URL.
    UnsafeUrl,
}

impl ReferrerPolicy {
    /// Reads a `Referrer-Policy` field, an element `referrerpolicy` or a
    /// `referrerPolicy` member.
    ///
    /// A field carries a list of tokens separated by commas. The last
    /// recognized token wins, an unknown token is ignored, and a token that is
    /// not a valid HTTP token (two words, for example) rejects the whole field
    /// and gives the default policy. The legacy meta value
    /// `origin-when-crossorigin` is the `origin-when-cross-origin` policy.
    pub(super) fn parse(name: &str) -> Self {
        let mut chosen = None;
        for part in name.split(',') {
            let token = part.trim();
            if token.is_empty() {
                continue;
            }
            if !is_policy_token(token) {
                return Self::default();
            }
            match token.to_ascii_lowercase().as_str() {
                "no-referrer" => chosen = Some(Self::NoReferrer),
                "no-referrer-when-downgrade" => chosen = Some(Self::NoReferrerWhenDowngrade),
                "origin" => chosen = Some(Self::Origin),
                "origin-when-cross-origin" | "origin-when-crossorigin" => {
                    chosen = Some(Self::OriginWhenCrossOrigin)
                }
                "same-origin" => chosen = Some(Self::SameOrigin),
                "strict-origin" => chosen = Some(Self::StrictOrigin),
                "strict-origin-when-cross-origin" => {
                    chosen = Some(Self::StrictOriginWhenCrossOrigin)
                }
                "unsafe-url" => chosen = Some(Self::UnsafeUrl),
                _ => {}
            }
        }
        chosen.unwrap_or_default()
    }

    /// Returns the `Referer` value for one hop, or `None` for no field.
    ///
    /// `page` is the URL of the document that made the request, and `target`
    /// the URL of the hop. A policy that names the origin sends it with a
    /// trailing slash, as the standard serializes it.
    pub(super) fn referrer_for(self, page: &Url, target: &Url) -> Option<String> {
        if !matches!(page.scheme(), "http" | "https" | "ws" | "wss") {
            return None;
        }
        let downgrade = page.scheme() == "https" && target.scheme() == "http";
        let same_origin = page.origin() == target.origin();
        let value = match self {
            Self::NoReferrer => None,
            Self::NoReferrerWhenDowngrade => (!downgrade).then(|| stripped(page)),
            Self::Origin => Some(origin(page)),
            Self::OriginWhenCrossOrigin => Some(if same_origin {
                stripped(page)
            } else {
                origin(page)
            }),
            Self::SameOrigin => same_origin.then(|| stripped(page)),
            Self::StrictOrigin => (!downgrade).then(|| origin(page)),
            Self::StrictOriginWhenCrossOrigin => {
                if same_origin {
                    Some(stripped(page))
                } else if downgrade {
                    None
                } else {
                    Some(origin(page))
                }
            }
            Self::UnsafeUrl => Some(stripped(page)),
        }?;
        // A referrer over 4096 bytes is cut back to the origin of the page, as
        // the Fetch standard says. The `4K`, `4K+1` and `4K-1` cases gate the
        // boundary.
        if value.len() > 4096 {
            return page.origin().map(|origin| format!("{origin}/"));
        }
        Some(value)
    }
}

/// Reports whether one referrer policy token is a valid HTTP token.
fn is_policy_token(value: &str) -> bool {
    value
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&byte))
}

/// Returns the `Referer` value of a request from `page_url` to `target_url`
/// under `policy`, or `None` when the request carries no referrer.
///
/// This is the one copy of the strip rules: `zip-js` uses it for
/// `document.referrer` and the HTTP client uses it for the `Referer` field, so
/// the two always agree. A page URL with a local scheme sends no referrer.
#[must_use]
pub fn referrer_for(page_url: &str, policy: &str, target_url: &str) -> Option<String> {
    let page = Url::parse(page_url).ok()?;
    if !matches!(page.scheme(), "http" | "https" | "ws" | "wss") {
        return None;
    }
    let target = Url::parse(target_url).ok()?;
    ReferrerPolicy::parse(policy).referrer_for(&page, &target)
}

/// Returns the URL of `page` without its fragment, as `Referer` sends it.
pub(super) fn stripped(page: &Url) -> String {
    let text = page.as_str();
    let head = text.split('#').next().unwrap_or(text);
    // The standard drops the credentials of a referrer URL.
    if page.username().is_none() {
        return head.to_owned();
    }
    let Some((scheme, rest)) = head.split_once("//") else {
        return head.to_owned();
    };
    match rest.find('@') {
        Some(at) => format!("{scheme}//{}", &rest[at + 1..]),
        None => head.to_owned(),
    }
}

/// Returns the origin of `page` with a trailing slash, as `Referer` sends it.
pub(super) fn origin(page: &Url) -> String {
    match page.origin() {
        Some(origin) => format!("{origin}/"),
        None => String::new(),
    }
}

/// Sets the `Origin` field of one request for its current URL.
///
/// The standard sends `Origin` when the request crosses an origin, whatever
/// the method, and the value is always the origin of the document, never the
/// one of the hop. The first hop of a same-origin request carries it when the
/// method is not `GET` or `HEAD`, as `fetch/api/basic/request-headers.any.js`
/// checks; a redirected same-origin hop carries none. A request whose chain
/// left the origin of the document and came back carries `null`, because the
/// standard taints the origin of such a request.
pub(super) fn apply_origin(
    request: &mut HttpRequest,
    page_origin: Option<&str>,
    tainted: bool,
    redirected: bool,
) {
    let Some(page_origin) = page_origin else {
        return;
    };
    let cross = request.url().origin().as_deref() != Some(page_origin);
    let method = request.method();
    let first_same_origin = !redirected && method != "GET" && method != "HEAD";
    let mut next = request.clone();
    next.remove_header("origin");
    if tainted {
        next = next.with_header("origin", "null");
    } else if cross {
        // A CORS request sends the origin of the page; a no-CORS request that
        // crosses an origin sends the opaque origin `null`.
        if request.mode() == RequestMode::NoCors && method != "GET" && method != "HEAD" {
            next = next.with_header("origin", "null");
        } else {
            next = next.with_header("origin", page_origin);
        }
    } else if first_same_origin {
        next = next.with_header("origin", page_origin);
    }
    *request = next;
}

pub(super) fn apply_referrer(
    request: &mut HttpRequest,
    current: &mut Option<String>,
    policy: ReferrerPolicy,
) {
    // The referrer of a hop comes from the referrer of the hop before it, not
    // from the page: once a policy emptied it, no later policy brings it back.
    let value = match current.as_deref() {
        Some(text) => Url::parse(text)
            .ok()
            .and_then(|page| policy.referrer_for(&page, request.url())),
        None => None,
    };
    *current = value;
    let mut next = request.clone();
    next.remove_header("referer");
    if let Some(value) = current.as_deref() {
        next = next.with_header("referer", value);
    }
    *request = next;
}
