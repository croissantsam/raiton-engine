//! The display list that connects painting to a renderer.
//!
//! `zip-paint` records a page into a [`DisplayList`]. A renderer executes the
//! list: the CPU executor in `zip-paint` is the reference, and the GPU executor
//! in this crate draws the same commands with `wgpu` later. The command types
//! are plain data so this crate has no platform type and no dependency on the
//! layout, the DOM or the shell.
//!
//! Coordinates are CSS pixels in the page viewport. The device scale is applied
//! when a renderer creates its target, not in the list. Paint commands apply in
//! list order, over what is already painted. A clip and a transform apply to the
//! commands between their push and their matching pop.

#![forbid(unsafe_code)]

/// Color as 8-bit sRGB with straight alpha.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Color {
    /// Red channel.
    pub r: u8,
    /// Green channel.
    pub g: u8,
    /// Blue channel.
    pub b: u8,
    /// Alpha channel, 0 transparent and 255 opaque.
    pub a: u8,
}

impl Color {
    /// Opaque white, the canvas color.
    pub const WHITE: Self = Self::rgba(255, 255, 255, 255);
    /// Transparent black.
    pub const TRANSPARENT: Self = Self::rgba(0, 0, 0, 0);

    /// Creates a color from four 8-bit channels.
    #[must_use]
    pub const fn rgba(r: u8, g: u8, b: u8, a: u8) -> Self {
        Self { r, g, b, a }
    }

    /// Converts a layout color to a display list color.
    #[must_use]
    pub const fn from_channels(channels: [u8; 4]) -> Self {
        Self::rgba(channels[0], channels[1], channels[2], channels[3])
    }

    /// Returns the color as four 8-bit channels.
    #[must_use]
    pub const fn channels(self) -> [u8; 4] {
        [self.r, self.g, self.b, self.a]
    }
}

/// An axis-aligned rectangle in viewport pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    /// Left edge.
    pub x: f32,
    /// Top edge.
    pub y: f32,
    /// Width.
    pub width: f32,
    /// Height.
    pub height: f32,
}

impl Rect {
    /// Creates a rectangle from its left, top, right and bottom edges.
    #[must_use]
    pub fn from_edges(left: f32, top: f32, right: f32, bottom: f32) -> Self {
        Self {
            x: left,
            y: top,
            width: (right - left).max(0.0),
            height: (bottom - top).max(0.0),
        }
    }

    /// Right edge.
    #[must_use]
    pub fn right(self) -> f32 {
        self.x + self.width
    }

    /// Bottom edge.
    #[must_use]
    pub fn bottom(self) -> f32 {
        self.y + self.height
    }
}

/// Corner radii of a box, in order top-left, top-right, bottom-right and
/// bottom-left. Each corner is `[horizontal, vertical]` radius in CSS pixels.
pub type CornerRadii = [[f32; 2]; 4];

/// Shape of the corners of a box, from `corner-shape`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CornerShape {
    /// A circular arc, the default.
    #[default]
    Round,
    /// The corner cut by one straight line.
    Bevel,
    /// One arc that bends the corner inward.
    Scoop,
    /// Two inward arcs that meet in a point.
    Notch,
    /// A square corner that ignores the radius.
    Square,
    /// A superellipse, approximated by the painter.
    Squircle,
}

/// Line style of one border side or an outline.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BorderStyle {
    /// No border.
    #[default]
    None,
    /// Continuous line.
    Solid,
    /// Dashes with gaps.
    Dashed,
    /// Small dots.
    Dotted,
    /// Two solid lines with a gap between them.
    Double,
    /// A carved frame.
    Groove,
    /// A raised frame.
    Ridge,
    /// A frame that looks pressed in.
    Inset,
    /// A frame that looks raised.
    Outset,
}

/// Border frame of a box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Border {
    /// Widths in order top, right, bottom, left, in CSS pixels.
    pub widths: [f32; 4],
    /// Styles in order top, right, bottom, left.
    pub styles: [BorderStyle; 4],
    /// Color of the four sides.
    pub color: Color,
}

