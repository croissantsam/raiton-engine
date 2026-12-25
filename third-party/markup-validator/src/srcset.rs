//! The `srcset` microsyntax of `img`, `source` and `link`.
//!
//! This is a port of `ImageCandidateStrings` and its helpers from the
//! reference checker. The messages name the clipped part of the value that the
//! reference checker prints.
mod errors;
mod token;

use self::{errors::*, token::*};

use crate::url;

/// The outcome of a valid `srcset` value.
pub(crate) struct Valid {
    /// True when at least one candidate string has a width descriptor.
    pub(crate) has_width: bool,
}

const CLIP_LIMIT: usize = 15;
const ELIDE_LIMIT: usize = 50;
const NO_WIDTH: i32 = -1;
const NO_DENSITY: f32 = -1.0;
const ONE: f32 = 1.0;

/// The states of the image candidate string scanner.
#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    SplittingLoop,
    Url,
    Collecting,
    InParens,
    AfterToken,
}

/// Checks one `srcset` value.
///
/// `width_required` is true when the element has a `sizes` attribute. Returns
/// the failure text after `Bad value “...” for attribute “srcset” ...: `.
pub(crate) fn check_srcset(value: &str, width_required: bool) -> Result<Valid, String> {
    if value.is_empty() {
        return Err("Must contain one or more image candidate strings.".to_owned());
    }
    let chars: Vec<char> = value.chars().collect();
    let mut urls: Vec<String> = Vec::new();
    let mut widths: Vec<i32> = Vec::new();
    let mut denses: Vec<f32> = Vec::new();
    let mut url = String::new();
    let mut tok = String::new();
    let mut extract = String::new();
    let mut waiting = true;
    let mut ix: usize = 0;
    let mut state = State::SplittingLoop;
    let mut i: isize = 0;
    while i >= 0 && (i as usize) < chars.len() {
        let index = i as usize;
        let c = chars[index];
        extract.push(c);
        let eof = index == chars.len() - 1;
        if state == State::SplittingLoop {
            if is_whitespace(c) {
                i += 1;
                continue;
            }
            if c == ',' {
                if urls.is_empty() {
                    return Err("Starts with empty image-candidate string.".to_owned());
                }
                if waiting {
                    err_empty(&extract)?;
                }
                comma_handler(&extract)?;
                waiting = true;
                url.clear();
                i += 1;
                continue;
            }
            state = State::Url;
        }
        match state {
            State::SplittingLoop => {}
            State::Url => {
                waiting = false;
                if eof || is_whitespace(c) {
                    if !is_whitespace(c) {
                        url.push(c);
                    }
                    state = State::Collecting;
                    if ends_with_comma(&url)? {
                        url.pop();
                        waiting = true;
                        state = State::SplittingLoop;
                    }
                    check_url(&url)?;
                    urls.push(url.clone());
                    url.clear();
                    tok.clear();
                    if eof || waiting {
                        adjust_widths(&urls, &mut widths, ix, width_required)?;
                        adjust_denses(&urls, &mut denses, ix)?;
                        ix += 1;
                    }
                } else {
                    url.push(c);
                }
            }
            State::Collecting => {
                if is_whitespace(c) {
                    check_token(
                        Token {
                            tok: &tok,
                            extract: &extract,
                            urls: &urls,
                            ix,
                            width_required,
                        },
                        &mut widths,
                        &mut denses,
                    )?;
                    tok.clear();
                    state = State::AfterToken;
                } else if c == ',' {
                    check_token(
                        Token {
                            tok: &tok,
                            extract: &extract,
                            urls: &urls,
                            ix,
                            width_required,
                        },
                        &mut widths,
                        &mut denses,
                    )?;
                    ix += 1;
                    waiting = true;
                    state = State::SplittingLoop;
                } else if c == '(' {
                    tok.push(c);
                    state = State::InParens;
                } else if eof {
                    tok.push(c);
                    check_token(
                        Token {
                            tok: &tok,
                            extract: &extract,
                            urls: &urls,
                            ix,
                            width_required,
                        },
                        &mut widths,
                        &mut denses,
                    )?;
                    break;
                } else {
                    tok.push(c);
                }
            }
            State::InParens => {
                if c == ')' {
                    tok.push(c);
                    tok.push(c);
                    if eof {
                        check_token(
                            Token {
                                tok: &tok,
                                extract: &extract,
                                urls: &urls,
                                ix,
                                width_required,
                            },
                            &mut widths,
                            &mut denses,
                        )?;
                        break;
                    }
                    state = State::Collecting;
                } else if eof {
                    return Err(format!(
                        "Expected right parenthesis character but found {} at {}.",
                        code(&tok),
                        clip(&extract)
                    ));
                } else {
                    tok.push(c);
                }
            }
            State::AfterToken => {
                if is_whitespace(c) {
                    if eof {
                        check_token(
                            Token {
                                tok: &tok,
                                extract: &extract,
                                urls: &urls,
                                ix,
                                width_required,
                            },
                            &mut widths,
                            &mut denses,
                        )?;
                        break;
                    }
                } else {
                    i -= 1;
                    extract.pop();
                    state = State::Collecting;
                }
            }
        }
        i += 1;
    }
    check_widths(&widths, &urls)?;
    if waiting {
        return Err("Ends with empty image-candidate string.".to_owned());
    }
    Ok(Valid {
        has_width: widths.iter().any(|w| *w != NO_WIDTH),
    })
}
