//! The compiled URL pattern: compilation, matching, generation and comparison.

use crate::urlpattern::Error;
use crate::urlpattern::canonical::{is_default_port, is_special_scheme};
use crate::urlpattern::init::{Init, InitType};
use crate::urlpattern::parser::{
    Encoder, Options, Part, PartKind, generate_pattern_string, generate_regexp, parse,
};
use std::pin::pin;
use v8::{Local, PinScope, RegExp, RegExpCreationFlags};

/// One of the eight URL components of a URL pattern.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ComponentKind {
    Protocol,
    Username,
    Password,
    Hostname,
    Port,
    Pathname,
    Search,
    Hash,
}

impl ComponentKind {
    pub(crate) const ALL: [Self; 8] = [
        Self::Protocol,
        Self::Username,
        Self::Password,
        Self::Hostname,
        Self::Port,
        Self::Pathname,
        Self::Search,
        Self::Hash,
    ];

    pub(crate) fn from_name(name: &str) -> Option<Self> {
        match name {
            "protocol" => Some(Self::Protocol),
            "username" => Some(Self::Username),
            "password" => Some(Self::Password),
            "hostname" => Some(Self::Hostname),
            "port" => Some(Self::Port),
            "pathname" => Some(Self::Pathname),
            "search" => Some(Self::Search),
            "hash" => Some(Self::Hash),
            _ => None,
        }
    }

    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Protocol => "protocol",
            Self::Username => "username",
            Self::Password => "password",
            Self::Hostname => "hostname",
            Self::Port => "port",
            Self::Pathname => "pathname",
            Self::Search => "search",
            Self::Hash => "hash",
        }
    }
}

/// One compiled component.
#[derive(Clone, Debug)]
pub(crate) struct Component {
    pub(crate) pattern_string: String,
    pub(crate) regexp_source: String,
    pub(crate) group_names: Vec<String>,
    pub(crate) has_regexp_groups: bool,
    pub(crate) parts: Vec<Part>,
    pub(crate) options: Options,
    pub(crate) encoder: Encoder,
    pub(crate) ignore_case: bool,
}

/// A compiled URL pattern.
#[derive(Clone, Debug)]
pub(crate) struct Pattern {
    components: [Component; 8],
}

/// One component match result.
pub(crate) struct ComponentMatch {
    pub(crate) input: String,
    pub(crate) groups: Vec<(String, Option<String>)>,
}

fn flags(ignore_case: bool) -> RegExpCreationFlags {
    let mut flags = RegExpCreationFlags::UNICODE_SETS;
    if ignore_case {
        flags |= RegExpCreationFlags::IGNORE_CASE;
    }
    flags
}

fn regexp_is_valid(scope: &mut PinScope<'_, '_>, source: &str, ignore_case: bool) -> bool {
    let try_catch = pin!(v8::TryCatch::new(scope));
    let mut try_catch = try_catch.init();
    let Some(pattern) = v8::String::new(&try_catch, source) else {
        return false;
    };
    let created = RegExp::new(&try_catch, pattern, flags(ignore_case)).is_some();
    if try_catch.has_caught() {
        try_catch.reset();
        return false;
    }
    created
}

fn regexp_exec<'s>(
    scope: &mut PinScope<'s, '_>,
    source: &str,
    ignore_case: bool,
    subject: &str,
) -> Option<Local<'s, v8::Object>> {
    let pattern = v8::String::new(scope, source)?;
    let regexp = RegExp::new(scope, pattern, flags(ignore_case))?;
    let subject = v8::String::new(scope, subject)?;
    let result = regexp.exec(scope, subject)?;
    if result.is_null() {
        return None;
    }
    Some(result)
}

/// Compiles one component pattern string.
pub(crate) fn compile_component(
    scope: &mut PinScope<'_, '_>,
    input: &str,
    encoder: Encoder,
    options: Options,
    _kind: ComponentKind,
) -> Result<Component, Error> {
    let parts = parse(input, options, encoder)?;
    let (regexp_source, group_names) = generate_regexp(&parts, options);
    if !regexp_is_valid(scope, &regexp_source, options.ignore_case) {
        return Err(Error);
    }
    let pattern_string = generate_pattern_string(&parts, options);
    let has_regexp_groups = parts.iter().any(|part| part.kind == PartKind::Regexp);
    Ok(Component {
        pattern_string,
        regexp_source,
        group_names,
        has_regexp_groups,
        parts,
        options,
        encoder,
        ignore_case: options.ignore_case,
    })
}

const SPECIAL_SCHEMES: [&str; 6] = ["http", "https", "ws", "wss", "ftp", "file"];