/// Declared wide-gamut channels of one gradient stop.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WideStop {
    /// Gradient interpolation space code of the declared channels.
    pub space: u8,
    /// Three color channels in that space.
    pub channels: [f64; 3],
    /// Alpha from 0 to 1.
    pub alpha: f64,
}

/// One color stop of a gradient.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GradientStop {
    /// Position from 0 at the start to 1 at the end.
    pub offset: f32,
    /// Color at that position.
    pub color: Color,
    /// Declared wide-gamut channels kept before the sRGB mapping.
    pub wide: Option<WideStop>,
}

/// A linear, radial or conic gradient, as layout read it.
///
/// The geometry stays in the fractions that layout produces, so the executor
/// rebuilds the gradient with its interpolation space, hue method and
/// wide-gamut stops unchanged.
#[derive(Clone, Debug, PartialEq)]
pub struct Gradient {
    /// Direction of a linear gradient line, in degrees clockwise from `to top`.
    pub angle_deg: f32,
    /// Color stops in source order.
    pub stops: Vec<GradientStop>,
    /// Radial geometry as `[center_x, center_y, radius_x, radius_y]` in
    /// fractions of the box, or `None` for another gradient kind.
    pub radial: Option<[f32; 4]>,
    /// Centre of a conic gradient as fractions of the box; `None` means the
    /// centre of the box.
    pub conic_center: Option<[f32; 2]>,
    /// True when the gradient turns around its centre.
    pub conic: bool,
    /// True when the stops repeat past their ends.
    pub repeating: bool,
    /// Interpolation space code of the gradient.
    pub interpolation: u8,
    /// Hue method code of the gradient.
    pub hue_method: u8,
}

/// Filter used when an image is sampled at a size different from its source.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ImageSampling {
    /// Nearest pixel, for pixelated rendering.
    Nearest,
    /// Linear or tent filter with antialiasing.
    Linear,
}

/// One decoded image that the commands of a list refer to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImageResource {
    /// URL of the image, or a stable identifier for a synthetic image.
    pub url: String,
    /// Source width in pixels.
    pub width: u32,
    /// Source height in pixels.
    pub height: u32,
}

/// Placement of one image layer inside a box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ImageLayer {
    /// Index into [`DisplayList::images`].
    pub resource: u32,
    /// Left edge of the image destination, in viewport pixels.
    pub x: f32,
    /// Top edge of the image destination, in viewport pixels.
    pub y: f32,
    /// Width of the image destination, in CSS pixels.
    pub width: f32,
    /// Height of the image destination, in CSS pixels.
    pub height: f32,
    /// True when the layer repeats across.
    pub repeat_x: bool,
    /// True when the layer repeats down.
    pub repeat_y: bool,
    /// Area that clips the layer: `left`, `top`, `right`, `bottom`.
    pub clip: [f32; 4],
    /// Border box that carries the corner shape: `left`, `top`, `right`, `bottom`.
    pub frame: [f32; 4],
    /// Corner radius of `frame`, in CSS pixels.
    pub radius: f32,
    /// Shape of the corners of `frame`.
    pub corner_shape: CornerShape,
    /// Sampling filter.
    pub sampling: ImageSampling,
}

/// Placement of one image layer as a simple quad.
#[derive(Clone, Debug, PartialEq)]
pub struct ImageQuad {
    /// Index into [`DisplayList::images`].
    pub resource: u32,
    /// Destination rectangle in the viewport.
    pub rect: Rect,
    /// Area that clips the image.
    pub clip: Rect,
    /// Border box that carries the corner shape of the image.
    pub frame: Rect,
    /// Corner radii of the box that clips the image.
    pub radii: CornerRadii,
    /// Sampling filter.
    pub sampling: ImageSampling,
    /// True when the image repeats across or down.
    pub repeat: [bool; 2],
}

