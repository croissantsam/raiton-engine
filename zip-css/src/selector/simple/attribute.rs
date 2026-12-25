use super::Namespace;

/// How an attribute selector compares the attribute value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AttributeOperator {
    /// `[attr]`: the attribute is present.
    Exists,
    /// `[attr=value]`: the value is equal.
    Equals,
    /// `[attr~=value]`: one space separated word is equal.
    Includes,
    /// `[attr|=value]`: the value is equal, or starts with it and a dash.
    DashMatch,
    /// `[attr^=value]`: the value starts with it.
    Prefix,
    /// `[attr$=value]`: the value ends with it.
    Suffix,
    /// `[attr*=value]`: the value contains it.
    Substring,
}

/// The case-sensitivity flag of an attribute selector.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AttributeCase {
    /// No flag: the comparison is byte for byte, except for a legacy HTML
    /// attribute value, as the host decides.
    Default,
    /// The `s` flag: the comparison is byte for byte, and the flag stays in
    /// the CSSOM text.
    Sensitive,
    /// The `i` flag: the comparison ignores ASCII case.
    Insensitive,
}

/// An attribute selector, such as `[type=text]`.
///
/// Values are compared byte for byte unless the `i` flag asks for a comparison
/// that ignores ASCII case. The `s` flag spells the default out and is kept so
/// that CSSOM serialization returns it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AttributeSelector {
    namespace: Namespace,
    name: String,
    operator: AttributeOperator,
    value: String,
    case: AttributeCase,
}

impl AttributeSelector {
    pub(crate) fn with_case(
        namespace: Namespace,
        name: String,
        operator: AttributeOperator,
        value: String,
        case: AttributeCase,
    ) -> Self {
        Self {
            namespace,
            name,
            operator,
            value,
            case,
        }
    }

    /// Returns the namespace qualifier.
    pub fn namespace(&self) -> &Namespace {
        &self.namespace
    }

    /// Returns true when the `i` flag asks for a comparison that ignores case.
    pub fn ignores_case(&self) -> bool {
        self.case == AttributeCase::Insensitive
    }

    /// Returns the case-sensitivity flag as written.
    pub fn case(&self) -> AttributeCase {
        self.case
    }

    /// Returns the attribute name without brackets, as written.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// Returns the comparison operator.
    pub fn operator(&self) -> AttributeOperator {
        self.operator
    }

    /// Returns the comparison value, or an empty string for `Exists`.
    pub fn value(&self) -> &str {
        &self.value
    }

    /// Returns true when `actual` satisfies this attribute selector.
    ///
    /// An empty value never matches for the substring, prefix and suffix forms,
    /// as Selectors Level 4 requires.
    pub fn matches(&self, actual: &str) -> bool {
        self.matches_with_default(actual, false)
    }

    /// Returns true when `actual` satisfies this attribute selector, with the
    /// host deciding whether a missing flag means an ASCII case-insensitive
    /// comparison, as HTML does for some legacy attributes.
    pub(crate) fn matches_with_default(&self, actual: &str, default_ignore_case: bool) -> bool {
        let expected = self.value.as_str();
        let ignore_case = match self.case {
            AttributeCase::Insensitive => true,
            AttributeCase::Sensitive => false,
            AttributeCase::Default => default_ignore_case,
        };
        match self.operator {
            AttributeOperator::Exists => true,
            AttributeOperator::Equals => equal(actual, expected, ignore_case),
            AttributeOperator::Includes => {
                !expected.is_empty()
                    && !expected.contains(char::is_whitespace)
                    && actual
                        .split_ascii_whitespace()
                        .any(|word| equal(word, expected, ignore_case))
            }
            AttributeOperator::DashMatch => dash_match(actual, expected, ignore_case),
            AttributeOperator::Prefix => {
                !expected.is_empty() && prefix(actual, expected, ignore_case)
            }
            AttributeOperator::Suffix => {
                !expected.is_empty() && suffix(actual, expected, ignore_case)
            }
            AttributeOperator::Substring => {
                !expected.is_empty() && substring(actual, expected, ignore_case)
            }
        }
    }
}

/// Compares two values, ignoring ASCII case when the selector asks for it.
fn equal(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual.eq_ignore_ascii_case(expected)
    } else {
        actual == expected
    }
}

/// `[attr|=value]`: equal, or the value and a dash at the start.
fn dash_match(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if equal(actual, expected, ignore_case) {
        return true;
    }
    if ignore_case {
        let actual = actual.as_bytes();
        let expected = expected.as_bytes();
        actual.len() > expected.len()
            && actual[..expected.len()].eq_ignore_ascii_case(expected)
            && actual[expected.len()] == b'-'
    } else {
        actual
            .strip_prefix(expected)
            .is_some_and(|rest| rest.starts_with('-'))
    }
}

/// `[attr^=value]`: starts with the value.
fn prefix(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual.len() >= expected.len()
            && actual.as_bytes()[..expected.len()].eq_ignore_ascii_case(expected.as_bytes())
    } else {
        actual.starts_with(expected)
    }
}

/// `[attr$=value]`: ends with the value.
fn suffix(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual.len() >= expected.len()
            && actual.as_bytes()[actual.len() - expected.len()..]
                .eq_ignore_ascii_case(expected.as_bytes())
    } else {
        actual.ends_with(expected)
    }
}

/// `[attr*=value]`: contains the value.
fn substring(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual
            .as_bytes()
            .windows(expected.len())
            .any(|window| window.eq_ignore_ascii_case(expected.as_bytes()))
    } else {
        actual.contains(expected)
    }
}
