//! The URL pattern tokenizer.
//!
//! Positions are code-point indices into the input, as the spec counts them.
//! A token keeps its source substring so component strings can be sliced back.

/// One token type of the pattern tokenizer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TokenType {
    Open,
    Close,
    Regexp,
    Name,
    Char,
    EscapedChar,
    OtherModifier,
    Asterisk,
    End,
    InvalidChar,
}

/// One lexical token of a pattern string.
#[derive(Clone, Debug)]
pub(crate) struct Token {
    pub(crate) kind: TokenType,
    pub(crate) index: usize,
    pub(crate) value: String,
}

/// Returns true for a code point that can start an identifier name.
pub(crate) fn is_name_start(character: char) -> bool {
    character == '$'
        || character == '_'
        || character.is_alphabetic()
        || matches!(
            character,
            '\u{1885}' | '\u{1886}' | '\u{2118}' | '\u{212E}' | '\u{309B}' | '\u{309C}'
        )
}

/// Returns true for a code point that can continue an identifier name.
pub(crate) fn is_name_continue(character: char) -> bool {
    character == '$'
        || character == '_'
        || character == '\u{200C}'
        || character == '\u{200D}'
        || character.is_alphanumeric()
        || character.is_alphabetic()
        || unicode_ident::is_xid_continue(character)
        || matches!(
            character,
            '\u{1885}' | '\u{1886}' | '\u{2118}' | '\u{212E}' | '\u{309B}' | '\u{309C}'
        )
}

/// A tokenizing failure; the caller turns it into a `TypeError`.
#[derive(Debug)]
pub(crate) struct TokenizeError;

struct Tokenizer {
    chars: Vec<char>,
    policy: lenient::Policy,
    tokens: Vec<Token>,
    index: usize,
    next_index: usize,
}

mod lenient {
    #[derive(Clone, Copy, PartialEq, Eq)]
    pub(super) enum Policy {
        Strict,
        Lenient,
    }
}

/// The tokenize policy of the spec.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Policy {
    Strict,
    Lenient,
}

impl Tokenizer {
    fn add(&mut self, kind: TokenType, next: usize, value_start: usize, value_len: usize) {
        let value: String = self.chars[value_start..value_start + value_len]
            .iter()
            .collect();
        self.tokens.push(Token {
            kind,
            index: self.index,
            value,
        });
        self.index = next;
    }

    fn add_default(&mut self, kind: TokenType, next: usize, value_start: usize) {
        self.add(kind, next, value_start, next.saturating_sub(value_start));
    }

    fn add_single(&mut self, kind: TokenType, next: usize) {
        self.add(kind, next, self.index, next.saturating_sub(self.index));
    }

    fn error(&mut self, next: usize, value_start: usize) -> Result<(), TokenizeError> {
        if self.policy == lenient::Policy::Strict {
            return Err(TokenizeError);
        }
        self.add(TokenType::InvalidChar, next, value_start, 1);
        Ok(())
    }

    fn run(&mut self) -> Result<(), TokenizeError> {
        while self.index < self.chars.len() {
            self.next_index = self.index;
            let character = self.get();
            match character {
                '*' => self.add_single(TokenType::Asterisk, self.next_index),
                '+' | '?' => self.add_single(TokenType::OtherModifier, self.next_index),
                '\\' => {
                    if self.index == self.chars.len() - 1 {
                        self.error(self.next_index, self.index)?;
                        continue;
                    }
                    let escaped = self.next_index;
                    self.get();
                    self.add_default(TokenType::EscapedChar, self.next_index, escaped);
                }
                '{' => self.add_single(TokenType::Open, self.next_index),
                '}' => self.add_single(TokenType::Close, self.next_index),
                ':' => self.name()?,
                '(' => self.regexp()?,
                _ => self.add_default(TokenType::Char, self.next_index, self.index),
            }
        }
        self.add(TokenType::End, self.chars.len(), self.chars.len(), 0);
        Ok(())
    }

    fn get(&mut self) -> char {
        let character = self.chars[self.next_index];
        self.next_index += 1;
        character
    }

    fn seek(&mut self, position: usize) -> char {
        self.next_index = position;
        self.get()
    }

    fn name(&mut self) -> Result<(), TokenizeError> {
        let mut position = self.next_index;
        let start = position;
        while position < self.chars.len() {
            let character = self.seek(position);
            let first = position == start;
            let valid = if first {
                is_name_start(character)
            } else {
                is_name_continue(character)
            };
            if !valid {
                break;
            }
            position = self.next_index;
        }
        if position <= start {
            self.error(start, self.index)?;
            return Ok(());
        }
        self.add_default(TokenType::Name, position, start);
        Ok(())
    }

    fn regexp(&mut self) -> Result<(), TokenizeError> {
        let mut depth = 1usize;
        let mut position = self.next_index;
        let start = position;
        let mut error = false;
        while position < self.chars.len() {
            let character = self.seek(position);
            if !character.is_ascii() {
                self.error(start, self.index)?;
                error = true;
                break;
            }
            if position == start && character == '?' {
                self.error(start, self.index)?;
                error = true;
                break;
            }
            if character == '\\' {
                if position == self.chars.len() - 1 {
                    self.error(start, self.index)?;
                    error = true;
                    break;
                }
                let escaped = self.get();
                if !escaped.is_ascii() {
                    self.error(start, self.index)?;
                    error = true;
                    break;
                }
                position = self.next_index;
                continue;
            }
            if character == ')' {
                depth -= 1;
                if depth == 0 {
                    position = self.next_index;
                    break;
                }
            } else if character == '(' {
                depth += 1;
                if position == self.chars.len() - 1 {
                    self.error(start, self.index)?;
                    error = true;
                    break;
                }
                let temporary = self.next_index;
                let next = self.get();
                if next != '?' {
                    self.error(start, self.index)?;
                    error = true;
                    break;
                }
                self.next_index = temporary;
            }
            position = self.next_index;
        }
        if error {
            return Ok(());
        }
        if depth != 0 {
            self.error(start, self.index)?;
            return Ok(());
        }
        let length = position.saturating_sub(start + 1);
        if length == 0 {
            self.error(start, self.index)?;
            return Ok(());
        }
        self.add(TokenType::Regexp, position, start, length);
        Ok(())
    }
}

/// Tokenizes `input`. A strict error is `Err`, and a lenient error becomes an
/// `invalid-char` token.
pub(crate) fn tokenize(input: &str, policy: Policy) -> Result<Vec<Token>, TokenizeError> {
    let chars: Vec<char> = input.chars().collect();
    let mut tokenizer = Tokenizer {
        chars,
        policy: match policy {
            Policy::Strict => lenient::Policy::Strict,
            Policy::Lenient => lenient::Policy::Lenient,
        },
        tokens: Vec::new(),
        index: 0,
        next_index: 0,
    };
    tokenizer.run()?;
    Ok(tokenizer.tokens)
}