/// A repeated background layer of one box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Background {
    /// Left edge of the first tile, in viewport pixels.
    pub x: f32,
    /// Top edge of the first tile, in viewport pixels.
    pub y: f32,
    /// Width of one tile, in CSS pixels.
    pub width: f32,
    /// Height of one tile, in CSS pixels.
    pub height: f32,
    /// True when the tile repeats across.
    pub repeat_x: bool,
    /// True when the tile repeats down.
    pub repeat_y: bool,
    /// Area the tiles are clipped to: `left`, `top`, `right`, `bottom`.
    pub clip: [f32; 4],
}

/// A shadow of a box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BoxShadow {
    /// Offset of the shadow to the right, in CSS pixels.
    pub x: f32,
    /// Offset of the shadow down, in CSS pixels.
    pub y: f32,
    /// Blur radius, in CSS pixels.
    pub blur: f32,
    /// Spread radius, in CSS pixels.
    pub spread: f32,
    /// Shadow color.
    pub color: Color,
}

/// An outline drawn around a box, outside its border.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Outline {
    /// Width of the line, in CSS pixels.
    pub width: f32,
    /// Distance from the border box, in CSS pixels.
    pub offset: f32,
    /// Color of the line.
    pub color: Color,
    /// Style of the line.
    pub style: BorderStyle,
}

/// Every layer of one block box, ready for the painter.
///
/// The record carries the border-box rectangle, the colors, the border, the
/// corner shape, the gradients and their layers, the images, the shadow, the
/// outline, the clip rectangle and the four side borders of one box. The
/// executor paints the box in the order CSS asks for: shadow, background
/// layers, images, border, side borders and outline.
#[derive(Clone, Debug, PartialEq)]
pub struct BoxPaint {
    /// Border box of the box, in viewport pixels.
    pub rect: Rect,
    /// Background color, when the box declares one.
    pub background: Option<Color>,
    /// Border width on the four sides, in CSS pixels.
    pub border_width: f32,
    /// Border color, when the box declares one.
    pub border_color: Option<Color>,
    /// Border style.
    pub border_style: BorderStyle,
    /// Scalar corner radius of the border box.
    pub border_radius: f32,
    /// Per-corner radii of the border box.
    pub border_radii: CornerRadii,
    /// Shape of the corners.
    pub corner_shape: CornerShape,
    /// First background gradient.
    pub gradient: Option<Gradient>,
    /// Second background gradient.
    pub gradient2: Option<Gradient>,
    /// Repeated layer of the first gradient.
    pub layer: Option<Background>,
    /// Repeated layer of the second gradient.
    pub layer2: Option<Background>,
    /// True when the background is clipped to the text.
    pub background_clip_text: bool,
    /// Outer shadow of the box.
    pub shadow: Option<BoxShadow>,
    /// Outline of the box.
    pub outline: Option<Outline>,
    /// Clip rectangle of the box: `left`, `top`, `right`, `bottom`.
    pub clip: Option<[f32; 4]>,
    /// Painted left side border: width and color.
    pub border_left: Option<(f32, Color)>,
    /// Painted right side border: width and color.
    pub border_right: Option<(f32, Color)>,
    /// Painted top side border: width and color.
    pub border_top: Option<(f32, Color)>,
    /// Painted bottom side border: width and color.
    pub border_bottom: Option<(f32, Color)>,
    /// First background image layer.
    pub background_image: Option<ImageLayer>,
    /// Second background image layer.
    pub background_image2: Option<ImageLayer>,
    /// Replaced content image of the box.
    pub content_image: Option<ImageLayer>,
}

/// A box shadow around a rectangle.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shadow {
    /// Rectangle the shadow is cast from.
    pub rect: Rect,
    /// Corner radius of that rectangle, in CSS pixels.
    pub radius: f32,
    /// Shape of the corners.
    pub corner_shape: CornerShape,
    /// Offset of the shadow from the box.
    pub offset: [f32; 2],
    /// Blur radius.
    pub blur: f32,
    /// Spread distance around the box.
    pub spread: f32,
    /// Shadow color.
    pub color: Color,
}

