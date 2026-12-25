//! Software rendering of SVG filter primitives for one shape layer.
//!
//! The input layer is painted alone on a transparent canvas, then each
//! primitive runs in order on buffers of the filter region. Colors are
//! straight-alpha floats from 0 to 1, and the result is composited back over
//! the page by the caller.

use crate::RgbaImage;
use zip_layout::{FilterOp, SvgShape};

mod blur;
mod composite;
mod ops;

use blur::{blur, svg_drop_shadow};
use composite::{blend, color_matrix, composite, over};
use ops::{displacement, flood, morphology, offset, tile};

/// Buffers before the first primitive result.
const INPUTS: usize = 5;

/// A straight-alpha float buffer over the filter region.
#[derive(Clone)]
struct Canvas {
    width: usize,
    height: usize,
    pixels: Vec<[f32; 4]>,
}

impl Canvas {
    fn empty(width: usize, height: usize) -> Self {
        Self {
            width,
            height,
            pixels: vec![[0.0; 4]; width * height],
        }
    }

    fn get(&self, x: i32, y: i32) -> [f32; 4] {
        if x < 0 || y < 0 || x as usize >= self.width || y as usize >= self.height {
            return [0.0; 4];
        }
        self.pixels[y as usize * self.width + x as usize]
    }

    fn set(&mut self, x: i32, y: i32, pixel: [f32; 4]) {
        if x < 0 || y < 0 || x as usize >= self.width || y as usize >= self.height {
            return;
        }
        self.pixels[y as usize * self.width + x as usize] = pixel;
    }
}

