//! Box geometry and paint structures of a page.

use super::text::BorderStyle;
use crate::Gradient;
use zip_dom::NodeId;

/// The default margin of the `body` element, in CSS pixels.
pub const BODY_MARGIN: f32 = 8.0;

/// The shape of a corner of a border box, from `corner-shape`.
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

/// The containing block of an absolutely positioned box.
///
/// A box in normal flow has no entry here. An absolutely positioned box names
/// the box whose padding box places it, or the viewport when no positioned
/// ancestor exists.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ContainingBlock {
    /// A box in normal flow, which no overflow clip can be escaped by.
    #[default]
    Flow,
    /// The viewport, which lies outside every box of the page.
    Viewport,
    /// A positioned box, named by its index in the paint-order box list.
    Box(usize),
}

/// Which box `transform` and `transform-origin` use as their reference.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum TransformBox {
    /// The nearest SVG viewport, or the border box for HTML boxes.
    #[default]
    ViewBox,
    /// The border box.
    BorderBox,
    /// The content box.
    ContentBox,
    /// The fill box of an SVG shape.
    FillBox,
    /// The stroke box of an SVG shape.
    StrokeBox,
}

/// How a box blends with the pixels below it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BlendMode {
    /// Normal source-over painting.
    #[default]
    Normal,
    /// Multiply the colors.
    Multiply,
    /// Screen the colors.
    Screen,
    /// Overlay the colors.
    Overlay,
    /// Keep the darker color.
    Darken,
    /// Keep the lighter color.
    Lighten,
    /// Color dodge.
    ColorDodge,
    /// Color burn.
    ColorBurn,
    /// Hard light.
    HardLight,
    /// Soft light.
    SoftLight,
    /// Absolute difference.
    Difference,
    /// Exclusion.
    Exclusion,
    /// Hue of the source with the backdrop saturation and luminosity.
    Hue,
    /// Saturation of the source with the backdrop hue and luminosity.
    Saturation,
    /// Color of the source with the backdrop luminosity.
    Color,
    /// Luminosity of the source with the backdrop color.
    Luminosity,
}

/// One function of a `filter` or `backdrop-filter` list.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum FilterOp {
    /// No function.
    #[default]
    None,
    /// Gaussian blur with a radius in CSS pixels.
    Blur(f32),
    /// Brightness factor, 1.0 is unchanged.
    Brightness(f32),
    /// Contrast factor, 1.0 is unchanged.
    Contrast(f32),
    /// Grayscale amount, 0.0 to 1.0.
    Grayscale(f32),
    /// Invert amount, 0.0 to 1.0.
    Invert(f32),
    /// Opacity factor, 1.0 is unchanged.
    Opacity(f32),
    /// Saturate factor, 1.0 is unchanged.
    Saturate(f32),
    /// Sepia amount, 0.0 to 1.0.
    Sepia(f32),
    /// Hue rotation in degrees.
    HueRotate(f32),
    /// Drop shadow with offsets, blur and color.
    DropShadow {
        /// Horizontal offset in CSS pixels.
        x: f32,
        /// Vertical offset in CSS pixels.
        y: f32,
        /// Blur radius in CSS pixels.
        blur: f32,
        /// Shadow color as 8-bit sRGB with straight alpha.
        color: [u8; 4],
    },
    /// SVG `feFlood`: fills the primitive subregion with one color.
    Flood {
        /// Flood color as 8-bit sRGB with straight alpha.
        color: [u8; 4],
    },
    /// SVG `feOffset`: moves its input by an offset in CSS pixels.
    Offset {
        /// Input buffer index.
        input: u8,
        /// Horizontal offset in CSS pixels.
        dx: f32,
        /// Vertical offset in CSS pixels.
        dy: f32,
    },
    /// SVG `feGaussianBlur`: blurs its input on both axes.
    SvgBlur {
        /// Input buffer index.
        input: u8,
        /// Horizontal standard deviation in CSS pixels.
        sx: f32,
        /// Vertical standard deviation in CSS pixels.
        sy: f32,
    },
    /// SVG `feColorMatrix`: applies a 4x5 matrix from the filter table.
    ColorMatrix {
        /// Input buffer index.
        input: u8,
        /// Index of the 20-value matrix in the filter matrix table.
        index: u16,
    },
    /// SVG `feComposite`: combines two inputs with one operator.
    Composite {
        /// First input buffer index.
        in1: u8,
        /// Second input buffer index.
        in2: u8,
        /// Operator code: over, in, out, atop, xor or arithmetic.
        operator: u8,
        /// Coefficients of the arithmetic operator.
        k: [f32; 4],
    },
    /// SVG `feMerge`: stacks up to eight inputs in order.
    Merge {
        /// Input buffer indices in paint order.
        inputs: [u8; 8],
        /// Number of used entries of `inputs`.
        count: u8,
    },
    /// SVG `feBlend`: blends two inputs with one mode.
    Blend {
        /// First input buffer index.
        in1: u8,
        /// Second input buffer index.
        in2: u8,
        /// Blend mode code.
        mode: u8,
    },
    /// SVG `feMorphology`: dilates or erodes its input by a rectangle.
    Morphology {
        /// Input buffer index.
        input: u8,
        /// True for dilate, false for erode.
        dilate: bool,
        /// Horizontal radius in CSS pixels.
        rx: f32,
        /// Vertical radius in CSS pixels.
        ry: f32,
    },
    /// SVG `feTile`: tiles the input region across the subregion.
    Tile {
        /// Input buffer index.
        input: u8,
    },
    /// SVG `feDropShadow`: draws a shadow behind its input.
    SvgDropShadow {
        /// Input buffer index.
        input: u8,
        /// Horizontal offset in CSS pixels.
        dx: f32,
        /// Vertical offset in CSS pixels.
        dy: f32,
        /// Horizontal blur deviation in CSS pixels.
        sx: f32,
        /// Vertical blur deviation in CSS pixels.
        sy: f32,
        /// Shadow color as 8-bit sRGB with straight alpha.
        color: [u8; 4],
    },
    /// SVG `feDisplacementMap`: displaces pixels by a map image.
    DisplacementMap {
        /// Source pixels buffer index.
        in1: u8,
        /// Displacement map buffer index.
        in2: u8,
        /// Channel selector of the horizontal displacement, 0 to 3 for RGBA.
        x_channel: u8,
        /// Channel selector of the vertical displacement, 0 to 3 for RGBA.
        y_channel: u8,
        /// Scale factor in CSS pixels.
        scale: f32,
    },
}

