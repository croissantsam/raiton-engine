use crate::bindings::string;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_net::{DataUrl, Url};

/// Builds the request a frame resource asks for from the JS arguments.
pub(super) fn frame_request(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
) -> crate::FrameRequest {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let policy = arguments.get(2).to_rust_string_lossy(scope);
    let method = arguments.get(3).to_rust_string_lossy(scope);
    let content_type = arguments.get(4).to_rust_string_lossy(scope);
    let body = arguments.get(5).to_rust_string_lossy(scope);
    let required_csp = arguments.get(6).to_rust_string_lossy(scope);
    let destination_value = arguments.get(7);
    let destination = if destination_value.is_string() {
        destination_value.to_rust_string_lossy(scope)
    } else {
        String::new()
    };
    let user_activated = arguments.get(8).is_true();
    let storage_access = crate::StorageAccess {
        top_level_origin: arguments.get(9).to_rust_string_lossy(scope),
        document_origin: arguments.get(10).to_rust_string_lossy(scope),
        has_access: arguments.get(11).is_true(),
    };
    crate::FrameRequest {
        url,
        referrer: (!page.is_empty()).then_some(page),
        referrer_policy: if policy.is_empty() {
            "strict-origin-when-cross-origin".to_owned()
        } else {
            policy
        },
        method: if method.is_empty() {
            "GET".to_owned()
        } else {
            method
        },
        content_type: (!content_type.is_empty()).then_some(content_type),
        body: body.chars().map(|character| character as u8).collect(),
        required_csp: (!required_csp.is_empty()).then_some(required_csp),
        destination: if destination.is_empty() {
            "document".to_owned()
        } else {
            destination
        },
        user_activated,
        storage_access,
    }
}

/// Runs `__zipLoadFrameSource`: the text of a frame source, or undefined.
///
/// The engine reads nothing itself, so a host that sets no loader, or that does
/// not know the URL, gives undefined and the frame stays empty.
pub(super) fn load_frame_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let request = frame_request(scope, &arguments);
    if let Some(source) = crate::load_frame_source(&request)
        && let Some(value) = string(scope, &source.text)
    {
        return_value.set(value.into());
    }
}

/// Runs `__zipLoadFrameResource`: the text, response type and final URL of a
/// frame source as an object, or undefined.
pub(super) fn load_frame_resource(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let request = frame_request(scope, &arguments);
    let url = request.url.clone();
    let source = if url.starts_with("data:") {
        Url::parse(&url).ok().and_then(|parsed| {
            DataUrl::parse(&parsed).ok().flatten().map(|data| {
                let text = String::from_utf8_lossy(data.bytes()).into_owned();
                crate::FrameSource {
                    text,
                    content_type: Some(data.content_type().to_owned()),
                    referrer_policy: None,
                    refresh: None,
                    content_security_policy: Vec::new(),
                    content_security_policy_report_only: Vec::new(),
                    x_frame_options: Vec::new(),
                    allow_csp_from: None,
                    reporting_endpoints: None,
                    report_to: None,
                    permissions_policy: None,
                    url: url.clone(),
                    url_list: vec![url.clone()],
                }
            })
        })
    } else {
        crate::load_frame_source(&request)
    };
    let Some(source) = source else {
        return;
    };
    let object = v8::Object::new(scope);
    let Some(text) = string(scope, &source.text) else {
        return;
    };
    let Some(text_key) = string(scope, "text") else {
        return;
    };
    let _ = object.set(scope, text_key.into(), text.into());
    if let Some(content_type) = source.content_type.as_deref()
        && let (Some(key), Some(value)) =
            (string(scope, "contentType"), string(scope, content_type))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(policy) = source.referrer_policy.as_deref()
        && let (Some(key), Some(value)) = (string(scope, "referrerPolicy"), string(scope, policy))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(refresh) = source.refresh.as_deref()
        && let (Some(key), Some(value)) = (string(scope, "refresh"), string(scope, refresh))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if !source.content_security_policy.is_empty()
        && let (Some(key), Some(value)) = (
            string(scope, "contentSecurityPolicy"),
            string(scope, &source.content_security_policy.join("\n")),
        )
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if !source.content_security_policy_report_only.is_empty()
        && let (Some(key), Some(value)) = (
            string(scope, "contentSecurityPolicyReportOnly"),
            string(
                scope,
                &source.content_security_policy_report_only.join("\n"),
            ),
        )
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if !source.x_frame_options.is_empty()
        && let (Some(key), Some(value)) = (
            string(scope, "xFrameOptions"),
            string(scope, &source.x_frame_options.join("\n")),
        )
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(allow) = source.allow_csp_from.as_deref()
        && let (Some(key), Some(value)) = (string(scope, "allowCspFrom"), string(scope, allow))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(endpoints) = source.reporting_endpoints.as_deref()
        && let (Some(key), Some(value)) = (
            string(scope, "reportingEndpoints"),
            string(scope, endpoints),
        )
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(report_to) = source.report_to.as_deref()
        && let (Some(key), Some(value)) = (string(scope, "reportTo"), string(scope, report_to))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(policy) = source.permissions_policy.as_deref()
        && let (Some(key), Some(value)) =
            (string(scope, "permissionsPolicy"), string(scope, policy))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let (Some(key), Some(value)) = (string(scope, "url"), string(scope, &source.url)) {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let (Some(key), Some(value)) = (
        string(scope, "urlList"),
        string(scope, &source.url_list.join("\n")),
    ) {
        let _ = object.set(scope, key.into(), value.into());
    }
    return_value.set(object.into());
}

/// Runs `__zipLoadFrameScriptSource`: the text of a script of a frame.
///
/// A `data:` URL is decoded here; any other URL comes from the host loader.
pub(super) fn load_frame_script_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let text = if url.starts_with("data:") {
        Url::parse(&url)
            .ok()
            .and_then(|parsed| DataUrl::parse(&parsed).ok().flatten())
            .and_then(|data| String::from_utf8(data.bytes().to_vec()).ok())
    } else {
        let request = crate::ScriptRequest {
            url,
            client: {
                let page = arguments.get(1).to_rust_string_lossy(scope);
                (!page.is_empty()).then_some(page)
            },
            referrer: {
                let page = arguments.get(1).to_rust_string_lossy(scope);
                (!page.is_empty()).then_some(page)
            },
            referrer_policy: {
                let policy = arguments.get(2).to_rust_string_lossy(scope);
                if policy.is_empty() {
                    "strict-origin-when-cross-origin".to_owned()
                } else {
                    policy
                }
            },
            credentials: "same-origin".to_owned(),
            destination: "script".to_owned(),
            mode: "no-cors".to_owned(),
            charset: None,
            storage_access: crate::StorageAccess::default(),
        };
        crate::load_script_resource(&request).map(|source| source.text)
    };
    if let Some(text) = text
        && let Some(value) = string(scope, &text)
    {
        return_value.set(value.into());
    }
}
