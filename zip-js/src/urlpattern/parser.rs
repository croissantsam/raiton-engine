//! Pattern strings: the part parser, the regexp generator and the canonical
//! pattern string generator.

use crate::urlpattern::Error;
use crate::urlpattern::token::{Policy, Token, TokenType, is_name_continue, tokenize};

/// The component whose fixed text an encoding callback normalizes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Encoder {
    Protocol,
    Username,
    Password,
    Hostname,
    Ipv6Hostname,
    Port,
    Pathname,
    OpaquePathname,
    Search,
    Hash,
}

impl Encoder {
    /// Canonicalizes one fixed-text piece of a pattern.
    pub(crate) fn encode(self, value: &str) -> Result<String, Error> {
        match self {
            Self::Protocol => super::canonical::protocol(value),
            Self::Username | Self::Password => Ok(super::canonical::userinfo(value)),
            Self::Hostname => super::canonical::hostname(value),
            Self::Ipv6Hostname => super::canonical::ipv6_hostname(value),
            Self::Port => super::canonical::port(value, None),
            Self::Pathname => super::canonical::pathname(value),
            Self::OpaquePathname => Ok(super::canonical::opaque_pathname(value)),
            Self::Search => Ok(super::canonical::search(value)),
            Self::Hash => Ok(super::canonical::hash(value)),
        }
    }
}

/// The parser options that differ per component.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Options {
    pub(crate) delimiter: Option<char>,
    pub(crate) prefix: Option<char>,
    pub(crate) ignore_case: bool,
}

impl Options {
    pub(crate) fn hostname() -> Self {
        Self {
            delimiter: Some('.'),
            ..Self::default()
        }
    }

    pub(crate) fn pathname() -> Self {
        Self {
            delimiter: Some('/'),
            prefix: Some('/'),
            ..Self::default()
        }
    }

    pub(crate) fn with_ignore_case(self, ignore_case: bool) -> Self {
        Self {
            ignore_case,
            ..self
        }
    }
}

/// The modifier of one part.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Modifier {
    None,
    Optional,
    ZeroOrMore,
    OneOrMore,
}

impl Modifier {
    /// The textual modifier.
    pub(crate) fn text(self) -> &'static str {
        match self {
            Self::None => "",
            Self::Optional => "?",
            Self::ZeroOrMore => "*",
            Self::OneOrMore => "+",
        }
    }

    fn specificity(self) -> u8 {
        match self {
            Self::ZeroOrMore => 0,
            Self::Optional => 1,
            Self::OneOrMore => 2,
            Self::None => 3,
        }
    }
}

/// The type of one part.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PartKind {
    FixedText,
    Regexp,
    SegmentWildcard,
    FullWildcard,
}

impl PartKind {
    fn specificity(self) -> u8 {
        match self {
            Self::FullWildcard => 0,
            Self::SegmentWildcard => 1,
            Self::Regexp => 2,
            Self::FixedText => 3,
        }
    }
}

/// One piece of a parsed pattern string.
#[derive(Clone, Debug)]
pub(crate) struct Part {
    pub(crate) kind: PartKind,
    pub(crate) value: String,
    pub(crate) modifier: Modifier,
    pub(crate) name: String,
    pub(crate) prefix: String,
    pub(crate) suffix: String,
}

const FULL_WILDCARD: &str = ".*";

struct Parser {
    tokens: Vec<Token>,
    options: Options,
    encoder: Encoder,
    segment_wildcard: String,
    parts: Vec<Part>,
    pending: String,
    index: usize,
    next_numeric_name: usize,
}

impl Parser {
    fn try_consume(&mut self, kind: TokenType) -> Option<Token> {
        let token = self.tokens.get(self.index)?;
        if token.kind != kind {
            return None;
        }
        self.index += 1;
        Some(token.clone())
    }

    fn try_consume_modifier(&mut self) -> Option<Token> {
        self.try_consume(TokenType::OtherModifier)
            .or_else(|| self.try_consume(TokenType::Asterisk))
    }

    fn try_consume_regexp_or_wildcard(&mut self, name: Option<&Token>) -> Option<Token> {
        let token = self.try_consume(TokenType::Regexp);
        if name.is_none() && token.is_none() {
            return self.try_consume(TokenType::Asterisk);
        }
        token
    }

    fn consume_required(&mut self, kind: TokenType) -> Result<Token, Error> {
        self.try_consume(kind).ok_or(Error)
    }

