//! `image-set()` option selection for layout images.
//!
//! The engine paints at a device pixel ratio of 1, so the pick is the valid
//! option with the smallest resolution at least 1x, or the largest resolution
//! when every option is below 1x. An option with an empty URL, a negative or
//! zero resolution, or an unsupported image type does not take part.

/// Selects one URL from an `image-set()` text.
pub(super) fn pick(part: &str) -> Option<(String, f64)> {
    let lower = part.to_ascii_lowercase();
    let open = lower.find('(')?;
    let name = lower.get(..open)?.trim();
    if !name.eq_ignore_ascii_case("image-set") && !name.eq_ignore_ascii_case("-webkit-image-set") {
        return None;
    }
    let inside = part.get(open + 1..)?.strip_suffix(')')?;
    let mut options = Vec::new();
    for text in split_top_level(inside) {
        if let Some(option) = parse_option(text) {
            options.push(option);
        }
    }
    if options.is_empty() {
        return None;
    }
    let mut chosen: Option<(f64, usize, &str)> = None;
    for (index, option) in options.iter().enumerate() {
        if option.resolution >= 1.0 - 1e-9
            && chosen
                .as_ref()
                .is_none_or(|(best, _, _)| option.resolution < *best - 1e-9)
        {
            chosen = Some((option.resolution, index, option.url.as_str()));
        }
    }
    if chosen.is_none() {
        for (index, option) in options.iter().enumerate() {
            if chosen
                .as_ref()
                .is_none_or(|(best, _, _)| option.resolution > *best + 1e-9)
            {
                chosen = Some((option.resolution, index, option.url.as_str()));
            }
        }
    }
    chosen.map(|(resolution, _, url)| (url.to_owned(), resolution))
}

/// One valid option of an `image-set()`.
struct Candidate {
    /// The URL of the image.
    url: String,
    /// The resolution in device pixels per CSS pixel.
    resolution: f64,
}

/// Parses one option: an image, an optional resolution and an optional type.
fn parse_option(text: &str) -> Option<Candidate> {
    let text = text.trim();
    let (url, rest) = parse_image(text)?;
    if url.is_empty() {
        return None;
    }
    let mut resolution = 1.0;
    for token in value_tokens(rest) {
        let lower = token.to_ascii_lowercase();
        if let Some(inner) = lower
            .strip_prefix("type(")
            .and_then(|value| value.strip_suffix(')'))
        {
            let kind = inner.trim().trim_matches(['\'', '"']);
            if !supported_type(kind) {
                return None;
            }
            continue;
        }
        let value = if lower.starts_with("calc(") {
            let inner = lower.strip_prefix("calc(")?.strip_suffix(')')?;
            eval_resolution(inner)?
        } else {
            resolution_value(&lower)?
        };
        if !value.is_finite() || value <= 0.0 {
            return None;
        }
        resolution = value;
    }
    Some(Candidate { url, resolution })
}

/// Reads the image of one option and returns the text after it.
fn parse_image(text: &str) -> Option<(String, &str)> {
    let lower = text.to_ascii_lowercase();
    if lower.starts_with("url(") {
        let rest = text.get(4..)?;
        let trimmed = rest.trim_start();
        let offset = rest.len() - trimmed.len();
        if let Some(quote) = trimmed.chars().next().filter(|c| *c == '\'' || *c == '"') {
            let inner = trimmed.get(1..)?;
            let close = inner.find(quote)?;
            let url = inner.get(..close)?.trim().to_owned();
            let after = inner.get(close + 1..)?;
            let close_paren = after.find(')')?;
            let tail = text.get(4 + offset + 1 + close + 1 + close_paren + 1..)?;
            return Some((url, tail));
        }
        let close = trimmed.find(')')?;
        let url = trimmed.get(..close)?.trim().to_owned();
        let tail = trimmed.get(close + 1..)?;
        return Some((url, tail));
    }
    let quote = text.chars().next().filter(|c| *c == '\'' || *c == '"')?;
    let inner = text.get(1..)?;
    let close = inner.find(quote)?;
    let url = inner.get(..close)?.trim().to_owned();
    let tail = inner.get(close + 1..)?;
    Some((url, tail))
}

