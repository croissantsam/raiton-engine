//! The reader of a `calc()` expression in a length.
//!
//! A length becomes a pixel part plus a percentage part, so `calc(100% - 20px)`
//! is one value that resolves against the base of its caller. A product of two
//! lengths and a division by a length give nothing, and a bare number is not a
//! length here.

use super::ROOT_FONT;
use super::function;

/// A length as a pixel part and a percentage part, which `calc()` can sum.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Sum {
    /// The pixel part of the sum.
    pub(crate) px: f32,
    /// The percentage part, as a fraction of the base.
    pub(crate) percent: f32,
}

impl Sum {
    /// Adds two sums, term by term.
    fn add(self, other: Self) -> Self {
        Self {
            px: self.px + other.px,
            percent: self.percent + other.percent,
        }
    }

    /// Multiplies both parts by one number.
    fn scale(self, factor: f32) -> Self {
        Self {
            px: self.px * factor,
            percent: self.percent * factor,
        }
    }
}

/// Returns the text inside `calc(...)`.
///
/// A `calc()` inside a `calc()` is one value, so the nested form is unwrapped
/// until a plain expression is left.
pub(super) fn calc_inside(mut value: &str) -> Option<&str> {
    loop {
        let head = value.get(..5)?;
        head.eq_ignore_ascii_case("calc(").then_some(())?;
        value = value.get(5..)?.strip_suffix(')')?;
        if !value
            .trim_start()
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("calc("))
        {
            return Some(value);
        }
    }
}

/// Returns the name of a length function and the text inside it.
///
/// `min()`, `max()` and `clamp()` take a list of lengths, so the caller splits
/// them further; a name the reader does not know gives nothing.
pub(super) fn function(value: &str) -> Option<(&'static str, &str)> {
    let value = value.trim();
    let open = value.find('(')?;
    let name = value.get(..open)?.trim();
    let inside = value.get(open + 1..)?.strip_suffix(')')?;
    let kind = if name.eq_ignore_ascii_case("min") {
        "min"
    } else if name.eq_ignore_ascii_case("max") {
        "max"
    } else if name.eq_ignore_ascii_case("clamp") {
        "clamp"
    } else {
        return None;
    };
    Some((kind, inside))
}

/// Splits the arguments of a length function at its top-level commas.
///
/// Returns the number of arguments written into `out`, or `None` when there
/// are more arguments than `out` holds or one of them is empty.
pub(super) fn arguments<'a>(text: &'a str, out: &mut [&'a str]) -> Option<usize> {
    let mut count = 0;
    let mut depth = 0usize;
    let mut start = 0usize;
    for (at, byte) in text.bytes().enumerate() {
        match byte {
            b'(' => depth += 1,
            b')' => depth = depth.checked_sub(1)?,
            b',' if depth == 0 => {
                let argument = text.get(start..at)?.trim();
                if argument.is_empty() {
                    return None;
                }
                *out.get_mut(count)? = argument;
                count += 1;
                start = at + 1;
            }
            _ => {}
        }
    }
    if depth != 0 {
        return None;
    }
    let last = text.get(start..)?.trim();
    if last.is_empty() {
        return None;
    }
    *out.get_mut(count)? = last;
    Some(count + 1)
}

/// Reads a `calc()` expression into a sum.
///
/// A sum or a difference of lengths, parentheses, a length times a number and
/// a length divided by a number are read. A product of two lengths and a
/// division by a length give nothing, as CSS says, and so does a bare number
/// where a length is expected.
pub(super) fn expression(text: &str, font_size: f32, ch: f32) -> Option<Sum> {
    // `calc()` is allowed inside an argument of `min()`, `max()` and `clamp()`,
    // so the wrapper is opened here before the sum is read.
    let text = match calc_inside(text.trim()) {
        Some(inside) => inside,
        None => text.trim(),
    };
    let mut calc = Calc {
        text: text.as_bytes(),
        at: 0,
        font_size,
        ch,
    };
    let sum = calc.sum()?;
    calc.spaces();
    (calc.at == calc.text.len()).then_some(sum)
}

/// A reader for the inside of one `calc()`.
struct Calc<'a> {
    /// The bytes of the expression.
    text: &'a [u8],
    /// The byte being read.
    at: usize,
    /// Font size of the element, for `em` and `ex`.
    font_size: f32,
    /// Advance of `0` of the element's font, for `ch`.
    ch: f32,
}

