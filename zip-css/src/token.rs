//! Token types produced by the tokenizer.

/// One CSS token class, following CSS Syntax Level 3 section 4.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TokenKind {
    /// Spaces, tabs, form feeds and newlines.
    Whitespace,
    /// A `/* ... */` comment, markers included.
    Comment,
    /// An identifier, such as `color` or `--main-width`.
    Ident,
    /// A function name and its opening parenthesis, such as `rgba(`.
    Function,
    /// An at-keyword and its `@`, such as `@media`.
    AtKeyword,
    /// A `#name` hash, `#` included.
    Hash {
        /// True when the name can start an identifier, as in a colour hash.
        id: bool,
    },
    /// A quoted string. The text keeps the quotes.
    String {
        /// True when the closing quote was missing at end of input.
        unclosed: bool,
    },
    /// A quoted string interrupted by a newline.
    BadString,
    /// An unquoted `url(...)` token, markers included.
    Url,
    /// An unterminated or malformed `url(...)` token, markers included.
    BadUrl,
    /// A number. The text is the raw source form.
    Number {
        /// True when the number has no fraction and no exponent.
        integer: bool,
    },
    /// A number followed by `%`.
    Percentage,
    /// A number followed by a unit, such as `12px`.
    Dimension,
    /// Any other single character.
    Delim(char),
    /// `:`
    Colon,
    /// `;`
    Semicolon,
    /// `,`
    Comma,
    /// `[`
    LeftBracket,
    /// `]`
    RightBracket,
    /// `(`
    LeftParen,
    /// `)`
    RightParen,
    /// `{`
    LeftBrace,
    /// `}`
    RightBrace,
    /// `<!--`
    Cdo,
    /// `-->`
    Cdc,
}

/// One token and the exact source text it covers.
///
/// `text` is a slice of the input, so `end()` is always `start + text.len()`.
/// Consumers that need decoded text call [`decode_escapes`](crate::decode_escapes);
/// the tokenizer never allocates a decoded copy.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Token<'a> {
    /// Token class.
    pub kind: TokenKind,
    /// Raw source text of the token, markers included.
    pub text: &'a str,
    /// Byte offset of the token in the input.
    pub start: usize,
}

impl<'a> Token<'a> {
    /// Returns the exclusive end offset of the token.
    pub fn end(&self) -> usize {
        self.start + self.text.len()
    }

    /// Returns the function name without the trailing `(`, when this is a function.
    pub fn function_name(&self) -> Option<&'a str> {
        (self.kind == TokenKind::Function).then(|| self.text.strip_suffix('(').unwrap_or(self.text))
    }

    /// Returns the at-keyword name without the `@`, when this is an at-keyword.
    pub fn at_keyword_name(&self) -> Option<&'a str> {
        matches!(self.kind, TokenKind::AtKeyword)
            .then(|| self.text.strip_prefix('@').unwrap_or(self.text))
    }

    /// Returns the hash name without the `#`, when this is a hash token.
    pub fn hash_name(&self) -> Option<&'a str> {
        matches!(self.kind, TokenKind::Hash { .. })
            .then(|| self.text.strip_prefix('#').unwrap_or(self.text))
    }
}

/// Token list for one input string, in source order.
#[derive(Clone, Debug)]
pub struct Tokens<'a> {
    items: Vec<Token<'a>>,
}

impl<'a> Tokens<'a> {
    pub(crate) fn from_tokens(items: Vec<Token<'a>>) -> Self {
        Self { items }
    }

    /// Returns the tokens in source order, whitespace and comments included.
    pub fn iter(&self) -> std::slice::Iter<'_, Token<'a>> {
        self.items.iter()
    }

    /// Returns the tokens as a slice.
    pub fn as_slice(&self) -> &[Token<'a>] {
        &self.items
    }

    /// Returns one token by index.
    pub fn get(&self, index: usize) -> Option<&Token<'a>> {
        self.items.get(index)
    }

    /// Returns the number of tokens.
    pub fn len(&self) -> usize {
        self.items.len()
    }

    /// Returns true when the input produced no tokens.
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
}