/// Splits the tokens after an image: resolutions and `type(...)`.
fn value_tokens(text: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut depth = 0_usize;
    let mut start = None;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            c if c.is_whitespace() && depth == 0 => {
                if let Some(begin) = start.take() {
                    if let Some(value) = text.get(begin..index) {
                        tokens.push(value);
                    }
                }
            }
            _ => {
                if start.is_none() {
                    start = Some(index);
                }
            }
        }
    }
    if let Some(begin) = start
        && let Some(value) = text.get(begin..)
    {
        tokens.push(value);
    }
    tokens
}

/// Reports whether a MIME type is an image type the engine can decode.
fn supported_type(kind: &str) -> bool {
    matches!(
        kind,
        "image/png"
            | "image/jpeg"
            | "image/jpg"
            | "image/gif"
            | "image/webp"
            | "image/bmp"
            | "image/svg+xml"
            | "image/x-icon"
            | "image/vnd.microsoft.icon"
    )
}

/// Reads one resolution token into device pixels per CSS pixel.
fn resolution_value(token: &str) -> Option<f64> {
    for (suffix, scale) in [
        ("dppx", 1.0),
        ("x", 1.0),
        ("dpi", 1.0 / 96.0),
        ("dpcm", 2.54 / 96.0),
    ] {
        if let Some(number) = token.strip_suffix(suffix) {
            let value: f64 = number.trim().parse().ok()?;
            return Some(value * scale);
        }
    }
    None
}

/// Splits text at top-level commas.
fn split_top_level(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0_usize;
    let mut start = 0_usize;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            ',' if depth == 0 => {
                if let Some(part) = text.get(start..index) {
                    parts.push(part.trim());
                }
                start = index + 1;
            }
            _ => {}
        }
    }
    if let Some(part) = text.get(start..) {
        parts.push(part.trim());
    }
    parts
}

/// Evaluates a resolution math expression in device pixels per CSS pixel.
fn eval_resolution(text: &str) -> Option<f64> {
    let mut evaluator = Expr { text, index: 0 };
    let value = evaluator.sum()?;
    evaluator.skip_space();
    (evaluator.index == evaluator.text.len()).then_some(value)
}

/// A small arithmetic evaluator for `calc()` resolution values.
struct Expr<'a> {
    /// The text being read.
    text: &'a str,
    /// The byte position of the next character.
    index: usize,
}

impl Expr<'_> {
    /// Skips white space.
    fn skip_space(&mut self) {
        while let Some(character) = self.peek() {
            if character.is_whitespace() {
                self.index += character.len_utf8();
            } else {
                break;
            }
        }
    }

    /// Returns the next character without consuming it.
    fn peek(&self) -> Option<char> {
        self.text.get(self.index..)?.chars().next()
    }

    /// Reads a sum or difference of products.
    fn sum(&mut self) -> Option<f64> {
        let mut value = self.product()?;
        loop {
            self.skip_space();
            let Some(character) = self.peek() else {
                return Some(value);
            };
            if character != '+' && character != '-' {
                return Some(value);
            }
            self.index += 1;
            let right = self.product()?;
            value = if character == '+' {
                value + right
            } else {
                value - right
            };
        }
    }

    /// Reads a product or quotient of values.
    fn product(&mut self) -> Option<f64> {
        let mut value = self.value()?;
        loop {
            self.skip_space();
            let Some(character) = self.peek() else {
                return Some(value);
            };
            if character != '*' && character != '/' {
                return Some(value);
            }
            self.index += 1;
            let right = self.value()?;
            value = if character == '*' {
                value * right
            } else {
                value / right
            };
        }
    }

    /// Reads a number with optional unit, a parenthesized sum or a sign.
    fn value(&mut self) -> Option<f64> {
        self.skip_space();
        let character = self.peek()?;
        if character == '(' {
            self.index += 1;
            let value = self.sum()?;
            self.skip_space();
            if self.peek() != Some(')') {
                return None;
            }
            self.index += 1;
            return Some(value);
        }
        if character == '+' || character == '-' {
            self.index += 1;
            let value = self.value()?;
            return Some(if character == '-' { -value } else { value });
        }
        let start = self.index;
        while let Some(c) = self.peek() {
            if c.is_ascii_alphanumeric() || c == '.' {
                self.index += c.len_utf8();
            } else {
                break;
            }
        }
        let token = self.text.get(start..self.index)?;
        if token.is_empty() {
            return None;
        }
        resolution_value(&token.to_ascii_lowercase()).or_else(|| token.parse::<f64>().ok())
    }
}