impl Calc<'_> {
    /// Skips spaces.
    fn spaces(&mut self) {
        while self.text.get(self.at) == Some(&b' ') {
            self.at += 1;
        }
    }

    /// Returns the byte at the cursor, when there is one.
    fn peek(&self) -> Option<u8> {
        self.text.get(self.at).copied()
    }

    /// Reads a sum or a difference of terms.
    fn sum(&mut self) -> Option<Sum> {
        let mut total = self.term()?;
        loop {
            self.spaces();
            match self.peek() {
                Some(b'+') => {
                    self.at += 1;
                    total = total.add(self.term()?);
                }
                Some(b'-') => {
                    self.at += 1;
                    total = total.add(self.term()?.scale(-1.0));
                }
                _ => return Some(total),
            }
        }
    }

    /// Reads a length, with an optional product or division by a number.
    fn term(&mut self) -> Option<Sum> {
        let mut value = self.factor()?;
        loop {
            self.spaces();
            match self.peek() {
                Some(b'*') => {
                    self.at += 1;
                    value = value.scale(self.number()?);
                }
                Some(b'/') => {
                    self.at += 1;
                    let divisor = self.number()?;
                    if divisor == 0.0 {
                        return None;
                    }
                    value = value.scale(1.0 / divisor);
                }
                _ => return Some(value),
            }
        }
    }

    /// Reads a parenthesized sum, a nested length function, or one length with
    /// its unit.
    fn factor(&mut self) -> Option<Sum> {
        self.spaces();
        if let Some(sum) = self.nested() {
            return Some(sum);
        }
        if self.peek() == Some(b'(') {
            self.at += 1;
            let value = self.sum()?;
            self.spaces();
            if self.peek() != Some(b')') {
                return None;
            }
            self.at += 1;
            return Some(value);
        }
        let number = self.number()?;
        self.unit(number)
    }

    /// Reads a `min()`, `max()` or `clamp()` at the cursor, when one starts.
    ///
    /// Only a list that compares without a base is read here: the comparison
    /// happens at read time, because a `calc()` cannot carry a list of mixed
    /// pixels and percentages.
    fn nested(&mut self) -> Option<Sum> {
        let rest = std::str::from_utf8(self.text.get(self.at..)?).ok()?;
        let open = rest.find('(')?;
        let name = rest.get(..open)?.trim();
        let kind = if name.eq_ignore_ascii_case("min") {
            "min"
        } else if name.eq_ignore_ascii_case("max") {
            "max"
        } else if name.eq_ignore_ascii_case("clamp") {
            "clamp"
        } else {
            return None;
        };
        let mut depth = 0usize;
        let mut close = None;
        for (at, byte) in rest.bytes().enumerate().skip(open) {
            match byte {
                b'(' => depth += 1,
                b')' => {
                    depth = depth.checked_sub(1)?;
                    if depth == 0 {
                        close = Some(at);
                        break;
                    }
                }
                _ => {}
            }
        }
        let inside = rest.get(open + 1..close?)?;
        let sum = function::sum(kind, inside, self.font_size, self.ch)?;
        self.at += close? + 1;
        Some(sum)
    }

    /// Reads one signed number.
    fn number(&mut self) -> Option<f32> {
        self.spaces();
        let start = self.at;
        if self.peek() == Some(b'-') || self.peek() == Some(b'+') {
            self.at += 1;
        }
        while matches!(self.peek(), Some(byte) if byte.is_ascii_digit()) {
            self.at += 1;
        }
        if self.peek() == Some(b'.') {
            self.at += 1;
            while matches!(self.peek(), Some(byte) if byte.is_ascii_digit()) {
                self.at += 1;
            }
        }
        let text = std::str::from_utf8(self.text.get(start..self.at)?).ok()?;
        text.parse::<f32>().ok()
    }

    /// Attaches the unit that follows a number to it.
    fn unit(&mut self, number: f32) -> Option<Sum> {
        let rest = std::str::from_utf8(self.text.get(self.at..)?).ok()?;
        let units = [
            ("px", 1.0),
            ("pt", 96.0 / 72.0),
            ("in", 96.0),
            ("cm", 96.0 / 2.54),
            ("mm", 96.0 / 25.4),
            ("pc", 16.0),
            ("rem", ROOT_FONT),
            ("em", self.font_size),
            ("ex", self.font_size * 0.8),
            ("ch", self.ch),
        ];
        for (name, unit) in units {
            if rest.starts_with(name) {
                self.at += name.len();
                return Some(Sum {
                    px: number * unit,
                    percent: 0.0,
                });
            }
        }
        if rest.starts_with('%') {
            self.at += 1;
            return Some(Sum {
                px: 0.0,
                percent: number / 100.0,
            });
        }
        None
    }
}
