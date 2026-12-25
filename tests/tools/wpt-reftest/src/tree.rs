//! The smallest tree the HTML parser can fill.
//!
//! The runner needs only the elements and their attributes, so this tree keeps
//! every node in a vector and reads nothing back but a name and an attribute.
//! The parser writes into it through `TreeSink` and never sees the runner.

mod fonts;
mod probe;
mod sink;

/// One node of the probe tree.
#[derive(Debug, Default)]
struct Node {
    name: Option<String>,
    text: Option<String>,
    attributes: Vec<(String, String)>,
    parent: Option<usize>,
    children: Vec<usize>,
    root_element: bool,
}

/// Elements whose text does not belong to the page.
const SILENT: [&str; 6] = ["style", "script", "title", "noscript", "template", "desc"];

/// Elements that need a resource the engine cannot load.
const RESOURCES: [&str; 8] = [
    "img", "image", "canvas", "iframe", "video", "audio", "object", "embed",
];

/// How the pages of a reftest name their fonts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Fonts {
    /// The pages name Ahem, and name no other family.
    AhemOnly,
    /// A page names a family other than Ahem, so its glyphs are unknown.
    Other,
    /// The pages name no family at all.
    None,
}

/// A tree with the document at index 0.
#[derive(Debug, Default)]
pub(crate) struct Probe {
    nodes: Vec<Node>,
}

impl Probe {
    /// Creates an empty tree with its document node.
    pub(crate) fn new() -> Self {
        Self {
            nodes: vec![Node::default()],
        }
    }

    fn push(&mut self, node: Node) -> usize {
        self.nodes.push(node);
        self.nodes.len() - 1
    }
}
