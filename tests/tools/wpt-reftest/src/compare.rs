//! Renders the case and its reference and compares their pixels.

use std::fs;
use std::path::Path;
use std::sync::OnceLock;

use html5lib_parser::{ParseOptions, parse_into};
use zip_engine::{Page, RgbaImage, ViewportSize};

use super::chromium::Chrome;
use super::links::Link;
use super::need::{Need, page_need};
use super::paths::is_svg_path;
use super::resources::{
    inline_stylesheets, installed_families, mono_font, register_installed_fonts, xhtml_self_closing,
};
use super::script;
use super::tree::{Fonts, Probe};
use crate::{
    ANIMATION_WAIT, BLANK, CHROMIUM, LAYOUT_WORKLET, MODULE_SCRIPT, NO_REFERENCE, NO_RENDER,
    Outcome, PAINT_WORKLET, RESOURCE, SAME_COLOR, SCRIPT, TEXT, UNPAINTED, VIEW_TRANSITION,
    VIEWPORT_HEIGHT, VIEWPORT_WIDTH,
};

/// Names the missing feature that keeps a scripted page from settling.
///
/// The renderer reports only that a script did not finish. When the page text
/// names a subsystem the engine does not have, the skip says which one, so the
/// record counts the gap by feature instead of one flat "runs a script". A
/// page that names none keeps the general reason.
fn script_reason(test: &str, reference: &str, error: Option<&str>) -> String {
    let page = format!("{test}\n{reference}").to_ascii_lowercase();
    let named = [
        (
            ["registerlayout", "layoutworklet"].as_slice(),
            LAYOUT_WORKLET,
        ),
        (["registerpaint", "paintworklet"].as_slice(), PAINT_WORKLET),
        (["startviewtransition"].as_slice(), VIEW_TRANSITION),
        (
            [
                "animationend",
                "transitionend",
                "animationcancel",
                "transitioncancel",
                "animationstart",
                "transitionstart",
                "animationiteration",
                "getanimations",
                "webkitanimationend",
                "webkittransitionend",
                "waitforcompositorready",
                "waitforallanimations",
                ".animate(",
            ]
            .as_slice(),
            ANIMATION_WAIT,
        ),
    ];
    for (tokens, reason) in named {
        if tokens.iter().any(|token| page.contains(token)) {
            return reason.to_owned();
        }
    }
    if let Some(error) = error.filter(|error| !error.is_empty()) {
        return format!("{SCRIPT} ({error})");
    }
    SCRIPT.to_owned()
}