    fn consume_text(&mut self) -> String {
        let mut result = String::new();
        while let Some(token) = self
            .try_consume(TokenType::Char)
            .or_else(|| self.try_consume(TokenType::EscapedChar))
        {
            result.push_str(&token.value);
        }
        result
    }

    fn maybe_add_pending(&mut self) -> Result<(), Error> {
        if self.pending.is_empty() {
            return Ok(());
        }
        let value = self.encoder.encode(&self.pending)?;
        self.pending.clear();
        self.parts.push(Part {
            kind: PartKind::FixedText,
            value,
            modifier: Modifier::None,
            name: String::new(),
            prefix: String::new(),
            suffix: String::new(),
        });
        Ok(())
    }

    fn add_part(
        &mut self,
        prefix: String,
        name: Option<&Token>,
        regexp_or_wildcard: Option<&Token>,
        suffix: String,
        modifier_token: Option<&Token>,
    ) -> Result<(), Error> {
        let modifier = match modifier_token.map(|token| token.value.as_str()) {
            Some("?") => Modifier::Optional,
            Some("*") => Modifier::ZeroOrMore,
            Some("+") => Modifier::OneOrMore,
            _ => Modifier::None,
        };
        if name.is_none() && regexp_or_wildcard.is_none() {
            if modifier == Modifier::None {
                self.pending.push_str(&prefix);
                return Ok(());
            }
            self.maybe_add_pending()?;
            if prefix.is_empty() {
                return Ok(());
            }
            let value = self.encoder.encode(&prefix)?;
            self.parts.push(Part {
                kind: PartKind::FixedText,
                value,
                modifier,
                name: String::new(),
                prefix: String::new(),
                suffix: String::new(),
            });
            return Ok(());
        }
        self.maybe_add_pending()?;
        let regexp_value = match regexp_or_wildcard {
            Some(token) if token.kind == TokenType::Asterisk => FULL_WILDCARD.to_owned(),
            Some(token) => token.value.clone(),
            None => self.segment_wildcard.clone(),
        };
        let (kind, value) = if regexp_value == self.segment_wildcard {
            (PartKind::SegmentWildcard, String::new())
        } else if regexp_value == FULL_WILDCARD {
            (PartKind::FullWildcard, String::new())
        } else {
            (PartKind::Regexp, regexp_value)
        };
        let name_value = match name {
            Some(token) => token.value.clone(),
            None => {
                let value = self.next_numeric_name.to_string();
                self.next_numeric_name += 1;
                value
            }
        };
        if self.parts.iter().any(|part| part.name == name_value) {
            return Err(Error);
        }
        let encoded_prefix = self.encoder.encode(&prefix)?;
        let encoded_suffix = self.encoder.encode(&suffix)?;
        self.parts.push(Part {
            kind,
            value,
            modifier,
            name: name_value,
            prefix: encoded_prefix,
            suffix: encoded_suffix,
        });
        Ok(())
    }

    fn run(&mut self) -> Result<(), Error> {
        while self.index < self.tokens.len() {
            let char_token = self.try_consume(TokenType::Char);
            let name_token = self.try_consume(TokenType::Name);
            let regexp_or_wildcard = self.try_consume_regexp_or_wildcard(name_token.as_ref());
            if name_token.is_some() || regexp_or_wildcard.is_some() {
                let mut prefix = char_token
                    .as_ref()
                    .map(|token| token.value.clone())
                    .unwrap_or_default();
                if !prefix.is_empty()
                    && self
                        .options
                        .prefix
                        .is_none_or(|code| prefix.chars().count() != 1 || !prefix.starts_with(code))
                {
                    self.pending.push_str(&prefix);
                    prefix.clear();
                }
                self.maybe_add_pending()?;
                let modifier_token = self.try_consume_modifier();
                let suffix = String::new();
                self.add_part(
                    prefix,
                    name_token.as_ref(),
                    regexp_or_wildcard.as_ref(),
                    suffix,
                    modifier_token.as_ref(),
                )?;
                continue;
            }
            let fixed_token = char_token.or_else(|| self.try_consume(TokenType::EscapedChar));
            if let Some(token) = fixed_token {
                self.pending.push_str(&token.value);
                continue;
            }
            if let Some(open) = self.try_consume(TokenType::Open) {
                let _ = open;
                let prefix = self.consume_text();
                let group_name = self.try_consume(TokenType::Name);
                let group_regexp = self.try_consume_regexp_or_wildcard(group_name.as_ref());
                let suffix = self.consume_text();
                self.consume_required(TokenType::Close)?;
                let modifier_token = self.try_consume_modifier();
                self.add_part(
                    prefix,
                    group_name.as_ref(),
                    group_regexp.as_ref(),
                    suffix,
                    modifier_token.as_ref(),
                )?;
                continue;
            }
            self.maybe_add_pending()?;
            self.consume_required(TokenType::End)?;
        }
        Ok(())
    }
}

