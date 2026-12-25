//! Number, flag and separator readers for the path reader.

use super::Reader;

impl Reader<'_> {
    pub(super) fn pair(&mut self, relative: bool) -> Option<[f32; 2]> {
        let x = self.number()?;
        let y = self.number()?;
        Some(if relative {
            [self.current[0] + x, self.current[1] + y]
        } else {
            [x, y]
        })
    }

    pub(super) fn skip_separators(&mut self) {
        while self.pos < self.bytes.len()
            && (self.bytes[self.pos].is_ascii_whitespace() || self.bytes[self.pos] == b',')
        {
            self.pos += 1;
        }
    }

    pub(super) fn number(&mut self) -> Option<f32> {
        self.skip_separators();
        let start = self.pos;
        if self
            .bytes
            .get(self.pos)
            .is_some_and(|byte| *byte == b'+' || *byte == b'-')
        {
            self.pos += 1;
        }
        while self
            .bytes
            .get(self.pos)
            .is_some_and(|byte| byte.is_ascii_digit() || *byte == b'.')
        {
            self.pos += 1;
        }
        if self
            .bytes
            .get(self.pos)
            .is_some_and(|byte| matches!(byte, b'e' | b'E'))
        {
            let exponent = self.pos;
            self.pos += 1;
            if self
                .bytes
                .get(self.pos)
                .is_some_and(|byte| *byte == b'+' || *byte == b'-')
            {
                self.pos += 1;
            }
            let digits = self.pos;
            while self.bytes.get(self.pos).is_some_and(u8::is_ascii_digit) {
                self.pos += 1;
            }
            if digits == self.pos {
                self.pos = exponent;
            }
        }
        if self.pos == start {
            return None;
        }
        let text = std::str::from_utf8(&self.bytes[start..self.pos]).ok()?;
        let value = text.parse::<f32>().ok()?;
        Some(value)
    }

    pub(super) fn flag(&mut self) -> Option<bool> {
        self.skip_separators();
        let byte = *self.bytes.get(self.pos)?;
        match byte {
            b'0' => {
                self.pos += 1;
                Some(false)
            }
            b'1' => {
                self.pos += 1;
                Some(true)
            }
            _ => None,
        }
    }
}