/// Glyph reference of one text run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GlyphRef {
    /// Character the glyph draws.
    pub character: char,
    /// Index of the face in the page font set.
    pub font: u16,
}

/// The decoration lines of one text run.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Decoration {
    /// A line under the text.
    pub underline: bool,
    /// A line over the text.
    pub overline: bool,
    /// A line through the middle of the text.
    pub line_through: bool,
    /// Color of the lines.
    pub color: Color,
    /// Thickness of the lines, in CSS pixels.
    pub thickness: f32,
    /// Vertical shift of the underline and the overline, in CSS pixels.
    pub offset: f32,
    /// `[start, end]` shortening of the lines, in CSS pixels.
    pub inset: [f32; 2],
}

/// What an inline element paints behind its text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct InlinePaint {
    /// Background color, when it paints.
    pub background: Option<Color>,
    /// Width of the border on each side: top, right, bottom, left.
    pub border_widths: [f32; 4],
    /// Border color of each side: top, right, bottom, left.
    pub border_colors: [Option<Color>; 4],
    /// Style of the border on each side: top, right, bottom, left.
    pub border_styles: [BorderStyle; 4],
    /// Padding of the fragment: top, right, bottom, left, in CSS pixels.
    pub padding: [f32; 4],
    /// Owning element identifier, zero for ordinary text runs.
    pub owner: u32,
    /// Outline of the inline element.
    pub outline: Option<Outline>,
}

/// One stretch of text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TextRun {
    /// Box of the run: left and top edge, advance width and font size.
    pub rect: Rect,
    /// Glyph to draw with a real font, or `None` for a filled Ahem square.
    pub glyph: Option<GlyphRef>,
    /// Text color.
    pub color: Color,
    /// Decoration lines of the run, when it declares one.
    pub decoration: Option<Decoration>,
    /// Clip rectangle, `left, top, right, bottom`; absent when nothing clips it.
    pub clip: Option<[f32; 4]>,
    /// Inline background and border painted behind the run.
    pub paint: Option<InlinePaint>,
    /// `z-index` of the block that holds the run.
    pub z_index: i32,
    /// Index in the box list of the block that owns the run.
    pub owner: Option<u32>,
}

/// One gap rule of a flex container.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rule {
    /// Distance from the left edge of the viewport, in CSS pixels.
    pub x: f32,
    /// Distance from the top edge of the viewport, in CSS pixels.
    pub y: f32,
    /// Width of the gap rectangle, in CSS pixels.
    pub width: f32,
    /// Height of the gap rectangle, in CSS pixels.
    pub height: f32,
    /// True for a rule between rows, false for a rule between columns.
    pub horizontal: bool,
    /// Thickness of the rule line, in CSS pixels.
    pub line_width: f32,
    /// Color of the rule line.
    pub color: Color,
    /// Style of the rule line.
    pub style: BorderStyle,
}

/// One filled or stroked outline, such as an SVG shape.
#[derive(Clone, Debug, PartialEq)]
pub struct Path {
    /// Polylines of the shape, in viewport pixels.
    pub subpaths: Vec<Vec<[f32; 2]>>,
    /// One flag per subpath: true when the subpath closes.
    pub closed: Vec<bool>,
    /// Fill color; `None` paints no fill.
    pub fill: Option<Color>,
    /// Gradient fill; `None` when the fill is a plain color or absent.
    pub gradient: Option<Gradient>,
    /// Stroke color; `None` paints no stroke.
    pub stroke: Option<Color>,
    /// Stroke width in CSS pixels.
    pub stroke_width: f32,
}

/// Shape of a clip region.
#[derive(Clone, Debug, PartialEq)]
pub enum Clip {
    /// Axis-aligned rectangle.
    Rect(Rect),
    /// Convex or concave polygon outline.
    Polygon(Vec<[f32; 2]>),
}