/// Renders the case and its reference and compares their pixels.
///
/// Every reason that makes the comparison meaningless gives a skip. A blank
/// pair is the important one: two equal blank images would otherwise count as
/// a pass.
pub(super) fn compare_case(
    suite: &Path,
    case_path: &str,
    reference: &str,
    test: &str,
    test_probe: &Probe,
    link: &Link,
    chrome: Option<&Chrome>,
) -> Outcome {
    let reference_path = suite.join(reference);
    let reference_bytes = match fs::read(&reference_path) {
        Ok(bytes) => bytes,
        Err(_) => return Outcome::Skip(NO_REFERENCE.to_owned()),
    };
    let reference_text = String::from_utf8_lossy(&reference_bytes);
    let is_svg_reference = is_svg_path(reference);
    let prepared = xhtml_self_closing(reference, &reference_text);
    let reference_text = inline_stylesheets(suite, reference, &prepared, is_svg_reference);
    let reference_probe = if is_svg_reference {
        Probe::from_xml(&reference_text).unwrap_or_default()
    } else {
        parse_into(Probe::new(), &reference_text, ParseOptions::default())
    };

    if test_probe.has_module_script() || reference_probe.has_module_script() {
        return Outcome::Skip(MODULE_SCRIPT.to_owned());
    }
    let needs = [
        page_need(test_probe, suite, case_path),
        page_need(&reference_probe, suite, reference),
    ];
    // A file the harness cannot read is the stronger claim about the pair, so
    // it wins over a paint gap on the other page.
    let mut resource = None;
    let mut unpainted = None;
    for need in needs.into_iter().flatten() {
        match need {
            Need::Resource(detail) => {
                resource.get_or_insert(detail);
            }
            Need::Unpainted(tag) => {
                unpainted.get_or_insert(tag);
            }
        }
    }
    if let Some(detail) = resource {
        return Outcome::Skip(format!("{RESOURCE}: {detail}"));
    }
    if let Some(tag) = unpainted {
        return Outcome::Skip(format!("{UNPAINTED}: <{tag}>"));
    }
    // A page that declares Ahem keeps the synthetic test font for all of its
    // text, as it did before real fonts existed, so its passes stay exact. A
    // page that names no font draws its text with the default face of the
    // suite.
    let installed = installed_families(suite);
    let ahem = matches!(test_probe.fonts(&installed), Fonts::AhemOnly)
        || matches!(reference_probe.fonts(&installed), Fonts::AhemOnly);
    let default_font = if ahem { None } else { default_font(suite) };
    // With no default font the engine draws Ahem for every page, so a page
    // that names no family is drawable in the same pair as a page that names
    // Ahem. A named family the harness cannot load still keeps the skip.
    let allow_no_font = default_font.is_some() || ahem;
    if let Some(detail) = undrawable_text(test_probe, &reference_probe, allow_no_font, &installed) {
        return Outcome::Skip(format!("{TEXT} ({detail})"));
    }

    let viewport = ViewportSize::new(VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
    let test_image = match render_page(suite, case_path, test, test_probe, viewport, default_font) {
        Ok(image) => image,
        Err(detail) => {
            let reason = if test_probe.has_script() {
                script_reason(test, &reference_text, detail.as_deref())
            } else {
                NO_RENDER.to_owned()
            };
            return Outcome::Skip(reason);
        }
    };

    // With Chromium as the reference, the reference page is painted by a real
    // browser. Without it, both pages go through the engine.
    let rendered = match chrome {
        Some(chrome) => match chrome.reference(suite, reference, VIEWPORT_WIDTH, VIEWPORT_HEIGHT) {
            Ok(frame) => Rendered::Chrome(frame),
            Err(_) => return Outcome::Skip(CHROMIUM.to_owned()),
        },
        None => {
            let image = match render_page(
                suite,
                reference,
                &reference_text,
                &reference_probe,
                viewport,
                default_font,
            ) {
                Ok(image) => image,
                Err(detail) => {
                    let reason = if reference_probe.has_script() {
                        script_reason(test, &reference_text, detail.as_deref())
                    } else {
                        NO_RENDER.to_owned()
                    };
                    return Outcome::Skip(reason);
                }
            };
            Rendered::Engine(image)
        }
    };

    let left = Pixels::of_image(&test_image);
    let right = match &rendered {
        Rendered::Engine(image) => Pixels::of_image(image),
        Rendered::Chrome(frame) => Pixels::of_frame(frame),
    };

    let difference = compare_pixels(&left, &right);
    // Two blank images of the same color are equal and prove nothing. Two blank
    // images of different colors do prove something: the engine paints a page
    // the reference does not, and the comparison must report it.
    if left.is_uniform() && right.is_uniform() && left.first_pixel() == right.first_pixel() {
        // A page with visible content that paints one color is not an honest
        // blank pair: layout or paint dropped its boxes, so name that gap.
        let visible = test_probe.has_visible_content() || reference_probe.has_visible_content();
        return Outcome::Skip(if visible { SAME_COLOR } else { BLANK }.to_owned());
    }

    let identical = difference.pixels == 0;
    let within = match link.fuzzy {
        Some(fuzzy) => {
            difference.max_channel <= fuzzy.max_difference
                && difference.pixels <= fuzzy.total_pixels
        }
        None => identical,
    };

    if link.mismatch {
        if identical {
            Outcome::Fail("the two pages are identical".to_owned())
        } else if within {
            Outcome::Fail("the difference is inside the fuzzy allowance".to_owned())
        } else {
            Outcome::Pass
        }
    } else if within {
        Outcome::Pass
    } else {
        let (x, y) = difference.first.unwrap_or((0, 0));
        Outcome::Fail(format!("first difference at ({x}, {y})"))
    }
}

/// A page rendered by the engine or by Chromium.
enum Rendered {
    Engine(RgbaImage),
    Chrome(super::chromium::Frame),
}

/// One image as width, height and RGBA bytes.
struct Pixels<'a> {
    width: u32,
    height: u32,
    bytes: &'a [u8],
}

impl<'a> Pixels<'a> {
    fn of_image(image: &'a RgbaImage) -> Self {
        Self {
            width: image.width(),
            height: image.height(),
            bytes: image.pixels(),
        }
    }

    fn of_frame(frame: &'a super::chromium::Frame) -> Self {
        Self {
            width: frame.width,
            height: frame.height,
            bytes: &frame.pixels,
        }
    }

    /// Returns the color of the first pixel of the image.
    fn first_pixel(&self) -> [u8; 4] {
        self.bytes
            .get(..4)
            .and_then(|pixel| <[u8; 4]>::try_from(pixel).ok())
            .unwrap_or([0, 0, 0, 255])
    }

    /// Reports whether every pixel of the image has the same color.
    fn is_uniform(&self) -> bool {
        let mut pixels = self.bytes.chunks_exact(4);
        let Some(first) = pixels.next() else {
            return true;
        };
        pixels.all(|pixel| pixel == first)
    }
}