/// Returns true when the protocol component matches a special scheme.
pub(crate) fn protocol_matches_special_in_scope(
    scope: &mut PinScope<'_, '_>,
    component: &Component,
) -> bool {
    for scheme in SPECIAL_SCHEMES {
        if regexp_exec(
            scope,
            &component.regexp_source,
            component.ignore_case,
            scheme,
        )
        .is_some()
        {
            return true;
        }
    }
    false
}

fn is_ipv6_hostname_pattern(input: &str) -> bool {
    let chars: Vec<char> = input.chars().take(2).collect();
    if chars.len() < 2 {
        return false;
    }
    if chars[0] == '[' {
        return true;
    }
    (chars[0] == '{' || chars[0] == '\\') && chars[1] == '['
}

/// Input of the create algorithm.
pub(crate) enum CreateInput {
    Text(String),
    Init(Init),
}

/// Runs the spec's create a URL pattern algorithm.
pub(crate) fn create(
    scope: &mut PinScope<'_, '_>,
    input: CreateInput,
    base_url: Option<&str>,
    ignore_case: bool,
) -> Result<Pattern, Error> {
    let init = match input {
        CreateInput::Text(text) => {
            let mut init = super::constructor::parse(scope, &text)?;
            if base_url.is_none() && init.protocol.is_none() {
                return Err(Error);
            }
            if let Some(base_url) = base_url {
                init.base_url = Some(base_url.to_owned());
            }
            init
        }
        CreateInput::Init(init) => {
            if base_url.is_some() {
                return Err(Error);
            }
            init
        }
    };
    let mut processed = super::init::process(&init, InitType::Pattern)?;
    let defaults = [
        (&mut processed.protocol, "protocol"),
        (&mut processed.username, "username"),
        (&mut processed.password, "password"),
        (&mut processed.hostname, "hostname"),
        (&mut processed.port, "port"),
        (&mut processed.pathname, "pathname"),
        (&mut processed.search, "search"),
        (&mut processed.hash, "hash"),
    ];
    let _ = defaults;
    for field in [
        &mut processed.protocol,
        &mut processed.username,
        &mut processed.password,
        &mut processed.hostname,
        &mut processed.port,
        &mut processed.pathname,
        &mut processed.search,
        &mut processed.hash,
    ] {
        if field.is_none() {
            *field = Some("*".to_owned());
        }
    }
    let protocol_text = processed.protocol.clone().unwrap_or_default();
    let port_text = processed.port.clone().unwrap_or_default();
    if is_special_scheme(&protocol_text) && is_default_port(&protocol_text, &port_text) {
        processed.port = Some(String::new());
    }
    let protocol = compile_component(
        scope,
        &protocol_text,
        Encoder::Protocol,
        Options::default(),
        ComponentKind::Protocol,
    )?;
    let protocol_special = protocol_matches_special_in_scope(scope, &protocol);
    let username = compile_component(
        scope,
        &processed.username.clone().unwrap_or_default(),
        Encoder::Username,
        Options::default(),
        ComponentKind::Username,
    )?;
    let password = compile_component(
        scope,
        &processed.password.clone().unwrap_or_default(),
        Encoder::Password,
        Options::default(),
        ComponentKind::Password,
    )?;
    let hostname_text = processed.hostname.clone().unwrap_or_default();
    let (hostname_encoder, hostname) = if is_ipv6_hostname_pattern(&hostname_text) {
        (
            Encoder::Ipv6Hostname,
            compile_component(
                scope,
                &hostname_text,
                Encoder::Ipv6Hostname,
                Options::hostname(),
                ComponentKind::Hostname,
            )?,
        )
    } else {
        (
            Encoder::Hostname,
            compile_component(
                scope,
                &hostname_text,
                Encoder::Hostname,
                Options::hostname(),
                ComponentKind::Hostname,
            )?,
        )
    };
    let _ = hostname_encoder;
    let port = compile_component(
        scope,
        &processed.port.clone().unwrap_or_default(),
        Encoder::Port,
        Options::default(),
        ComponentKind::Port,
    )?;
    let compile_options = Options::default().with_ignore_case(ignore_case);
    let pathname_text = processed.pathname.clone().unwrap_or_default();
    let (pathname, encoder) = if protocol_special {
        (
            compile_component(
                scope,
                &pathname_text,
                Encoder::Pathname,
                Options::pathname().with_ignore_case(ignore_case),
                ComponentKind::Pathname,
            )?,
            Encoder::Pathname,
        )
    } else {
        (
            compile_component(
                scope,
                &pathname_text,
                Encoder::OpaquePathname,
                compile_options,
                ComponentKind::Pathname,
            )?,
            Encoder::OpaquePathname,
        )
    };
    let pathname = Component {
        encoder,
        ..pathname
    };
    let search = compile_component(
        scope,
        &processed.search.clone().unwrap_or_default(),
        Encoder::Search,
        compile_options,
        ComponentKind::Search,
    )?;
    let hash = compile_component(
        scope,
        &processed.hash.clone().unwrap_or_default(),
        Encoder::Hash,
        compile_options,
        ComponentKind::Hash,
    )?;
    Ok(Pattern {
        components: [
            protocol, username, password, hostname, port, pathname, search, hash,
        ],
    })
}