/// A block box in viewport coordinates, in CSS pixels.
///
/// The box is the border box: content plus padding plus border. The border is
/// uniform, so one width describes all four sides.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BlockBox {
    /// The element node this box was laid out from, when known.
    pub node: Option<NodeId>,
    /// Distance from the left edge of the viewport to the border box.
    pub x: f32,
    /// Distance from the top edge of the viewport to the border box.
    pub y: f32,
    /// Width of the border box.
    pub width: f32,
    /// Height of the border box.
    pub height: f32,
    /// True for a box that floats beside the normal flow.
    pub floating: bool,
    /// Background color as 8-bit sRGB with straight alpha, when the cascade
    /// declares a form the slice reads.
    pub background: Option<[u8; 4]>,
    /// Width of the border on each side, in CSS pixels. Zero when the box has
    /// no border, and the border box is then the padding box.
    pub border_width: f32,
    /// Border color as 8-bit sRGB with straight alpha, when the slice reads it.
    pub border_color: Option<[u8; 4]>,
    /// Style of the border, from `border-style`.
    pub border_style: BorderStyle,
    /// Corner radius of the border box, in CSS pixels. The slice reads one
    /// uniform radius; zero gives square corners.
    pub border_radius: f32,
    /// Shape of the corners, from `corner-shape`; one shape for all four.
    pub corner_shape: CornerShape,
    /// Horizontal and vertical radius of each corner, in order top-left,
    /// top-right, bottom-right and bottom-left, in CSS pixels.
    pub border_radii: [[f32; 2]; 4],
    /// `filter` functions, in order, with `None` for unused slots.
    pub filter: [FilterOp; 4],
    /// `backdrop-filter` functions, in order.
    pub backdrop_filter: [FilterOp; 4],
    /// `mix-blend-mode` of the box.
    pub blend_mode: BlendMode,
    /// `opacity` of the box, from 0.0 to 1.0.
    pub opacity: f32,
    /// `transform-box` of the box.
    pub transform_box: TransformBox,
    /// `mask-image` gradient, when the mask names a gradient the reader reads.
    pub mask_gradient: Option<Gradient>,
    /// `mask-image` image layer, when the mask names an image the reader reads.
    pub mask_layer: Option<ImageLayer>,
    /// True when the image mask uses luminance instead of alpha.
    pub mask_luminance: bool,
    /// Area that clips the box, when `clip-path` names a polygon the reader
    /// understands. Points are in CSS pixels from the top left of the border
    /// box, in path order.
    pub clip_path: Option<Clip>,
    /// Background gradient of the box, when the cascade declares a
    /// `linear-gradient` the reader understands.
    pub gradient: Option<Gradient>,
    /// The second background gradient of the box, when the shorthand lists
    /// two layers.
    pub gradient2: Option<Gradient>,
    /// The repeated background layer of the box, when its repeat, position,
    /// size or clip area is not the initial one. Absent means one tile that
    /// covers the border box, which is what the painter did before.
    pub layer: Option<Background>,
    /// The repeated layer of the second gradient.
    pub layer2: Option<Background>,
    /// True when `background-clip: text` clips the background to the text.
    pub background_clip_text: bool,
    /// Outer shadow of the box, when `box-shadow` declares one the reader
    /// understands.
    pub shadow: Option<BoxShadow>,
    /// Outline of the box, when `outline-style` is not `none`.
    pub outline: Option<Outline>,
    /// Clip rectangle of the box, in viewport pixels: `left`, `top`, `right`,
    /// `bottom`. Absent when nothing clips this box.
    pub clip: Option<[f32; 4]>,
    /// True when the content of the box is clipped horizontally to its padding
    /// box, which `overflow-x` other than `visible` means here: there is no
    /// scroll.
    pub clips: bool,
    /// True when the content of the box is clipped vertically to its padding
    /// box, from `overflow-y`.
    pub clips_y: bool,
    /// The 2D transform of the box, when `transform` names one the reader
    /// understands. Absent means the box paints where layout put it.
    pub transform: Option<Transform>,
    /// `z-index` of the box. A negative value paints before the boxes and the
    /// text of the normal flow.
    pub z_index: i32,
    /// True when an ancestor element creates a stacking context that keeps a
    /// positive `z-index` box inside it.
    pub transformed_ancestor: bool,
    /// True when the box is positioned (`relative`, `absolute`, `fixed` or
    /// `sticky`) and paints in the positioned layer of its stacking context.
    pub positioned: bool,
    /// True when the box establishes a stacking context.
    pub stacking_context: bool,
    /// Range of the layout SVG shapes this box paints: start and count.
    pub svg_range: (u32, u32),
    /// The containing block of an absolutely positioned box; `Flow` otherwise.
    pub containing_block: ContainingBlock,
    /// The clip rectangle of an overflow clip, after `overflow-clip-margin`;
    /// absent means the padding box.
    pub overflow_clip: Option<[f32; 4]>,
    /// A painted left side border of a positioned box: width and color.
    pub border_left: Option<(f32, [u8; 4])>,
    /// A painted right side border of a positioned box: width and color.
    pub border_right: Option<(f32, [u8; 4])>,
    /// A painted top side border of a positioned box: width and color.
    pub border_top: Option<(f32, [u8; 4])>,
    /// A painted bottom side border of a positioned box: width and color.
    pub border_bottom: Option<(f32, [u8; 4])>,
    /// First background image layer, when the box names a local raster image.
    pub background_image: Option<ImageLayer>,
    /// Second background image layer of a two-layer background.
    pub background_image2: Option<ImageLayer>,
    /// Replaced content image of an `img` element, already fitted inside its
    /// content box.
    pub content_image: Option<ImageLayer>,
}

