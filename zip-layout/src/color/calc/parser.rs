//! Recursive descent evaluator of a CSS math expression.

use super::Units;
use super::lexer::Token;
use std::f64::consts::PI;

/// One evaluated value, with or without a unit.
#[derive(Clone, Copy, Debug)]
pub(super) struct Value {
    pub(super) number: f64,
    pub(super) dimension: bool,
}

impl Value {
    /// A unitless number.
    const fn scalar(number: f64) -> Self {
        Self {
            number,
            dimension: false,
        }
    }
}

/// A recursive descent evaluator over the tokens.
pub(super) struct Parser<'a> {
    pub(super) tokens: &'a [Token],
    pub(super) index: usize,
    pub(super) units: Units,
}

impl Parser<'_> {
    /// Peeking at the current token.
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.index)
    }

    /// Consumes the current token.
    fn next(&mut self) -> Option<Token> {
        let token = self.tokens.get(self.index)?.clone();
        self.index += 1;
        Some(token)
    }

    /// Addition and subtraction, which bind least tightly.
    pub(super) fn expression(&mut self) -> Option<Value> {
        let mut left = self.term()?;
        while let Some(Token::Op(operator @ ('+' | '-'))) = self.peek().cloned() {
            self.index += 1;
            let right = self.term()?;
            left = add(left, right, operator)?;
        }
        Some(left)
    }

    /// Multiplication and division.
    fn term(&mut self) -> Option<Value> {
        let mut left = self.unary()?;
        while let Some(Token::Op(operator @ ('*' | '/'))) = self.peek().cloned() {
            self.index += 1;
            let right = self.unary()?;
            left = multiply(left, right, operator)?;
        }
        Some(left)
    }

    /// A leading sign on one value.
    fn unary(&mut self) -> Option<Value> {
        match self.peek().cloned() {
            Some(Token::Op('-')) => {
                self.index += 1;
                let value = self.unary()?;
                Some(Value {
                    number: -value.number,
                    dimension: value.dimension,
                })
            }
            Some(Token::Op('+')) => {
                self.index += 1;
                self.unary()
            }
            _ => self.primary(),
        }
    }

    /// One number, keyword, function call or parenthesized expression.
    fn primary(&mut self) -> Option<Value> {
        match self.next()? {
            Token::Number(number, unit) => self.unit(number, &unit),
            Token::Ident(name) => {
                if self
                    .peek()
                    .is_some_and(|token| matches!(token, Token::Open))
                {
                    self.index += 1;
                    let value = self.call(&name)?;
                    if !matches!(self.next()?, Token::Close) {
                        return None;
                    }
                    Some(value)
                } else {
                    match name.as_str() {
                        "pi" => Some(Value::scalar(PI)),
                        "e" => Some(Value::scalar(std::f64::consts::E)),
                        "infinity" => Some(Value::scalar(f64::INFINITY)),
                        "nan" => Some(Value::scalar(f64::NAN)),
                        _ => None,
                    }
                }
            }
            Token::Open => {
                let value = self.expression()?;
                if !matches!(self.next()?, Token::Close) {
                    return None;
                }
                Some(value)
            }
            _ => None,
        }
    }

    /// Converts a number with its unit into the target dimension.
    fn unit(&self, number: f64, unit: &str) -> Option<Value> {
        if unit.is_empty() {
            return Some(Value::scalar(number));
        }
        let factor = if self.units.angle {
            match unit {
                "%" => self.units.percent / 100.0,
                "deg" => 1.0,
                "rad" => 180.0 / PI,
                "grad" => 0.9,
                "turn" => 360.0,
                _ => return None,
            }
        } else {
            match unit {
                "%" => self.units.percent / 100.0,
                "px" => 1.0,
                "em" => self.units.font,
                "ch" => self.units.font,
                "ex" => self.units.font * 0.5,
                "rem" => 16.0,
                "lh" => self.units.line_height,
                "cm" => 96.0 / 2.54,
                "mm" => 96.0 / 25.4,
                "q" => 96.0 / 25.4 / 4.0,
                "in" => 96.0,
                "pt" => 96.0 / 72.0,
                "pc" => 16.0,
                _ => return None,
            }
        };
        Some(Value {
            number: number * factor,
            dimension: true,
        })
    }

    /// Evaluates one function call; the opening parenthesis is consumed.
    fn call(&mut self, name: &str) -> Option<Value> {
        if name == "calc" {
            return self.expression();
        }
        let mut arguments = Vec::new();
        loop {
            arguments.push(self.expression()?);
            match self.peek()? {
                Token::Comma => {
                    self.index += 1;
                }
                Token::Close => break,
                _ => return None,
            }
        }
        let first = *arguments.first()?;
        match name {
            "min" => arguments.iter().copied().reduce(|left, right| {
                if left.number <= right.number {
                    left
                } else {
                    right
                }
            }),
            "max" => arguments.iter().copied().reduce(|left, right| {
                if left.number >= right.number {
                    left
                } else {
                    right
                }
            }),
            "clamp" => {
                if arguments.len() != 3 {
                    return None;
                }
                let low = arguments[0];
                let middle = arguments[1];
                let high = arguments[2];
                if low.dimension != middle.dimension || middle.dimension != high.dimension {
                    return None;
                }
                Some(Value {
                    number: middle.number.max(low.number).min(high.number),
                    dimension: middle.dimension,
                })
            }
            "abs" => Some(Value {
                number: first.number.abs(),
                dimension: first.dimension,
            }),
            "sign" => Some(Value::scalar(if first.number > 0.0 {
                1.0
            } else if first.number < 0.0 {
                -1.0
            } else {
                0.0
            })),
            "floor" | "ceil" | "round" => Some(Value {
                number: match name {
                    "floor" => first.number.floor(),
                    "ceil" => first.number.ceil(),
                    _ => first.number.round(),
                },
                dimension: first.dimension,
            }),
            "mod" | "rem" => {
                let second = arguments.get(1)?.number;
                let number = if name == "mod" {
                    first.number.rem_euclid(second)
                } else {
                    first.number % second
                };
                Some(Value {
                    number,
                    dimension: first.dimension,
                })
            }
            "sqrt" | "exp" | "sin" | "cos" | "tan" | "pow" | "hypot" | "log" => {
                let second = arguments.get(1).map_or(1.0, |value| value.number);
                let number = match name {
                    "sqrt" => first.number.sqrt(),
                    "exp" => first.number.exp(),
                    "sin" => first.number.to_radians().sin(),
                    "cos" => first.number.to_radians().cos(),
                    "tan" => first.number.to_radians().tan(),
                    "pow" => first.number.powf(second),
                    "hypot" => first.number.hypot(second),
                    _ => first.number.ln(),
                };
                Some(Value::scalar(number))
            }
            "asin" | "acos" | "atan" | "atan2" => {
                let second = arguments.get(1).map_or(1.0, |value| value.number);
                let number = match name {
                    "asin" => first.number.asin().to_degrees(),
                    "acos" => first.number.acos().to_degrees(),
                    "atan" => first.number.atan().to_degrees(),
                    _ => first.number.atan2(second).to_degrees(),
                };
                Some(Value {
                    number,
                    dimension: self.units.angle,
                })
            }
            _ => None,
        }
    }
}

/// Adds or subtracts two values, which need the same dimension.
fn add(left: Value, right: Value, operator: char) -> Option<Value> {
    let sign = if operator == '-' { -1.0 } else { 1.0 };
    if left.dimension == right.dimension {
        return Some(Value {
            number: left.number + sign * right.number,
            dimension: left.dimension,
        });
    }
    // A unitless zero can take the dimension of the other side.
    if !left.dimension && left.number == 0.0 {
        return Some(Value {
            number: sign * right.number,
            dimension: right.dimension,
        });
    }
    if !right.dimension && right.number == 0.0 {
        return Some(Value {
            number: left.number,
            dimension: left.dimension,
        });
    }
    None
}

/// Multiplies or divides two values; at most one side carries a unit.
fn multiply(left: Value, right: Value, operator: char) -> Option<Value> {
    if operator == '*' {
        if left.dimension && right.dimension {
            return None;
        }
        return Some(Value {
            number: left.number * right.number,
            dimension: left.dimension || right.dimension,
        });
    }
    if right.dimension {
        if !left.dimension {
            return None;
        }
        return Some(Value::scalar(left.number / right.number));
    }
    Some(Value {
        number: left.number / right.number,
        dimension: left.dimension,
    })
}