/// Returns why the text of the two pages cannot be painted, when one page
/// keeps the pair out.
///
/// The engine draws Ahem, the test font of WPT: every glyph is a filled square
/// of the font size, so an exact Ahem layout is an exact image. A page with
/// text renders only when at least one `font` or `font-family` declaration it
/// carries names Ahem, and none names another family. Any other family keeps
/// the `text` skip: the engine has no metrics for it and would paint squares
/// for letters that are not squares. The detail names the family, or says that
/// the page names no font at all.
///
/// Both pages of a pair must pass the rule, even the descriptive paragraph the
/// two files share. Letting a page with no font declaration through was tried
/// and reverted: it painted that paragraph as squares and turned 30 of the 31
/// passes of `css-text/white-space` into passes that Chromium disproved. A
/// pair where one page names Ahem has no default font, so the engine draws
/// Ahem on both pages and a page with no declaration is allowed.
fn undrawable_text(
    test: &Probe,
    reference: &Probe,
    default_font: bool,
    installed: &[String],
) -> Option<String> {
    for probe in [test, reference] {
        if !probe.has_text() {
            continue;
        }
        match probe.fonts(installed) {
            Fonts::AhemOnly => {}
            Fonts::Other => {
                let font = probe
                    .other_font(installed)
                    .unwrap_or_else(|| "unknown".to_owned());
                return Some(format!("font: {font}"));
            }
            Fonts::None if default_font => {}
            Fonts::None => return Some("no font declaration".to_owned()),
        }
    }
    None
}

/// The default font of the suite, read once from the pinned checkout.
///
/// WPT ships Lato for its own tests, so a page that names no font draws with a
/// real face instead of the Ahem squares. A checkout without the file keeps
/// the `text` skip for those pages.
fn default_font(suite: &Path) -> Option<&'static [u8]> {
    static FONT: OnceLock<Option<Vec<u8>>> = OnceLock::new();
    FONT.get_or_init(|| fs::read(suite.join("fonts/Lato-Medium.ttf")).ok())
        .as_deref()
}

/// Renders one page with the default font of the suite, after running its
/// scripts when it has any.
fn render_page(
    suite: &Path,
    path: &str,
    html: &str,
    probe: &Probe,
    viewport: ViewportSize,
    font: Option<&[u8]>,
) -> Result<RgbaImage, Option<String>> {
    if is_svg_path(path) {
        if probe.has_script() || probe.has_animation() {
            return script::render(suite, path, html, viewport, font, true).map_err(Some);
        }
        return render_svg(suite, path, html, viewport).ok_or(None);
    }
    if probe.has_script() || probe.has_animation() {
        return script::render(suite, path, html, viewport, font, false).map_err(Some);
    }
    render(suite, path, html, viewport, font).ok_or(None)
}

/// Renders one root SVG document with the XML parser of the engine.
fn render_svg(suite: &Path, path: &str, svg: &str, viewport: ViewportSize) -> Option<RgbaImage> {
    let mut page = Page::from_xml(svg, viewport)?;
    let suite_path = suite.to_path_buf();
    let page_path = path.to_owned();
    page.set_resource_loader(Some(Box::new(move |url| {
        super::resources::load_resource(&suite_path, &page_path, url)
    })));
    page.render()
}

/// Renders one page with the default font of the suite.
fn render(
    suite: &Path,
    path: &str,
    html: &str,
    viewport: ViewportSize,
    font: Option<&[u8]>,
) -> Option<RgbaImage> {
    let mut page = Page::from_html(html, viewport);
    if let Some(data) = font {
        page.set_default_font(data);
    }
    if let Some(data) = mono_font(suite) {
        page.add_font_family("monospace", data);
    }
    register_installed_fonts(&mut page, suite, html);
    let suite_path = suite.to_path_buf();
    let page_path = path.to_owned();
    page.set_resource_loader(Some(Box::new(move |url| {
        super::resources::load_resource(&suite_path, &page_path, url)
    })));
    page.render()
}

/// How far two images are apart.
struct Difference {
    /// First pixel that differs, if any.
    first: Option<(u32, u32)>,
    /// Number of pixels that differ.
    pixels: usize,
    /// Largest per-channel difference of any pixel, from 0 to 255.
    max_channel: u8,
}

/// Measures the difference of two images.
///
/// A size mismatch is the largest difference there is, so a fuzzy allowance
/// never hides it.
fn compare_pixels(left: &Pixels<'_>, right: &Pixels<'_>) -> Difference {
    if left.width != right.width || left.height != right.height {
        return Difference {
            first: Some((0, 0)),
            pixels: usize::MAX,
            max_channel: u8::MAX,
        };
    }
    let width = left.width.max(1) as usize;
    let mut difference = Difference {
        first: None,
        pixels: 0,
        max_channel: 0,
    };
    for (index, (a, b)) in left
        .bytes
        .chunks_exact(4)
        .zip(right.bytes.chunks_exact(4))
        .enumerate()
    {
        let channel = a
            .iter()
            .zip(b)
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap_or(0);
        if channel > 0 {
            difference
                .first
                .get_or_insert(((index % width) as u32, (index / width) as u32));
            difference.pixels += 1;
            difference.max_channel = difference.max_channel.max(channel);
        }
    }
    difference
}
