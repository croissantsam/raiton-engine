/// The `An+B` microsyntax of `:nth-child()` and `:nth-of-type()`.
///
/// `a` is the step and `b` the offset, so `2n+1` is `a = 2, b = 1`, `odd` is
/// `a = 2, b = 1` and `3` is `a = 0, b = 3`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AnPlusB {
    a: i64,
    b: i64,
}

impl AnPlusB {
    /// Parses an `An+B` value, or returns `None` when it is invalid.
    ///
    /// It accepts `odd`, `even`, an integer, `n`, `2n`, `2n+1`, `-n+3` and
    /// `-2n-1`, with whitespace around the sign between the two parts.
    pub fn parse(input: &str) -> Option<Self> {
        let text = input.trim().to_ascii_lowercase();
        if text.is_empty() {
            return None;
        }
        match text.as_str() {
            "odd" => return Some(Self { a: 2, b: 1 }),
            "even" => return Some(Self { a: 2, b: 0 }),
            _ => {}
        }
        if let Some(b) = parse_integer(&text) {
            return Some(Self { a: 0, b });
        }
        // An+B: `[+-]? <digits>? n` with no inner whitespace, then an
        // optional `[+-] <digits>` where whitespace fits around the sign.
        let at = text.find('n')?;
        let coefficient = &text[..at];
        if coefficient.chars().any(char::is_whitespace) {
            return None;
        }
        let a = match coefficient {
            "" | "+" => 1,
            "-" => -1,
            _ => parse_integer(coefficient)?,
        };
        let rest = text[at + 1..].trim_start();
        if rest.is_empty() {
            return Some(Self { a, b: 0 });
        }
        let sign = rest.chars().next()?;
        if sign != '+' && sign != '-' {
            return None;
        }
        let after = rest[1..].trim();
        if after.is_empty()
            || after.contains(char::is_whitespace)
            || after.starts_with('+')
            || after.starts_with('-')
        {
            return None;
        }
        // Keep the sign with the digits, so a negative offset that fits the
        // int range — `-2147483648` — is not clamped to `INT_MAX` first.
        let signed = if sign == '-' {
            format!("-{after}")
        } else {
            after.to_owned()
        };
        let b = parse_integer(&signed)?;
        Some(Self { a, b })
    }

    /// Returns the step and the offset.
    pub fn coefficients(self) -> (i64, i64) {
        (self.a, self.b)
    }

    /// Serializes the value in canonical `An+B` form, such as `2n+1` or `n`.
    pub fn to_css(self) -> String {
        if self.a == 0 {
            return self.b.to_string();
        }
        let mut text = String::new();
        match self.a {
            1 => text.push('n'),
            -1 => text.push_str("-n"),
            coefficient => {
                text.push_str(&coefficient.to_string());
                text.push('n');
            }
        }
        if self.b > 0 {
            text.push('+');
            text.push_str(&self.b.to_string());
        } else if self.b < 0 {
            text.push_str(&self.b.to_string());
        }
        text
    }

    /// Returns true when the one-based `index` satisfies `An+B`.
    ///
    /// The step must divide the distance from the offset, and the result must
    /// be a non-negative `n`.
    pub fn matches(self, index: u32) -> bool {
        let index = i64::from(index);
        if self.a == 0 {
            return index == self.b;
        }
        let distance = index - self.b;
        distance % self.a == 0 && distance / self.a >= 0
    }
}

/// Parses an optionally signed run of ASCII digits, clamped to the range of
/// a 32-bit signed integer.
///
/// Selectors Level 4 clamps an `An+B` coefficient that overflows the int range
/// to `INT_MIN` or `INT_MAX` instead of rejecting the selector.
fn parse_integer(text: &str) -> Option<i64> {
    let (negative, digits) = match text.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, text.strip_prefix('+').unwrap_or(text)),
    };
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let mut value: i64 = 0;
    for byte in digits.bytes() {
        value = value
            .saturating_mul(10)
            .saturating_add(i64::from(byte - b'0'));
    }
    let max = if negative {
        i64::from(i32::MAX) + 1
    } else {
        i64::from(i32::MAX)
    };
    let clamped = value.min(max);
    Some(if negative { -clamped } else { clamped })
}
