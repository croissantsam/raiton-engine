//! The page layout record and the SVG shape types.

use super::box_model::{BlendMode, BlockBox, Rule};
use super::text::TextRun;
use zip_dom::NodeId;

/// The boxes of one page.
///
/// The boxes are painted in order: the body first, then its block descendants
/// in document order, each parent before its children. They may overlap, since
/// a child sits inside the box of its parent and paints over it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layout {
    pub(crate) root: Option<BlockBox>,
    pub(crate) body: Option<BlockBox>,
    pub(crate) children: Vec<BlockBox>,
    pub(crate) text: Vec<TextRun>,
    pub(crate) rules: Vec<Rule>,
    pub(crate) svg: Vec<SvgShape>,
    pub(crate) image_urls: Vec<String>,
}

/// The end shape of an SVG stroke.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum LineCap {
    /// A flat end at the endpoint.
    #[default]
    Butt,
    /// A half circle beyond the endpoint.
    Round,
    /// A square half stroke width beyond the endpoint.
    Square,
}

/// The corner shape of an SVG stroke.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum LineJoin {
    /// A pointed corner bounded by `stroke-miterlimit`.
    #[default]
    Miter,
    /// A round corner.
    Round,
    /// A flat corner joining the outer corners of the two segments.
    Bevel,
}

/// One color stop of an SVG linear gradient.
#[derive(Clone, Debug, PartialEq)]
pub struct SvgStop {
    /// Position along the gradient line, from 0 to 1.
    pub offset: f32,
    /// Stop color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
}

/// One linear gradient fill of an SVG shape, in viewport pixels.
///
/// The gradient parameter at a viewport point `(x, y)` is `a * x + b * y + c`,
/// because every affine transform of a linear gradient stays affine.
#[derive(Clone, Debug, PartialEq)]
pub struct SvgGradient {
    /// Coefficient of the viewport x coordinate in the gradient parameter.
    pub a: f32,
    /// Coefficient of the viewport y coordinate in the gradient parameter.
    pub b: f32,
    /// Constant term of the gradient parameter.
    pub c: f32,
    /// Color stops in ascending offset order.
    pub stops: Vec<SvgStop>,
}

/// One colored tile rectangle of an SVG pattern.
#[derive(Clone, Debug, PartialEq)]
pub struct SvgPatternRect {
    /// Left edge in pattern user space.
    pub x: f32,
    /// Top edge in pattern user space.
    pub y: f32,
    /// Width in pattern user space.
    pub width: f32,
    /// Height in pattern user space.
    pub height: f32,
    /// Fill color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
}

/// One rectangular SVG pattern fill.
///
/// The pattern maps a viewport point to pattern user space with the affine
/// `[x, y] = [a * vx + c * vy + e, b * vx + d * vy + f]`, then tiles the
/// pattern box of size `tile_width` by `tile_height` at `origin`.
#[derive(Clone, Debug, PartialEq)]
pub struct SvgPattern {
    /// Horizontal scale of the viewport to pattern space map.
    pub a: f32,
    /// Vertical shear of the viewport to pattern space map.
    pub b: f32,
    /// Horizontal shear of the viewport to pattern space map.
    pub c: f32,
    /// Vertical scale of the viewport to pattern space map.
    pub d: f32,
    /// Horizontal translation of the viewport to pattern space map.
    pub e: f32,
    /// Vertical translation of the viewport to pattern space map.
    pub f: f32,
    /// Tile origin x in pattern space.
    pub origin_x: f32,
    /// Tile origin y in pattern space.
    pub origin_y: f32,
    /// Tile width in pattern space.
    pub tile_width: f32,
    /// Tile height in pattern space.
    pub tile_height: f32,
    /// Tile rectangles in paint order.
    pub rects: Vec<SvgPatternRect>,
}

/// One embedded image of an SVG `<image>` element, in viewport pixels.
#[derive(Clone, Debug, PartialEq)]
pub struct SvgImage {
    /// URL of the image, as written in the `href` attribute.
    pub url: String,
    /// Corners of the image rectangle in viewport pixels, clockwise from top left.
    pub corners: [[f32; 2]; 4],
    /// Effective `preserveAspectRatio` of the `<image>` element.
    pub preserve: String,
}

/// The laid-out HTML subtree of one SVG `<foreignObject>`.
///
/// The layout lives in its own pixels, with the origin at the top left of the
/// foreignObject content box. `matrix` maps those pixels to viewport pixels
/// with the affine `[a, b, c, d, e, f]`:
/// `x' = a * x + c * y + e`, `y' = b * x + d * y + f`.
#[derive(Clone, Debug, PartialEq)]
pub struct SvgForeign {
    /// Boxes, text runs and gap rules of the HTML content.
    pub layout: Box<Layout>,
    /// Affine map from local pixels to viewport pixels.
    pub matrix: [f32; 6],
    /// Clip rectangle in viewport pixels: `left`, `top`, `right`, `bottom`.
    pub clip: Option<[f32; 4]>,
    /// Group opacity of the foreignObject element.
    pub opacity: f32,
    /// `mix-blend-mode` of the foreignObject group.
    pub blend_mode: BlendMode,
}

