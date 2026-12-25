use super::PropertyId;

impl PropertyId {
    /// Returns the index of the property in a computed style array.
    pub const fn index(self) -> usize {
        self as usize
    }
}

impl PropertyId {
    /// Number of known properties.
    pub const COUNT: usize = 252;
}