impl Pattern {
    pub(crate) fn component(&self, kind: ComponentKind) -> &Component {
        &self.components[kind as usize]
    }

    pub(crate) fn has_regexp_groups(&self) -> bool {
        self.components
            .iter()
            .any(|component| component.has_regexp_groups)
    }

    /// Matches the eight input component values against the pattern.
    pub(crate) fn match_values(
        &self,
        scope: &mut PinScope<'_, '_>,
        values: &[String; 8],
    ) -> Result<Option<Vec<ComponentMatch>>, Error> {
        let mut matches = Vec::with_capacity(8);
        for (index, component) in self.components.iter().enumerate() {
            let subject = &values[index];
            let Some(result) = regexp_exec(
                scope,
                &component.regexp_source,
                component.ignore_case,
                subject,
            ) else {
                return Ok(None);
            };
            let mut groups = Vec::with_capacity(component.group_names.len());
            for (offset, name) in component.group_names.iter().enumerate() {
                let value = result.get_index(scope, (offset + 1) as u32);
                let text = match value {
                    Some(value) if !value.is_undefined() && !value.is_null() => {
                        Some(value.to_rust_string_lossy(scope))
                    }
                    _ => None,
                };
                groups.push((name.clone(), text));
            }
            matches.push(ComponentMatch {
                input: subject.clone(),
                groups,
            });
        }
        Ok(Some(matches))
    }

    /// Generates one component string from group values.
    pub(crate) fn generate(
        &self,
        kind: ComponentKind,
        lookup: &mut dyn FnMut(&str) -> Option<String>,
    ) -> Result<String, Error> {
        let component = self.component(kind);
        let mut out = String::new();
        for part in &component.parts {
            if part.modifier != super::parser::Modifier::None {
                return Err(Error);
            }
            match part.kind {
                PartKind::FixedText => out.push_str(&part.value),
                PartKind::SegmentWildcard => {
                    let custom = part
                        .name
                        .chars()
                        .next()
                        .is_some_and(|character| !character.is_ascii_digit());
                    if part.name.is_empty() || !custom {
                        return Err(Error);
                    }
                    let raw = lookup(&part.name).ok_or(Error)?;
                    let value = component.encoder.encode(&raw)?;
                    if let Some(delimiter) = component.options.delimiter
                        && value.contains(delimiter)
                    {
                        return Err(Error);
                    }
                    out.push_str(&part.prefix);
                    out.push_str(&value);
                    out.push_str(&part.suffix);
                }
                PartKind::Regexp | PartKind::FullWildcard => return Err(Error),
            }
        }
        Ok(out)
    }

    /// Compares one component of two patterns by specificity.
    pub(crate) fn compare(&self, kind: ComponentKind, other: &Pattern) -> i32 {
        super::parser::compare_parts(&self.component(kind).parts, &other.component(kind).parts)
    }
}

/// Runs the spec's match algorithm for an init input.
pub(crate) fn match_init(init: &Init, base_url: Option<&str>) -> Option<[String; 8]> {
    if base_url.is_some() {
        return None;
    }
    let processed = super::init::process(init, InitType::Url).ok()?;
    Some([
        processed.protocol?,
        processed.username?,
        processed.password?,
        processed.hostname?,
        processed.port?,
        processed.pathname?,
        processed.search?,
        processed.hash?,
    ])
}

/// Runs the spec's match algorithm for a string input.
pub(crate) fn match_text(text: &str, base_url: Option<&str>) -> Option<[String; 8]> {
    let base = match base_url {
        Some(base) => Some(zip_net::Url::parse(base).ok()?),
        None => None,
    };
    let base_text = base.as_ref().map(|url| url.as_str());
    let url = zip_net::Url::parse_with_base(base_text, text).ok()?;
    Some([
        url.scheme().to_owned(),
        url.username().unwrap_or("").to_owned(),
        url.password().unwrap_or("").to_owned(),
        url.host().unwrap_or("").to_owned(),
        url.port().map(|port| port.to_string()).unwrap_or_default(),
        url.path().to_owned(),
        url.query().unwrap_or("").to_owned(),
        url.fragment().unwrap_or("").to_owned(),
    ])
}