impl Default for SvgForeign {
    fn default() -> Self {
        Self {
            layout: Box::new(Layout::default()),
            matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            clip: None,
            opacity: 1.0,
            blend_mode: BlendMode::Normal,
        }
    }
}

/// One resolved SVG `<mask>` in viewport pixels.
///
/// The shapes paint into a transparent mask canvas; their luminance (or their
/// alpha when `luminance` is false) multiplies the alpha of the masked layer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SvgMask {
    /// Shapes of the mask content, already clipped to the mask region.
    pub shapes: Vec<SvgShape>,
    /// True for a luminance mask, false for an alpha mask.
    pub luminance: bool,
}

/// The group role of one SVG shape entry.
///
/// An isolated group starts at a `Begin` entry and ends at its matching `End`
/// entry. The shapes between them paint into a transparent layer, which then
/// composites over the parent target with the blend mode and opacity of the
/// `End` entry.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum SvgGroup {
    /// The entry paints as a normal shape.
    #[default]
    Shape,
    /// Opens a transparent group layer.
    Begin,
    /// Composites the group layer over its parent target.
    End {
        /// Blend mode of the group against its parent backdrop.
        blend: BlendMode,
        /// Opacity of the whole group.
        opacity: f32,
    },
}

/// One painted SVG shape, in viewport pixels.
///
/// A shape carries one or more subpaths of straight segments, in paint order,
/// with the fill and the stroke the SVG element declares. A subpath whose last
/// point repeats the first is closed, so the stroke has a closing segment.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SvgShape {
    /// Closed or open outlines of the shape, in viewport pixels.
    pub subpaths: Vec<Vec<[f32; 2]>>,
    /// One flag per subpath: true when the subpath closed with a close command.
    pub closed: Vec<bool>,
    /// Fill color as 8-bit sRGB with straight alpha; `None` paints no fill.
    pub fill: Option<[u8; 4]>,
    /// Linear gradient fill; `None` when the fill is a plain color or absent.
    pub fill_gradient: Option<SvgGradient>,
    /// Rectangular pattern fill; `None` when the fill is not a pattern.
    pub fill_pattern: Option<SvgPattern>,
    /// Embedded image of an `<image>` element; `None` for shapes.
    pub image: Option<SvgImage>,
    /// HTML content of a `<foreignObject>` element; `None` for other shapes.
    pub foreign: Option<SvgForeign>,
    /// Stroke color as 8-bit sRGB with straight alpha; `None` paints no stroke.
    pub stroke: Option<[u8; 4]>,
    /// Stroke width in viewport pixels. Zero when the stroke paints nothing.
    pub stroke_width: f32,
    /// Shape of the open ends of the stroke.
    pub linecap: LineCap,
    /// Shape of the corners of the stroke.
    pub linejoin: LineJoin,
    /// Maximum ratio of the miter length to half the stroke width.
    pub miter_limit: f32,
    /// Dash lengths in viewport pixels, alternating a dash and a gap.
    /// Empty for a solid stroke.
    pub dashes: Vec<f32>,
    /// Distance into the dash pattern at the start of the path.
    pub dash_offset: f32,
    /// Clip rectangle in viewport pixels: `left`, `top`, `right`, `bottom`.
    /// Absent when no viewport clips the shape.
    pub clip: Option<[f32; 4]>,
    /// SVG filter primitives in order; empty when the shape has no filter.
    pub filter_ops: Vec<crate::types::FilterOp>,
    /// Filter region in viewport pixels: `left`, `top`, `right`, `bottom`.
    pub filter_region: [f32; 4],
    /// Subregion of each primitive, matching `filter_ops`.
    pub filter_subregions: Vec<[f32; 4]>,
    /// 4x5 color matrices indexed by `FilterOp::ColorMatrix`.
    pub filter_matrices: Vec<[f32; 20]>,
    /// True when color primitives work in linearRGB.
    pub filter_linear: bool,
    /// `mix-blend-mode` of the shape against its backdrop.
    pub blend_mode: BlendMode,
    /// Mask applied to this shape or to the group that ends at this entry.
    pub mask: Option<Box<SvgMask>>,
    /// Group boundary role of this entry.
    pub group: SvgGroup,
}