/// How an image fits inside the content box of its box.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ObjectFit {
    /// Fill the content box, ignoring the aspect ratio.
    #[default]
    Fill,
    /// Keep the aspect ratio and fit the whole image inside the box.
    Contain,
    /// Keep the aspect ratio and cover the whole box.
    Cover,
    /// Keep the natural size.
    None,
    /// Like `contain`, but never enlarge the image.
    ScaleDown,
}

/// How an image is sampled when it is drawn at a size different from its
/// source pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ImageRendering {
    /// Smooth sampling chosen by the engine.
    #[default]
    Auto,
    /// Nearest-neighbor sampling, for `pixelated` and `crisp-edges`.
    Pixelated,
}

/// One decoded image layer, in viewport pixels.
///
/// A background image layer repeats inside `clip`; a content image layer
/// paints once inside its content box. `frame` is the border box whose rounded
/// corners clip the image, and `resource` indexes the URL list of the layout.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ImageLayer {
    /// Index of the image URL in the layout URL list.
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
    /// How the image is sampled when scaled.
    pub image_rendering: ImageRendering,
}

/// The most corners a `clip-path` polygon can carry here.
///
/// The points live inside the block box, which is copied, so the count is
/// fixed. A polygon with more corners gives no clip.
pub const MAX_CLIP_POINTS: usize = 16;