/// Applies the filter chain of a shape to its painted layer.
///
/// Returns the filtered layer in page coordinates, or `None` when the filter
/// region is empty.
pub(crate) fn apply(layer: &RgbaImage, shape: &SvgShape) -> Option<RgbaImage> {
    let region = shape.filter_region;
    let left = (region[0].floor() as i64).max(0) as i32;
    let top = (region[1].floor() as i64).max(0) as i32;
    let right = (region[2].ceil() as i64).min(i64::from(layer.width())) as i32;
    let bottom = (region[3].ceil() as i64).min(i64::from(layer.height())) as i32;
    if left >= right || top >= bottom {
        return None;
    }
    let width = (right - left) as usize;
    let height = (bottom - top) as usize;
    let local = |rect: [f32; 4]| -> [i32; 4] {
        let x0 = (rect[0].floor() as i32) - left;
        let y0 = (rect[1].floor() as i32) - top;
        let x1 = (rect[2].ceil() as i32) - left;
        let y1 = (rect[3].ceil() as i32) - top;
        [x0, y0, x1, y1]
    };
    let region_local = [0, 0, width as i32, height as i32];

    let mut source = Canvas::empty(width, height);
    for y in 0..height {
        for x in 0..width {
            if let Some(pixel) = layer.pixel((left + x as i32) as u32, (top + y as i32) as u32) {
                source.pixels[y * width + x] = [
                    f32::from(pixel[0]) / 255.0,
                    f32::from(pixel[1]) / 255.0,
                    f32::from(pixel[2]) / 255.0,
                    f32::from(pixel[3]) / 255.0,
                ];
            }
        }
    }
    let mut alpha_source = Canvas::empty(width, height);
    for (index, pixel) in source.pixels.iter().enumerate() {
        alpha_source.pixels[index] = [0.0, 0.0, 0.0, pixel[3]];
    }
    let fill_paint = solid_shape_color(shape, true);
    let stroke_paint = solid_shape_color(shape, false);
    let mut buffers: Vec<Canvas> = vec![
        source,
        alpha_source,
        Canvas {
            pixels: vec![fill_paint; width * height],
            ..Canvas::empty(width, height)
        },
        Canvas {
            pixels: vec![stroke_paint; width * height],
            ..Canvas::empty(width, height)
        },
        Canvas::empty(width, height),
    ];

    let linear = shape.filter_linear;
    let mut input_regions: Vec<[i32; 4]> = vec![region_local; INPUTS];
    for (index, op) in shape.filter_ops.iter().enumerate() {
        let subregion = shape
            .filter_subregions
            .get(index)
            .map_or(region_local, |rect| local(*rect));
        let output = match op {
            FilterOp::Flood { color } => flood(width, height, subregion, *color),
            FilterOp::Offset { input, dx, dy } => offset(
                &buffers[*input as usize],
                width,
                height,
                subregion,
                *dx,
                *dy,
            ),
            FilterOp::SvgBlur { input, sx, sy } => blur(
                &buffers[*input as usize],
                width,
                height,
                subregion,
                *sx,
                *sy,
            ),
            FilterOp::ColorMatrix { input, index } => {
                let matrix = shape
                    .filter_matrices
                    .get(*index as usize)
                    .copied()
                    .unwrap_or([
                        1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0,
                        0.0, 0.0, 0.0, 1.0, 0.0,
                    ]);
                color_matrix(
                    &buffers[*input as usize],
                    width,
                    height,
                    subregion,
                    &matrix,
                    linear,
                )
            }
            FilterOp::Composite {
                in1,
                in2,
                operator,
                k,
            } => composite(
                &buffers[*in1 as usize],
                &buffers[*in2 as usize],
                width,
                height,
                subregion,
                *operator,
                *k,
            ),
            FilterOp::Merge { inputs, count } => {
                let mut result = Canvas::empty(width, height);
                for slot in &inputs[..(*count as usize).min(8)] {
                    let source = &buffers[*slot as usize];
                    for y in subregion[1].max(0)..subregion[3].min(height as i32) {
                        for x in subregion[0].max(0)..subregion[2].min(width as i32) {
                            let pixel = source.get(x, y);
                            let under = result.get(x, y);
                            result.set(x, y, over(pixel, under));
                        }
                    }
                }
                result
            }
            FilterOp::Blend { in1, in2, mode } => blend(
                &buffers[*in1 as usize],
                &buffers[*in2 as usize],
                width,
                height,
                subregion,
                *mode,
            ),
            FilterOp::Morphology {
                input,
                dilate,
                rx,
                ry,
            } => morphology(
                &buffers[*input as usize],
                width,
                height,
                subregion,
                *dilate,
                *rx,
                *ry,
            ),
            FilterOp::Tile { input } => {
                let input_region = input_regions[*input as usize];
                tile(
                    &buffers[*input as usize],
                    width,
                    height,
                    subregion,
                    input_region,
                )
            }
            FilterOp::SvgDropShadow {
                input,
                dx,
                dy,
                sx,
                sy,
                color,
            } => svg_drop_shadow(
                &buffers[*input as usize],
                width,
                height,
                subregion,
                (*dx, *dy, *sx, *sy),
                *color,
            ),
            FilterOp::DisplacementMap {
                in1,
                in2,
                x_channel,
                y_channel,
                scale,
            } => displacement(
                &buffers[*in1 as usize],
                &buffers[*in2 as usize],
                width,
                height,
                subregion,
                (*x_channel, *y_channel, *scale),
            ),
            _ => Canvas::empty(width, height),
        };
        input_regions.push(subregion);
        buffers.push(output);
    }

    let result = buffers.last()?;
    let mut image = RgbaImage::new(layer.width(), layer.height())?;
    for y in 0..height {
        for x in 0..width {
            let pixel = result.pixels[y * width + x];
            if pixel[3] <= 0.0 && pixel[0] <= 0.0 && pixel[1] <= 0.0 && pixel[2] <= 0.0 {
                continue;
            }
            let byte = [
                (pixel[0].clamp(0.0, 1.0) * 255.0).round() as u8,
                (pixel[1].clamp(0.0, 1.0) * 255.0).round() as u8,
                (pixel[2].clamp(0.0, 1.0) * 255.0).round() as u8,
                (pixel[3].clamp(0.0, 1.0) * 255.0).round() as u8,
            ];
            if byte[3] == 0 {
                continue;
            }
            image.set_pixel((left + x as i32) as u32, (top + y as i32) as u32, byte);
        }
    }
    Some(image)
}

/// Returns the solid paint of one shape, used by `FillPaint` and `StrokePaint`.
fn solid_shape_color(shape: &SvgShape, fill: bool) -> [f32; 4] {
    let color = if fill {
        shape
            .fill
            .or_else(|| {
                shape
                    .fill_gradient
                    .as_ref()
                    .and_then(|g| g.stops.first().map(|s| s.color))
            })
            .or_else(|| {
                shape
                    .fill_pattern
                    .as_ref()
                    .and_then(|p| p.rects.first().map(|r| r.color))
            })
    } else {
        shape.stroke
    };
    color.map_or([0.0; 4], |color| {
        [
            f32::from(color[0]) / 255.0,
            f32::from(color[1]) / 255.0,
            f32::from(color[2]) / 255.0,
            f32::from(color[3]) / 255.0,
        ]
    })
}

/// Clips one primitive rectangle to a canvas.
fn clamp_rect(rect: [i32; 4], width: usize, height: usize) -> [i32; 4] {
    [
        rect[0].max(0),
        rect[1].max(0),
        rect[2].min(width as i32),
        rect[3].min(height as i32),
    ]
}