impl Layout {
    /// Returns the innermost element under a viewport point, in CSS pixels.
    ///
    /// Text runs and inline fragments are tested before block boxes, from
    /// the last painted to the first, so a link or a form control wins over
    /// the block that contains it. Clipping rectangles of boxes and runs are
    /// honoured; transforms are not inverted yet.
    pub fn hit_test(&self, x: f32, y: f32) -> Option<NodeId> {
        for run in self.text.iter().rev() {
            if !run.glyph.is_none() && !run.width.is_finite() {
                continue;
            }
            if x >= run.x
                && x < run.x + run.width
                && y >= run.y
                && y < run.y + run.height
                && run
                    .clip
                    .is_none_or(|clip| x >= clip[0] && x < clip[2] && y >= clip[1] && y < clip[3])
                && let Some(node) = run.node
            {
                return Some(node);
            }
        }
        for block in self
            .children
            .iter()
            .rev()
            .chain(self.body.iter().rev())
            .chain(self.root.iter().rev())
        {
            if block.width <= 0.0 || block.height <= 0.0 {
                continue;
            }
            if x >= block.x
                && x < block.x + block.width
                && y >= block.y
                && y < block.y + block.height
                && block
                    .clip
                    .is_none_or(|clip| x >= clip[0] && x < clip[2] && y >= clip[1] && y < clip[3])
                && let Some(node) = block.node
            {
                return Some(node);
            }
        }
        None
    }

    /// Returns the box of the root `html` element, if the document has one.
    ///
    /// CSS paints the background of this box over the whole canvas, and lets
    /// the body background reach the canvas only when this box has none.
    #[must_use]
    pub fn root(&self) -> Option<BlockBox> {
        self.root
    }

    /// Returns the body box, if the document has a body element.
    #[must_use]
    pub fn body(&self) -> Option<BlockBox> {
        self.body
    }

    /// Returns the block descendants of the body, in paint order.
    ///
    /// A parent comes before its children, and siblings keep document order.
    #[must_use]
    pub fn children(&self) -> &[BlockBox] {
        &self.children
    }

    /// Returns the text runs of the page, in document order.
    ///
    /// A run holds the box of a stretch of Ahem glyphs and its color, because a
    /// glyph of Ahem is a filled square. The painter draws the runs after every
    /// block box, which is exact while no later box covers an earlier line of
    /// text.
    #[must_use]
    pub fn text(&self) -> &[TextRun] {
        &self.text
    }

    /// Returns the gap rules of the page, in paint order.
    ///
    /// The flex pass fills one entry per gap that carries a rule, with the
    /// rectangle of the gap and its axis. The painter draws the line of the
    /// rule inside that rectangle.
    #[must_use]
    pub fn rules(&self) -> &[Rule] {
        &self.rules
    }

    /// Returns the SVG shapes of a root SVG document, in paint order.
    #[must_use]
    pub fn svg_shapes(&self) -> &[SvgShape] {
        &self.svg
    }

    /// Returns the SVG shapes of the layout so the caller can rewrite the
    /// image URL of a shape to the key of its decoded variant.
    pub fn svg_shapes_mut(&mut self) -> &mut [SvgShape] {
        &mut self.svg
    }

    /// Returns the URLs of the images the layout reserved indices for.
    #[must_use]
    pub fn image_urls(&self) -> &[String] {
        &self.image_urls
    }

    /// Registers one image URL for painters that look up an image by name.
    ///
    /// A variant key such as an SVG image size and fit setting is not in the
    /// document, so a host adds it before it paints the shapes that use it.
    pub fn register_image_url(&mut self, url: &str) {
        if !self.image_urls.iter().any(|existing| existing == url) {
            self.image_urls.push(url.to_owned());
        }
    }

    /// Returns the height of the page content in CSS pixels, at least the
    /// viewport height and rounded up to a whole pixel.
    ///
    /// A host uses this height to paint the whole document beyond the
    /// viewport. The value is not capped here; a host that allocates a canvas
    /// must cap it to its own memory limit.
    #[must_use]
    pub fn content_height(&self, viewport_height: u32) -> u32 {
        let mut bottom = viewport_height as f32;
        let boxes = self
            .root
            .iter()
            .chain(self.body.iter())
            .chain(self.children.iter());
        for block in boxes {
            bottom = bottom.max(block.y + block.height);
        }
        for run in &self.text {
            bottom = bottom.max(run.y + run.height);
        }
        for rule in &self.rules {
            bottom = bottom.max(rule.y + rule.height);
        }
        for shape in &self.svg {
            let half = shape.stroke_width / 2.0;
            for subpath in &shape.subpaths {
                for point in subpath {
                    bottom = bottom.max(point[1] + half);
                }
            }
        }
        bottom.ceil().clamp(1.0, f32::from(u16::MAX)) as u32
    }
}
