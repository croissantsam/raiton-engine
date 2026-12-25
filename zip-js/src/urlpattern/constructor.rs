//! The constructor string parser of the URL Pattern Standard.

use crate::urlpattern::Error;
use crate::urlpattern::init::Init;
use crate::urlpattern::parser::{Encoder, Options};
use crate::urlpattern::pattern::{
    ComponentKind, compile_component, protocol_matches_special_in_scope,
};
use crate::urlpattern::token::{Policy, Token, TokenType, tokenize};

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Init,
    Protocol,
    Authority,
    Username,
    Password,
    Hostname,
    Port,
    Pathname,
    Search,
    Hash,
    Done,
}

struct Parser {
    chars: Vec<char>,
    tokens: Vec<Token>,
    result: Init,
    component_start: usize,
    token_index: usize,
    token_increment: usize,
    group_depth: usize,
    ipv6_depth: usize,
    protocol_special: bool,
    state: State,
}

impl Parser {
    fn token(&self, index: usize) -> &Token {
        if index < self.tokens.len() {
            &self.tokens[index]
        } else {
            &self.tokens[self.tokens.len() - 1]
        }
    }

    fn non_special_pattern_char(&self, index: usize, value: char) -> bool {
        let token = self.token(index);
        if token.value.chars().count() != 1 || !token.value.starts_with(value) {
            return false;
        }
        matches!(
            token.kind,
            TokenType::Char | TokenType::EscapedChar | TokenType::InvalidChar
        )
    }

    fn is_protocol_suffix(&self) -> bool {
        self.non_special_pattern_char(self.token_index, ':')
    }

    fn next_is_authority_slashes(&self) -> bool {
        self.non_special_pattern_char(self.token_index + 1, '/')
            && self.non_special_pattern_char(self.token_index + 2, '/')
    }

    fn is_identity_terminator(&self) -> bool {
        self.non_special_pattern_char(self.token_index, '@')
    }

    fn is_password_prefix(&self) -> bool {
        self.non_special_pattern_char(self.token_index, ':')
    }

    fn is_port_prefix(&self) -> bool {
        self.non_special_pattern_char(self.token_index, ':')
    }

    fn is_pathname_start(&self) -> bool {
        self.non_special_pattern_char(self.token_index, '/')
    }

    fn is_search_prefix(&self) -> bool {
        if self.non_special_pattern_char(self.token_index, '?') {
            return true;
        }
        if self.token(self.token_index).value != "?" {
            return false;
        }
        if self.token_index == 0 {
            return true;
        }
        let previous = self.token(self.token_index - 1);
        !matches!(
            previous.kind,
            TokenType::Name | TokenType::Regexp | TokenType::Close | TokenType::Asterisk
        )
    }

    fn is_hash_prefix(&self) -> bool {
        self.non_special_pattern_char(self.token_index, '#')
    }

    fn is_group_open(&self) -> bool {
        self.token(self.token_index).kind == TokenType::Open
    }

    fn is_group_close(&self) -> bool {
        self.token(self.token_index).kind == TokenType::Close
    }

    fn is_ipv6_open(&self) -> bool {
        self.non_special_pattern_char(self.token_index, '[')
    }

    fn is_ipv6_close(&self) -> bool {
        self.non_special_pattern_char(self.token_index, ']')
    }

    fn make_component_string(&self) -> String {
        let start = self.token(self.component_start).index;
        let end = self.token(self.token_index).index;
        if end <= start || start >= self.chars.len() {
            return String::new();
        }
        let end = end.min(self.chars.len());
        self.chars[start..end].iter().collect()
    }

    fn rewind(&mut self) {
        self.token_index = self.component_start;
        self.token_increment = 0;
    }

    fn rewind_and_set_state(&mut self, state: State) {
        self.rewind();
        self.state = state;
    }

    fn change_state(&mut self, state: State, skip: usize) {
        let old = self.state;
        if !matches!(old, State::Init | State::Authority | State::Done) {
            let value = self.make_component_string();
            self.set_result(old, value);
        }
        if old != State::Init && state != State::Done {
            let before_hostname = matches!(
                old,
                State::Protocol | State::Authority | State::Username | State::Password
            );
            let before_pathname = before_hostname || matches!(old, State::Hostname | State::Port);
            let before_search = before_pathname || old == State::Pathname;
            let after_hostname = matches!(
                state,
                State::Port | State::Pathname | State::Search | State::Hash
            );
            let after_pathname = matches!(state, State::Search | State::Hash);
            let after_search = state == State::Hash;
            if before_hostname && after_hostname && self.result.hostname.is_none() {
                self.result.hostname = Some(String::new());
            }
            if before_pathname && after_pathname && self.result.pathname.is_none() {
                self.result.pathname = Some(if self.protocol_special {
                    "/".to_owned()
                } else {
                    String::new()
                });
            }
            if before_search && after_search && self.result.search.is_none() {
                self.result.search = Some(String::new());
            }
        }
        self.state = state;
        self.token_index += skip;
        self.component_start = self.token_index;
        self.token_increment = 0;
    }