/// The shape of a `clip-path`, resolved to the border box of its box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Clip {
    /// A `polygon()`: the corners in CSS pixels from the top left of the
    /// border box, in path order. Only the first `count` entries are used.
    Polygon {
        /// The corners, at most [`MAX_CLIP_POINTS`].
        points: [[f32; 2]; MAX_CLIP_POINTS],
        /// How many corners the polygon has.
        count: usize,
    },
    /// A `circle(radius at center)`, in CSS pixels from the top left.
    Circle {
        /// Centre of the circle, in CSS pixels from the top left.
        center: [f32; 2],
        /// Radius of the circle, in CSS pixels.
        radius: f32,
    },
    /// An `ellipse(rx ry at center)`, in CSS pixels from the top left.
    Ellipse {
        /// Centre of the ellipse, in CSS pixels from the top left.
        center: [f32; 2],
        /// Horizontal and vertical radii, in CSS pixels.
        radii: [f32; 2],
    },
    /// An `inset(top right bottom left)`, in CSS pixels from the border edges.
    Inset {
        /// Distance from the left border edge to the inner box.
        left: f32,
        /// Distance from the top border edge to the inner box.
        top: f32,
        /// Distance from the right border edge to the inner box.
        right: f32,
        /// Distance from the bottom border edge to the inner box.
        bottom: f32,
        /// Corner radius of the inner box, in CSS pixels; zero for a square.
        radius: f32,
    },
}

/// One gap rule to paint: the rectangle of a gap and its axis.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rule {
    /// Distance from the left edge of the viewport to the rectangle.
    pub x: f32,
    /// Distance from the top edge of the viewport to the rectangle.
    pub y: f32,
    /// Width of the rectangle, in CSS pixels.
    pub width: f32,
    /// Height of the rectangle, in CSS pixels.
    pub height: f32,
    /// True for a rule between rows, which is a horizontal line; false for a
    /// rule between columns.
    pub horizontal: bool,
    /// Thickness of the rule line, from `rule-width`, in CSS pixels.
    pub line_width: f32,
    /// Color of the rule line, from `rule-color`, as 8-bit sRGB with straight
    /// alpha.
    pub color: [u8; 4],
    /// Style of the rule line, from `rule-style`.
    pub style: BorderStyle,
}

/// A 2D transform of a box, with `transform-origin` already applied.
///
/// A point `p` of the box paints at `A*p + t`, where `A` is the two by two
/// part and `t` the translation. `origin` is the pivot in CSS pixels from the
/// top left of the border box, and it is kept for the painter that maps a text
/// run back to its box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Transform {
    /// First column of the matrix, the factor of `x` in `x'`.
    pub a: f32,
    /// Second row of the first column, the factor of `x` in `y'`.
    pub b: f32,
    /// First row of the second column, the factor of `y` in `x'`.
    pub c: f32,
    /// Second column of the matrix, the factor of `y` in `y'`.
    pub d: f32,
    /// Translation across, in CSS pixels, origin included.
    pub e: f32,
    /// Translation down, in CSS pixels, origin included.
    pub f: f32,
    /// Pivot of the transform from the top left of the border box.
    pub origin: [f32; 2],
}

/// A repeated background layer, in viewport pixels.
///
/// One tile is the unit the painter draws: its size comes from
/// `background-size`, its place from `background-position`, and it repeats from
/// its origin over the area of `background-clip`. A gradient has no intrinsic
/// size, so `auto` is the area itself and `cover` and `contain` both fill it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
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

/// A shadow of a box, in viewport pixels from the box.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BoxShadow {
    /// Offset of the shadow to the right, in CSS pixels.
    pub x: f32,
    /// Offset of the shadow down, in CSS pixels.
    pub y: f32,
    /// Blur radius, in CSS pixels. Zero is a sharp edge.
    pub blur: f32,
    /// Spread radius, in CSS pixels.
    pub spread: f32,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
}

/// An outline drawn around a box, outside its border.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Outline {
    /// Width of the line, in CSS pixels.
    pub width: f32,
    /// Distance from the border box, in CSS pixels.
    pub offset: f32,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Style of the line, from `outline-style`.
    pub style: BorderStyle,
}
