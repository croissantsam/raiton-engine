//! Native runner for the WPT reftest cases.
//!
//! A reftest is a document with a `<link rel="match">` or a
//! `<link rel="mismatch">` reference. This runner renders the case and its
//! reference through the engine and compares the pixels, as WPT does in a
//! browser.
//!
//! A `Chrome` reference replaces the engine's render of the reference page with
//! a screenshot of a real browser. A pass then says the engine paints what
//! Chromium paints, not that two engine renders agree.
//!
//! The HTML parser of the `html5lib-parser` brick reads the markup, so a tag
//! inside a comment or a script is not a link.
//!
//! A case is a skip, never a pass, when the comparison cannot mean anything:
//! a page has a module script or a script that does not finish, a page needs a
//! resource the harness cannot read, a page holds an element the engine cannot
//! paint, a page has text in a font the engine cannot draw, the engine produces
//! no image, or both pages paint one color. Ahem, the test font of WPT, is
//! drawable: every glyph is a filled square of the font size, so the engine
//! needs no font file. The last rule matters: two blank images are equal, and
//! counting them as a pass would inflate the conformance number without testing
//! anything. A uniform same-color pair whose pages hold visible content is not
//! an honest blank: the engine painted no box, and the skip says so.
//!
//! A `<link rel="stylesheet">` and an `@import` that name a local file of the
//! suite, or a `data:text/css` URL, are inlined as a `style` element before the
//! checks, so a page whose only resource is such a sheet renders. A media query
//! for `print` is dropped, because it never paints this render, and a query the
//! reader cannot evaluate leaves the tag as written. Local PNG, JPEG and ICO
//! images, and local TTF and OTF fonts named by `@font-face`, are loaded by the
//! runner. Other images, fonts, frames, canvas and missing files keep the
//! `resource` skip. An element whose file the suite has keeps a skip too, but
//! a different one: the file is there and the painter is what is missing, so
//! the reason says so.
//!
//! A `fuzzy` annotation relaxes the comparison for one case. WPT writes it in
//! a `<meta name="fuzzy">` element, and some tests put it on the link itself;
//! both carry `maxDifference;totalPixels`, with optional names and ranges.
//!
//! One result is written per case file, which is WPT's own granularity.

use std::fmt;
use std::io;
use std::path::{Path, PathBuf};

mod chromium;
mod compare;
mod links;
mod need;
mod paths;
mod resources;
mod run;
mod script;
mod summary;
mod tree;

pub use chromium::Chrome;

use paths::collect;
use run::run_files;

/// Directory under the suite root that holds the reftest scope.
pub const DEFAULT_SCOPE: &str = "css";

/// Width of the render viewport, in CSS pixels. WPT uses 800 by 600.
const VIEWPORT_WIDTH: u32 = 800;

/// Height of the render viewport, in CSS pixels.
const VIEWPORT_HEIGHT: u32 = 600;

/// Reason recorded when the engine produced no image.
pub const NO_RENDER: &str = "1 case not rendered: the engine produced no image";

/// Reason recorded when the reference file does not exist.
const NO_REFERENCE: &str = "1 case not rendered: the reference file is missing";

/// Reason recorded when both pages paint the same one color, so the comparison
/// is meaningless. A blank pair must never count as a pass.
const BLANK: &str = "1 case not rendered: both pages paint the same color";

/// Reason recorded when a page holds visible content and the pair still paints
/// one uniform color. This is not an honest blank pair: the engine laid out or
/// painted no box, and the case is a paint gap.
const SAME_COLOR: &str = "1 case not rendered: a page holds visible content but paints one color";

/// Reason recorded when a page script cannot run or finish and no known
/// missing feature explains it.
const SCRIPT: &str = "1 case not rendered: a page runs a script";

/// Reason recorded when a page carries a module script, which the runner
/// realm does not load.
const MODULE_SCRIPT: &str = "1 case not rendered: a page has a module script";

/// Reason recorded when a scripted page registers a Layout API worklet.
const LAYOUT_WORKLET: &str = "1 case not rendered: a page needs the Layout API worklet";

/// Reason recorded when a scripted page registers a Paint API worklet.
const PAINT_WORKLET: &str = "1 case not rendered: a page needs the Paint API worklet";

/// Reason recorded when a scripted page starts a view transition.
const VIEW_TRANSITION: &str = "1 case not rendered: a page needs view transitions";

/// Reason recorded when a scripted page waits for an animation or transition
/// event, which the engine does not fire.
const ANIMATION_WAIT: &str = "1 case not rendered: a page waits for an animation event";

/// Reason recorded when either page names a file the harness cannot read: a
/// missing file, a remote URL, a sheet it cannot inline, or a `url()` it cannot
/// resolve. A local stylesheet is inlined before this check, so it never
/// reaches it.
const RESOURCE: &str = "1 case not rendered: a page needs a resource";