    fn set_result(&mut self, state: State, value: String) {
        match state {
            State::Protocol => self.result.protocol = Some(value),
            State::Username => self.result.username = Some(value),
            State::Password => self.result.password = Some(value),
            State::Hostname => self.result.hostname = Some(value),
            State::Port => self.result.port = Some(value),
            State::Pathname => self.result.pathname = Some(value),
            State::Search => self.result.search = Some(value),
            State::Hash => self.result.hash = Some(value),
            State::Init | State::Authority | State::Done => {}
        }
    }
}

/// Parses a constructor pattern string into its init dictionary.
pub(crate) fn parse(_scope: &mut v8::PinScope<'_, '_>, input: &str) -> Result<Init, Error> {
    let chars: Vec<char> = input.chars().collect();
    let tokens = tokenize(input, Policy::Lenient).map_err(|_| Error)?;
    let mut parser = Parser {
        chars,
        tokens,
        result: Init::default(),
        component_start: 0,
        token_index: 0,
        token_increment: 1,
        group_depth: 0,
        ipv6_depth: 0,
        protocol_special: false,
        state: State::Init,
    };
    parser.run(_scope)?;
    if parser.result.hostname.is_some() && parser.result.port.is_none() {
        parser.result.port = Some(String::new());
    }
    Ok(parser.result)
}

impl Parser {
    fn run(&mut self, scope: &mut v8::PinScope<'_, '_>) -> Result<(), Error> {
        while self.token_index < self.tokens.len() {
            self.token_increment = 1;
            if self.token(self.token_index).kind == TokenType::End {
                if self.state == State::Init {
                    self.rewind();
                    if self.is_hash_prefix() {
                        self.change_state(State::Hash, 1);
                    } else if self.is_search_prefix() {
                        self.change_state(State::Search, 1);
                    } else {
                        self.change_state(State::Pathname, 0);
                    }
                    self.token_index += self.token_increment;
                    continue;
                }
                if self.state == State::Authority {
                    self.rewind_and_set_state(State::Hostname);
                    self.token_index += self.token_increment;
                    continue;
                }
                self.change_state(State::Done, 0);
                break;
            }
            if self.is_group_open() {
                self.group_depth += 1;
                self.token_index += self.token_increment;
                continue;
            }
            if self.group_depth > 0 {
                if self.is_group_close() {
                    self.group_depth -= 1;
                } else {
                    self.token_index += self.token_increment;
                    continue;
                }
            }
            match self.state {
                State::Init => {
                    if self.is_protocol_suffix() {
                        self.rewind_and_set_state(State::Protocol);
                    }
                }
                State::Protocol => {
                    if self.is_protocol_suffix() {
                        let text = self.make_component_string();
                        let component = compile_component(
                            scope,
                            &text,
                            Encoder::Protocol,
                            Options::default(),
                            ComponentKind::Protocol,
                        )?;
                        self.protocol_special =
                            protocol_matches_special_in_scope(scope, &component);
                        let mut next_state = State::Pathname;
                        let mut skip = 1;
                        if self.next_is_authority_slashes() {
                            next_state = State::Authority;
                            skip = 3;
                        } else if self.protocol_special {
                            next_state = State::Authority;
                        }
                        self.change_state(next_state, skip);
                    }
                }
                State::Authority => {
                    if self.is_identity_terminator() {
                        self.rewind_and_set_state(State::Username);
                    } else if self.is_pathname_start()
                        || self.is_search_prefix()
                        || self.is_hash_prefix()
                    {
                        self.rewind_and_set_state(State::Hostname);
                    }
                }
                State::Username => {
                    if self.is_password_prefix() {
                        self.change_state(State::Password, 1);
                    } else if self.is_identity_terminator() {
                        self.change_state(State::Hostname, 1);
                    }
                }
                State::Password => {
                    if self.is_identity_terminator() {
                        self.change_state(State::Hostname, 1);
                    }
                }
                State::Hostname => {
                    if self.is_ipv6_open() {
                        self.ipv6_depth += 1;
                    } else if self.is_ipv6_close() {
                        self.ipv6_depth = self.ipv6_depth.saturating_sub(1);
                    } else if self.is_port_prefix() && self.ipv6_depth == 0 {
                        self.change_state(State::Port, 1);
                    } else if self.is_pathname_start() {
                        self.change_state(State::Pathname, 0);
                    } else if self.is_search_prefix() {
                        self.change_state(State::Search, 1);
                    } else if self.is_hash_prefix() {
                        self.change_state(State::Hash, 1);
                    }
                }
                State::Port => {
                    if self.is_pathname_start() {
                        self.change_state(State::Pathname, 0);
                    } else if self.is_search_prefix() {
                        self.change_state(State::Search, 1);
                    } else if self.is_hash_prefix() {
                        self.change_state(State::Hash, 1);
                    }
                }
                State::Pathname => {
                    if self.is_search_prefix() {
                        self.change_state(State::Search, 1);
                    } else if self.is_hash_prefix() {
                        self.change_state(State::Hash, 1);
                    }
                }
                State::Search => {
                    if self.is_hash_prefix() {
                        self.change_state(State::Hash, 1);
                    }
                }
                State::Hash | State::Done => {}
            }
            self.token_index += self.token_increment;
        }
        Ok(())
    }
}
