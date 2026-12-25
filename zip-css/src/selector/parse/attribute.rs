use super::Parser;
use super::arguments::decode_ident;
use crate::decode_escapes;
use crate::selector::error::SelectorError;
use crate::selector::simple::{AttributeCase, AttributeOperator, AttributeSelector};
use crate::token::TokenKind;

impl<'t, 'a> Parser<'t, 'a> {
    /// Parses an attribute selector after the `[`.
    pub(super) fn parse_attribute(
        &self,
        start: usize,
    ) -> Result<(AttributeSelector, usize), SelectorError> {
        // A `[` always opens a bracket token, so the name follows directly.
        let (index, _) = self.skip_trivia(start);
        let (namespace, index) = self.parse_namespace(index)?;
        let Some(name) = self.items.get(index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        if name.kind != TokenKind::Ident {
            return Err(SelectorError::UnexpectedToken);
        }
        let name = decode_ident(name.text);
        let (index, _) = self.skip_trivia(index + 1);
        let Some(token) = self.items.get(index) else {
            // End of input closes the block, so `[align` is `[align]`.
            return Ok((
                AttributeSelector::with_case(
                    namespace,
                    name,
                    AttributeOperator::Exists,
                    String::new(),
                    AttributeCase::Default,
                ),
                index,
            ));
        };
        if token.kind == TokenKind::RightBracket {
            return Ok((
                AttributeSelector::with_case(
                    namespace,
                    name,
                    AttributeOperator::Exists,
                    String::new(),
                    AttributeCase::Default,
                ),
                index + 1,
            ));
        }
        let (operator, after_operator) = self.parse_operator(index)?;
        let (value_index, _) = self.skip_trivia(after_operator);
        let Some(value) = self.items.get(value_index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        let value = match value.kind {
            TokenKind::Ident => decode_ident(value.text),
            // An unclosed string runs to the end of input and is still a string
            // token, as CSS Syntax says; its quote is not in the text.
            TokenKind::String { unclosed } => {
                let body = if unclosed {
                    value.text.get(1..).unwrap_or("")
                } else {
                    value.text.get(1..value.text.len() - 1).unwrap_or("")
                };
                decode_escapes(body)
            }
            _ => return Err(SelectorError::UnexpectedToken),
        };
        let (after_value, _) = self.skip_trivia(value_index + 1);
        let (case, after_flag) = self.parse_attribute_flag(after_value)?;
        let (closing, _) = self.skip_trivia(after_flag);
        let attribute = AttributeSelector::with_case(namespace, name, operator, value, case);
        match self.items.get(closing) {
            Some(token) if token.kind == TokenKind::RightBracket => Ok((attribute, closing + 1)),
            // End of input closes the block, so `[align="center"` is valid.
            None => Ok((attribute, closing)),
            Some(_) => Err(SelectorError::UnexpectedToken),
        }
    }

    /// Parses the optional `i` or `s` flag that follows the value.
    ///
    /// `i` asks for a comparison that ignores ASCII case, `s` spells the
    /// default out. Anything else is left where it is, for the caller to
    /// reject.
    fn parse_attribute_flag(&self, index: usize) -> Result<(AttributeCase, usize), SelectorError> {
        let Some(token) = self.items.get(index) else {
            return Ok((AttributeCase::Default, index));
        };
        if token.kind != TokenKind::Ident {
            return Ok((AttributeCase::Default, index));
        }
        match decode_ident(token.text).to_ascii_lowercase().as_str() {
            "i" => Ok((AttributeCase::Insensitive, index + 1)),
            "s" => Ok((AttributeCase::Sensitive, index + 1)),
            _ => Ok((AttributeCase::Default, index)),
        }
    }

    /// Parses the comparison operator of an attribute selector.
    fn parse_operator(&self, index: usize) -> Result<(AttributeOperator, usize), SelectorError> {
        let Some(token) = self.items.get(index) else {
            return Err(SelectorError::UnexpectedEnd);
        };
        let operator = match token.kind {
            TokenKind::Delim('=') => return Ok((AttributeOperator::Equals, index + 1)),
            TokenKind::Delim('~') => AttributeOperator::Includes,
            TokenKind::Delim('|') => AttributeOperator::DashMatch,
            TokenKind::Delim('^') => AttributeOperator::Prefix,
            TokenKind::Delim('$') => AttributeOperator::Suffix,
            TokenKind::Delim('*') => AttributeOperator::Substring,
            _ => return Err(SelectorError::UnexpectedToken),
        };
        match self.items.get(index + 1).map(|token| token.kind) {
            Some(TokenKind::Delim('=')) => Ok((operator, index + 2)),
            None => Err(SelectorError::UnexpectedEnd),
            Some(_) => Err(SelectorError::UnexpectedToken),
        }
    }
}