/// Reason recorded when either page holds an element the engine cannot paint:
/// an image the harness has on disk, an inline `<svg>` or `<canvas>`, a `data:`
/// image, a frame or a media element. The file is not the problem, the painter
/// is, so the skip says so instead of blaming a resource.
const UNPAINTED: &str = "1 case not rendered: a page holds an element the engine cannot paint";

/// Reason recorded when either page has text the engine cannot draw.
///
/// The text of a page is drawable when it is in Ahem, the test font; another
/// font, or no font at all, keeps the page out of the comparison.
const TEXT: &str = "1 case not rendered: a page has text";

/// Reason recorded when Chromium could not render the reference page.
const CHROMIUM: &str = "1 case not rendered: chromium wrote no reference image";

/// The outcome of one reftest file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Both pages rendered and the comparison matched.
    Pass,
    /// Both pages rendered and the comparison failed. The text names the
    /// first difference.
    Fail(String),
    /// The case did not run. The text names the reason.
    Skip(String),
}

/// One discovered reftest file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Case {
    /// Path relative to the suite root, with `/` separators.
    pub path: String,
    /// Reference path relative to the suite root, when the link resolves.
    pub reference: Option<String>,
    /// Outcome of this run.
    pub outcome: Outcome,
}

/// One completed run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Suite pin that the run belongs to.
    pub revision: String,
    /// Cases in path order.
    pub cases: Vec<Case>,
}

/// A run that cannot start or cannot read the suite.
#[derive(Debug)]
#[non_exhaustive]
pub enum RunError {
    /// The scope directory or file does not exist.
    MissingScope(PathBuf),
    /// A directory cannot be read.
    ReadDirectory {
        /// Directory that failed.
        path: PathBuf,
        /// Operating system error.
        source: io::Error,
    },
    /// A case file cannot be read.
    ReadFile {
        /// File that failed.
        path: PathBuf,
        /// Operating system error.
        source: io::Error,
    },
    /// A worker of a parallel run stopped without a result.
    WorkerPanicked,
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingScope(path) => {
                write!(formatter, "scope does not exist: {}", path.display())
            }
            Self::ReadDirectory { path, source } => {
                write!(formatter, "cannot read {}: {source}", path.display())
            }
            Self::ReadFile { path, source } => {
                write!(formatter, "cannot read {}: {source}", path.display())
            }
            Self::WorkerPanicked => write!(formatter, "a run worker panicked"),
        }
    }
}

impl std::error::Error for RunError {}

/// Finds the reftests under `filter` and records one result per case file.
///
/// `filter` is a path relative to the suite root, such as `css` or
/// `css/css-color`, and it may name one file. `revision` is copied into the
/// results file.
pub fn run_suite(
    suite: &Path,
    revision: &str,
    filter: &str,
    chrome: Option<&Chrome>,
) -> Result<RunSummary, RunError> {
    run_suite_with_jobs(suite, revision, filter, chrome, 1)
}

/// Like [`run_suite`], with `jobs` workers that render cases in parallel.
///
/// Each worker gets its own Chromium profile when a reference browser is set.
/// The cases are written in path order, the same as a serial run, so a run
/// with any number of workers writes the same results file.
pub fn run_suite_with_jobs(
    suite: &Path,
    revision: &str,
    filter: &str,
    chrome: Option<&Chrome>,
    jobs: usize,
) -> Result<RunSummary, RunError> {
    let scope = if filter.is_empty() {
        suite.to_path_buf()
    } else {
        suite.join(filter)
    };
    if !scope.exists() {
        return Err(RunError::MissingScope(scope));
    }

    let include_svg = filter == "svg" || filter.starts_with("svg/") || filter.ends_with(".svg");
    let mut files = Vec::new();
    if scope.is_dir() {
        collect(&scope, &mut files, include_svg)?;
    } else {
        files.push(scope);
    }
    files.sort();
    run_files(suite, revision, files, chrome, jobs)
}

/// Like [`run_suite_with_jobs`], for an explicit list of case paths relative
/// to the suite root.
///
/// This is the smoke gate: a small fixed set of cases from several
/// directories, run after every change to catch a loss outside the directory
/// that changed. A path that is not a reftest gives no result.
pub fn run_cases(
    suite: &Path,
    revision: &str,
    paths: &[String],
    chrome: Option<&Chrome>,
    jobs: usize,
) -> Result<RunSummary, RunError> {
    let mut files: Vec<PathBuf> = paths.iter().map(|path| suite.join(path)).collect();
    files.sort();
    files.dedup();
    run_files(suite, revision, files, chrome, jobs)
}