fn segment_wildcard(options: Options) -> String {
    let mut result = String::from("[^");
    if let Some(delimiter) = options.delimiter {
        escape_regexp_into(&mut result, &delimiter.to_string());
    }
    result.push_str("]+?");
    result
}

/// Parses one pattern string into its part list.
pub(crate) fn parse(input: &str, options: Options, encoder: Encoder) -> Result<Vec<Part>, Error> {
    let tokens = tokenize(input, Policy::Strict).map_err(|_| Error)?;
    let mut parser = Parser {
        tokens,
        options,
        encoder,
        segment_wildcard: segment_wildcard(options),
        parts: Vec::new(),
        pending: String::new(),
        index: 0,
        next_numeric_name: 0,
    };
    parser.run()?;
    Ok(parser.parts)
}

/// Escapes a regexp string, as the spec does.
fn escape_regexp_into(out: &mut String, input: &str) {
    for character in input.chars() {
        if matches!(
            character,
            '.' | '+'
                | '*'
                | '?'
                | '^'
                | '$'
                | '{'
                | '}'
                | '('
                | ')'
                | '['
                | ']'
                | '|'
                | '/'
                | '\\'
        ) {
            out.push('\\');
        }
        out.push(character);
    }
}

fn escaped_regexp(input: &str) -> String {
    let mut out = String::new();
    escape_regexp_into(&mut out, input);
    out
}

/// Returns the regular expression source and the group name list of a part
/// list.
pub(crate) fn generate_regexp(parts: &[Part], options: Options) -> (String, Vec<String>) {
    let mut result = String::from("^");
    let mut names = Vec::new();
    let segment = segment_wildcard(options);
    for part in parts {
        if part.kind == PartKind::FixedText {
            if part.modifier == Modifier::None {
                result.push_str(&escaped_regexp(&part.value));
            } else {
                result.push_str("(?:");
                result.push_str(&escaped_regexp(&part.value));
                result.push(')');
                result.push_str(part.modifier.text());
            }
            continue;
        }
        names.push(part.name.clone());
        let regexp_value = match part.kind {
            PartKind::SegmentWildcard => segment.as_str(),
            PartKind::FullWildcard => FULL_WILDCARD,
            _ => part.value.as_str(),
        };
        if part.prefix.is_empty() && part.suffix.is_empty() {
            if matches!(part.modifier, Modifier::None | Modifier::Optional) {
                result.push('(');
                result.push_str(regexp_value);
                result.push(')');
                result.push_str(part.modifier.text());
            } else {
                result.push_str("((?:");
                result.push_str(regexp_value);
                result.push(')');
                result.push_str(part.modifier.text());
                result.push(')');
            }
            continue;
        }
        if matches!(part.modifier, Modifier::None | Modifier::Optional) {
            result.push_str("(?:");
            result.push_str(&escaped_regexp(&part.prefix));
            result.push('(');
            result.push_str(regexp_value);
            result.push(')');
            result.push_str(&escaped_regexp(&part.suffix));
            result.push(')');
            result.push_str(part.modifier.text());
            continue;
        }
        result.push_str("(?:");
        result.push_str(&escaped_regexp(&part.prefix));
        result.push_str("((?:");
        result.push_str(regexp_value);
        result.push_str(")(?:");
        result.push_str(&escaped_regexp(&part.suffix));
        result.push_str(&escaped_regexp(&part.prefix));
        result.push_str("(?:");
        result.push_str(regexp_value);
        result.push_str("))*)");
        result.push_str(&escaped_regexp(&part.suffix));
        result.push(')');
        if part.modifier == Modifier::ZeroOrMore {
            result.push('?');
        }
    }
    result.push('$');
    (result, names)
}

fn escape_pattern_into(out: &mut String, input: &str) {
    for character in input.chars() {
        if matches!(
            character,
            '+' | '*' | '?' | ':' | '{' | '}' | '(' | ')' | '\\'
        ) {
            out.push('\\');
        }
        out.push(character);
    }
}

