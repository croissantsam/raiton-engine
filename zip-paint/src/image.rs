//! An 8-bit sRGB canvas of the Zip web engine.
//!
//! Only pixels leave the engine. Layout boxes and computed styles stay private;
//! an image is the one rendering value a host receives.
//!
//! An image is 8-bit sRGB with straight alpha. The pixels are row-major, four
//! bytes per pixel in red, green, blue, alpha order, and the first row is the
//! top of the page.

/// An 8-bit sRGB image, row-major, four bytes per pixel.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RgbaImage {
    width: u32,
    height: u32,
    pixels: Vec<u8>,
}

impl RgbaImage {
    /// The color of an empty canvas: opaque white.
    pub const WHITE: [u8; 4] = [255, 255, 255, 255];

    /// Creates a transparent black image.
    ///
    /// Returns `None` when either side is zero or when the buffer would not fit
    /// in memory. The buffer is `width * height * 4` bytes.
    #[must_use]
    pub fn new(width: u32, height: u32) -> Option<Self> {
        let length = usize::try_from(width)
            .ok()?
            .checked_mul(usize::try_from(height).ok()?)?
            .checked_mul(4)?;
        if length == 0 {
            return None;
        }
        Some(Self {
            width,
            height,
            pixels: vec![0; length],
        })
    }

    /// Creates an image where every pixel has one color.
    ///
    /// Returns `None` under the same rules as [`RgbaImage::new`].
    #[must_use]
    pub fn filled(width: u32, height: u32, rgba: [u8; 4]) -> Option<Self> {
        let mut image = Self::new(width, height)?;
        image.fill(rgba);
        Some(image)
    }

    /// Creates an image from one buffer of RGBA bytes.
    ///
    /// Returns `None` when the dimensions are zero or the buffer length is not
    /// `width * height * 4` bytes.
    pub(crate) fn from_pixels(width: u32, height: u32, pixels: Vec<u8>) -> Option<Self> {
        let expected = usize::try_from(width)
            .ok()?
            .checked_mul(usize::try_from(height).ok()?)?;
        if expected == 0 || pixels.len() != expected.checked_mul(4)? {
            return None;
        }
        Some(Self {
            width,
            height,
            pixels,
        })
    }

    /// Sets every pixel to one color.
    pub fn fill(&mut self, rgba: [u8; 4]) {
        for pixel in self.pixels.chunks_exact_mut(4) {
            pixel.copy_from_slice(&rgba);
        }
    }

    /// Sets every pixel of one rectangle to one color.
    ///
    /// The rectangle is clipped to the image, so a negative origin or a size
    /// that runs past the edge paints only the part inside it. A zero size and
    /// an empty intersection paint nothing.
    pub fn fill_rect(&mut self, x: i32, y: i32, width: u32, height: u32, rgba: [u8; 4]) {
        let image_width = i64::from(self.width);
        let image_height = i64::from(self.height);
        let left = i64::from(x).max(0);
        let top = i64::from(y).max(0);
        let right = (i64::from(x) + i64::from(width)).min(image_width);
        let bottom = (i64::from(y) + i64::from(height)).min(image_height);
        if left >= right || top >= bottom {
            return;
        }
        for row in top..bottom {
            let start = ((row * image_width + left) * 4) as usize;
            let end = ((row * image_width + right) * 4) as usize;
            if let Some(line) = self.pixels.get_mut(start..end) {
                for pixel in line.chunks_exact_mut(4) {
                    pixel.copy_from_slice(&rgba);
                }
            }
        }
    }

    /// Returns the width in pixels.
    #[must_use]
    pub fn width(&self) -> u32 {
        self.width
    }

    /// Returns the height in pixels.
    #[must_use]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Returns the whole buffer, in row-major red, green, blue, alpha order.
    #[must_use]
    pub fn pixels(&self) -> &[u8] {
        &self.pixels
    }

    /// Sets one pixel, and does nothing outside the image.
    pub fn set_pixel(&mut self, x: u32, y: u32, rgba: [u8; 4]) {
        if x >= self.width || y >= self.height {
            return;
        }
        let offset = (usize::try_from(y).ok().and_then(|row| {
            usize::try_from(self.width)
                .ok()
                .and_then(|width| row.checked_mul(width))
        }))
        .and_then(|start| start.checked_add(usize::try_from(x).ok()?))
        .and_then(|index| index.checked_mul(4));
        if let Some(pixel) = offset.and_then(|offset| self.pixels.get_mut(offset..offset + 4)) {
            pixel.copy_from_slice(&rgba);
        }
    }

    /// Returns a copy scaled to the given size with nearest-neighbor sampling.
    ///
    /// Returns `None` when either side is zero, the source is empty, or the
    /// result does not fit in memory.
    #[must_use]
    pub fn scaled_nearest(&self, width: u32, height: u32) -> Option<Self> {
        if width == 0 || height == 0 || self.width == 0 || self.height == 0 {
            return None;
        }
        let mut result = Self::new(width, height)?;
        for y in 0..height {
            let source_y = (u64::from(y) * u64::from(self.height) / u64::from(height))
                .min(u64::from(self.height - 1)) as u32;
            for x in 0..width {
                let source_x = (u64::from(x) * u64::from(self.width) / u64::from(width))
                    .min(u64::from(self.width - 1)) as u32;
                if let Some(pixel) = self.pixel(source_x, source_y) {
                    result.set_pixel(x, y, pixel);
                }
            }
        }
        Some(result)
    }

    /// Returns a copy of one rectangular region of the image.
    ///
    /// Returns `None` when the region is empty, lies outside the image, or
    /// does not fit in memory.
    #[must_use]
    pub fn crop(&self, left: u32, top: u32, width: u32, height: u32) -> Option<Self> {
        if width == 0 || height == 0 || left >= self.width || top >= self.height {
            return None;
        }
        if left.checked_add(width)? > self.width || top.checked_add(height)? > self.height {
            return None;
        }
        let mut result = Self::new(width, height)?;
        for y in 0..height {
            for x in 0..width {
                if let Some(pixel) = self.pixel(left + x, top + y) {
                    result.set_pixel(x, y, pixel);
                }
            }
        }
        Some(result)
    }

    /// Returns one pixel, or `None` outside the image.
    #[must_use]
    pub fn pixel(&self, x: u32, y: u32) -> Option<[u8; 4]> {
        if x >= self.width || y >= self.height {
            return None;
        }
        let offset = (usize::try_from(y).ok()? * usize::try_from(self.width).ok()?
            + usize::try_from(x).ok()?)
        .checked_mul(4)?;
        let pixel = self.pixels.get(offset..offset + 4)?;
        Some([pixel[0], pixel[1], pixel[2], pixel[3]])
    }
}