/// A 2D affine transform: `x' = a*x + c*y + e`, `y' = b*x + d*y + f`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Affine {
    /// Horizontal scale.
    pub a: f32,
    /// Vertical shear.
    pub b: f32,
    /// Horizontal shear.
    pub c: f32,
    /// Vertical scale.
    pub d: f32,
    /// Horizontal translation.
    pub e: f32,
    /// Vertical translation.
    pub f: f32,
}

impl Affine {
    /// The identity transform.
    pub const IDENTITY: Self = Self {
        a: 1.0,
        b: 0.0,
        c: 0.0,
        d: 1.0,
        e: 0.0,
        f: 0.0,
    };
}

/// One painting command.
#[derive(Clone, Debug, PartialEq)]
pub enum Command {
    /// Fills a rectangle, with optional rounded corners.
    FillRect {
        /// Rectangle to fill.
        rect: Rect,
        /// Corner radii of the rectangle.
        radii: CornerRadii,
        /// Fill color.
        color: Color,
    },
    /// Draws the four border bands of a box.
    Border {
        /// Outer border box.
        frame: Rect,
        /// Side widths, styles and color.
        border: Border,
        /// Corner radii of the frame.
        radii: CornerRadii,
    },
    /// Fills a rectangle with a gradient.
    Gradient {
        /// Area to fill.
        rect: Rect,
        /// Box that gives the gradient line or ray its geometry.
        line: Rect,
        /// Corner radii of that area.
        radii: CornerRadii,
        /// Shape of those corners.
        corner_shape: CornerShape,
        /// Gradient to paint.
        gradient: Gradient,
    },
    /// Draws a decoded image in a clipped, rounded destination.
    Image {
        /// Placement and source index.
        image: ImageQuad,
    },
    /// Draws a blurred shadow behind a box.
    Shadow {
        /// Shadow geometry and color.
        shadow: Shadow,
    },
    /// Draws one layer stack of a block box.
    Box {
        /// Every layer of the box.
        paint: BoxPaint,
    },
    /// Draws the background of boxes clipped to the glyphs of text runs.
    ClipText {
        /// Root box of the page, when it clips its background to text.
        root: Option<BoxPaint>,
        /// Box list of the page: the body and its block descendants.
        boxes: Vec<BoxPaint>,
        /// Text runs of the page.
        runs: Vec<TextRun>,
    },
    /// Draws one stretch of text, inline fragments and decorations.
    Text {
        /// Runs to draw in order.
        runs: Vec<TextRun>,
    },
    /// Draws the gap rules of the page.
    Rules {
        /// Rules in paint order.
        rules: Vec<Rule>,
    },
    /// Draws a filled or stroked outline.
    Path {
        /// Outline to draw.
        path: Path,
    },
    /// Pushes a clip region for the commands that follow.
    PushClip {
        /// Region to clip to.
        clip: Clip,
    },
    /// Pops the most recent clip region.
    PopClip,
    /// Pushes a transform for the commands that follow.
    PushTransform {
        /// Transform to apply.
        transform: Affine,
    },
    /// Pops the most recent transform.
    PopTransform,
}

/// A recorded page, ready for a renderer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct DisplayList {
    commands: Vec<Command>,
    images: Vec<ImageResource>,
}

impl DisplayList {
    /// Creates an empty list.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns the commands in paint order.
    #[must_use]
    pub fn commands(&self) -> &[Command] {
        &self.commands
    }

    /// Returns the image resources the commands refer to.
    #[must_use]
    pub fn images(&self) -> &[ImageResource] {
        &self.images
    }

    /// Appends one command.
    pub fn push(&mut self, command: Command) {
        self.commands.push(command);
    }

    /// Registers an image resource and returns its index.
    pub fn add_image(&mut self, image: ImageResource) -> u32 {
        let index = self.images.len();
        self.images.push(image);
        index as u32
    }

    /// True when the list has no command.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.commands.is_empty()
    }
}