/// Converts a part list to its canonical pattern string.
pub(crate) fn generate_pattern_string(parts: &[Part], options: Options) -> String {
    let mut result = String::new();
    for (index, part) in parts.iter().enumerate() {
        let previous = index.checked_sub(1).and_then(|i| parts.get(i));
        let next = parts.get(index + 1);
        if part.kind == PartKind::FixedText {
            if part.modifier == Modifier::None {
                escape_pattern_into(&mut result, &part.value);
            } else {
                result.push('{');
                escape_pattern_into(&mut result, &part.value);
                result.push('}');
                result.push_str(part.modifier.text());
            }
            continue;
        }
        let custom_name = !part
            .name
            .chars()
            .next()
            .is_some_and(|character| character.is_ascii_digit());
        let prefix_code = options.prefix.map(String::from).unwrap_or_default();
        let mut needs_grouping =
            !part.suffix.is_empty() || (!part.prefix.is_empty() && part.prefix != prefix_code);
        if !needs_grouping
            && custom_name
            && part.kind == PartKind::SegmentWildcard
            && part.modifier == Modifier::None
            && let Some(next) = next
            && next.prefix.is_empty()
            && next.suffix.is_empty()
        {
            if next.kind == PartKind::FixedText {
                needs_grouping = next.value.chars().next().is_some_and(is_name_continue);
            } else {
                needs_grouping = next
                    .name
                    .chars()
                    .next()
                    .is_some_and(|character| character.is_ascii_digit());
            }
        }
        if !needs_grouping
            && part.prefix.is_empty()
            && let Some(previous) = previous
            && previous.kind == PartKind::FixedText
            && let Some(code) = options.prefix
            && previous.value.ends_with(code)
        {
            needs_grouping = true;
        }
        if needs_grouping {
            result.push('{');
        }
        escape_pattern_into(&mut result, &part.prefix);
        if custom_name {
            result.push(':');
            result.push_str(&part.name);
        }
        match part.kind {
            PartKind::Regexp => {
                result.push('(');
                result.push_str(&part.value);
                result.push(')');
            }
            PartKind::SegmentWildcard if !custom_name => {
                result.push('(');
                result.push_str(&segment_wildcard(options));
                result.push(')');
            }
            PartKind::FullWildcard => {
                let bare = !custom_name
                    && (previous.is_none()
                        || previous.is_some_and(|previous| {
                            previous.kind == PartKind::FixedText
                                || previous.modifier != Modifier::None
                        })
                        || needs_grouping
                        || !part.prefix.is_empty());
                if bare {
                    result.push('*');
                } else {
                    result.push('(');
                    result.push_str(FULL_WILDCARD);
                    result.push(')');
                }
            }
            _ => {}
        }
        if part.kind == PartKind::SegmentWildcard
            && custom_name
            && !part.suffix.is_empty()
            && part.suffix.chars().next().is_some_and(is_name_continue)
        {
            result.push('\\');
        }
        escape_pattern_into(&mut result, &part.suffix);
        if needs_grouping {
            result.push('}');
        }
        result.push_str(part.modifier.text());
    }
    result
}

/// Compares two part lists by specificity, for `compareComponent`.
pub(crate) fn compare_parts(left: &[Part], right: &[Part]) -> i32 {
    let empty = Part {
        kind: PartKind::FixedText,
        value: String::new(),
        modifier: Modifier::None,
        name: String::new(),
        prefix: String::new(),
        suffix: String::new(),
    };
    let length = left.len().max(right.len());
    for index in 0..length {
        let l = left.get(index).unwrap_or(&empty);
        let r = right.get(index).unwrap_or(&empty);
        let order = compare_part(l, r);
        if order != 0 || index >= left.len() || index >= right.len() {
            return order;
        }
    }
    0
}

fn compare_part(left: &Part, right: &Part) -> i32 {
    if left.kind != right.kind {
        return if left.kind.specificity() < right.kind.specificity() {
            -1
        } else {
            1
        };
    }
    if left.modifier != right.modifier {
        return if left.modifier.specificity() < right.modifier.specificity() {
            -1
        } else {
            1
        };
    }
    for (l, r) in [
        (&left.prefix, &right.prefix),
        (&left.value, &right.value),
        (&left.suffix, &right.suffix),
    ] {
        match l.cmp(r) {
            std::cmp::Ordering::Less => return -1,
            std::cmp::Ordering::Greater => return 1,
            std::cmp::Ordering::Equal => {}
        }
    }
    0
}
