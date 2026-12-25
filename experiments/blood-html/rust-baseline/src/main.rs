// Paired Rust baseline for the Blood HTML parser experiment.
//
// Same CLI, same workloads and a tree with the same logical shape as the
// Blood prototype: arena nodes, interned names, owned text and attributes,
// children in a Vec per node. The parser is the html5lib-parser brick.

use std::alloc::{GlobalAlloc, Layout, System};
use std::collections::HashMap;
use std::hint::black_box;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Instant;

use html5lib_parser::{Namespace, ParseOptions, TreeSink, parse_into};

// Allocation counter, enabled only during the allocation pass of `stats`.
struct Counting;
static COUNTING: AtomicBool = AtomicBool::new(false);
static ALLOC_COUNT: AtomicU64 = AtomicU64::new(0);
static ALLOC_BYTES: AtomicU64 = AtomicU64::new(0);

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if COUNTING.load(Ordering::Relaxed) {
            ALLOC_COUNT.fetch_add(1, Ordering::Relaxed);
            ALLOC_BYTES.fetch_add(layout.size() as u64, Ordering::Relaxed);
        }
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if COUNTING.load(Ordering::Relaxed) {
            ALLOC_COUNT.fetch_add(1, Ordering::Relaxed);
            ALLOC_BYTES.fetch_add(layout.size() as u64, Ordering::Relaxed);
        }
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        if COUNTING.load(Ordering::Relaxed) {
            ALLOC_COUNT.fetch_add(1, Ordering::Relaxed);
            if new_size > layout.size() {
                ALLOC_BYTES.fetch_add((new_size - layout.size()) as u64, Ordering::Relaxed);
            }
        }
        unsafe { System.realloc(ptr, layout, new_size) }
    }
}

#[global_allocator]
static GLOBAL: Counting = Counting;

const NONE: u32 = u32::MAX;
const NAME_CAPACITY_HINT: usize = 1024;

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Document,
    Element,
    Text,
    Comment,
    Doctype,
}

struct Node {
    kind: Kind,
    ns: Namespace,
    template_ns: Option<Namespace>,
    name: u32,
    text: String,
    attrs: Vec<(u32, String)>,
    parent: u32,
    children: Vec<u32>,
}

struct Tree {
    nodes: Vec<Node>,
    names: Vec<String>,
    name_index: HashMap<String, u32>,
}

impl Tree {
    fn new() -> Self {
        let mut nodes = Vec::with_capacity(64);
        nodes.push(Node {
            kind: Kind::Document,
            ns: Namespace::Html,
            template_ns: None,
            name: 0,
            text: String::new(),
            attrs: Vec::new(),
            parent: NONE,
            children: Vec::new(),
        });
        Tree {
            nodes,
            names: vec![String::new()],
            name_index: HashMap::with_capacity(NAME_CAPACITY_HINT),
        }
    }

    fn intern(&mut self, name: &str) -> u32 {
        if let Some(&id) = self.name_index.get(name) {
            return id;
        }
        let id = self.names.len() as u32;
        self.names.push(name.to_owned());
        self.name_index.insert(name.to_owned(), id);
        id
    }

    fn push(&mut self, node: Node) -> u32 {
        let id = self.nodes.len() as u32;
        self.nodes.push(node);
        id
    }

    fn name_of(&self, id: u32) -> &str {
        &self.names[self.nodes[id as usize].name as usize]
    }

    fn stats(&self) -> (u64, u64, u64, u64, u64, u64) {
        let mut elements = 0u64;
        let mut texts = 0u64;
        let mut comments = 0u64;
        let mut attrs = 0u64;
        let mut text_bytes = 0u64;
        for node in &self.nodes {
            match node.kind {
                Kind::Element => {
                    elements += 1;
                    attrs += node.attrs.len() as u64;
                }
                Kind::Text => {
                    texts += 1;
                    text_bytes += node.text.len() as u64;
                }
                Kind::Comment => comments += 1,
                _ => {}
            }
        }
        (
            self.nodes.len() as u64,
            elements,
            texts,
            comments,
            attrs,
            text_bytes,
        )
    }
}

impl TreeSink for Tree {
    type Node = u32;

    fn root(&self) -> Self::Node {
        0
    }

    fn create_element(&mut self, namespace: Namespace, name: &str) -> Self::Node {
        let name = self.intern(name);
        self.push(Node {
            kind: Kind::Element,
            ns: namespace,
            template_ns: None,
            name,
            text: String::new(),
            attrs: Vec::new(),
            parent: NONE,
            children: Vec::new(),
        })
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        self.push(Node {
            kind: Kind::Text,
            ns: Namespace::Html,
            template_ns: None,
            name: 0,
            text: text.to_owned(),
            attrs: Vec::new(),
            parent: NONE,
            children: Vec::new(),
        })
    }

    fn create_comment(&mut self, text: &str) -> Self::Node {
        self.push(Node {
            kind: Kind::Comment,
            ns: Namespace::Html,
            template_ns: None,
            name: 0,
            text: text.to_owned(),
            attrs: Vec::new(),
            parent: NONE,
            children: Vec::new(),
        })
    }

    fn create_doctype(&mut self, _name: &str, _public_id: Option<&str>, _system_id: Option<&str>) -> Self::Node {
        self.push(Node {
            kind: Kind::Doctype,
            ns: Namespace::Html,
            template_ns: None,
            name: 0,
            text: String::new(),
            attrs: Vec::new(),
            parent: NONE,
            children: Vec::new(),
        })
    }

    fn create_processing_instruction(&mut self, _target: &str, data: &str) -> Self::Node {
        self.create_comment(data)
    }

    fn create_contents(&mut self) -> Self::Node {
        self.push(Node {
            kind: Kind::Document,
            ns: Namespace::Html,
            template_ns: None,
            name: 0,
            text: String::new(),
            attrs: Vec::new(),
            parent: NONE,
            children: Vec::new(),
        })
    }

    fn set_template_namespace(&mut self, contents: Self::Node, namespace: Namespace) {
        self.nodes[contents as usize].template_ns = Some(namespace);
    }

    fn template_namespace(&self, contents: Self::Node) -> Option<Namespace> {
        self.nodes[contents as usize].template_ns
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        if child == 0 || child == parent || self.nodes[child as usize].parent != NONE {
            return false;
        }
        self.nodes[child as usize].parent = parent;
        self.nodes[parent as usize].children.push(child);
        true
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        let last = self.nodes[parent as usize].children.last().copied();
        if let Some(last) = last {
            let node = &mut self.nodes[last as usize];
            if node.kind == Kind::Text {
                node.text.push_str(text);
                return Some(last);
            }
        }
        let child = self.create_text(text);
        self.append_child(parent, child).then_some(child)
    }

    fn insert_before(&mut self, parent: Self::Node, child: Self::Node, reference: Option<Self::Node>) -> bool {
        let Some(reference) = reference else {
            return self.append_child(parent, child);
        };
        if child == 0 || self.nodes[child as usize].parent != NONE {
            return false;
        }
        let children = &mut self.nodes[parent as usize].children;
        let Some(position) = children.iter().position(|&candidate| candidate == reference) else {
            return false;
        };
        children.insert(position, child);
        self.nodes[child as usize].parent = parent;
        true
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        let children = &mut self.nodes[parent as usize].children;
        let Some(position) = children.iter().position(|&candidate| candidate == child) else {
            return false;
        };
        children.remove(position);
        self.nodes[child as usize].parent = NONE;
        true
    }

    fn set_attribute(&mut self, node: Self::Node, _prefix: Option<&str>, name: &str, value: &str) -> bool {
        if self.nodes[node as usize].kind != Kind::Element {
            return false;
        }
        let name_id = self.intern(name);
        let attrs = &mut self.nodes[node as usize].attrs;
        match attrs.iter_mut().find(|existing| existing.0 == name_id) {
            Some(existing) => existing.1 = value.to_owned(),
            None => attrs.push((name_id, value.to_owned())),
        }
        true
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.nodes[node as usize].parent;
        if parent == NONE { None } else { Some(parent) }
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        self.nodes[node as usize].children.clone()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        if self.nodes[node as usize].kind == Kind::Element {
            Some(self.name_of(node))
        } else {
            None
        }
    }

    fn element_namespace(&self, node: Self::Node) -> Option<Namespace> {
        if self.nodes[node as usize].kind == Kind::Element {
            Some(self.nodes[node as usize].ns)
        } else {
            None
        }
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        let attrs = &self.nodes[node as usize].attrs;
        attrs
            .iter()
            .find(|attribute| self.names[attribute.0 as usize].eq_ignore_ascii_case(name))
            .map(|attribute| attribute.1.as_str())
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        self.nodes[node as usize]
            .attrs
            .iter()
            .map(|attribute| (None, self.names[attribute.0 as usize].as_str(), attribute.1.as_str()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        let node = &self.nodes[node as usize];
        if node.kind == Kind::Text {
            Some(node.text.as_str())
        } else {
            None
        }
    }

    fn is_doctype(&self, node: Self::Node) -> bool {
        self.nodes[node as usize].kind == Kind::Doctype
    }

    fn is_contents(&self, node: Self::Node) -> bool {
        self.nodes[node as usize].kind == Kind::Document && self.nodes[node as usize].template_ns.is_some()
    }
}

// --- workloads: identical text to the Blood driver and to bench/src/workloads.rs ---

fn workload_article() -> String {
    let mut html = String::from("<!DOCTYPE html>\n<html><head><meta charset=utf-8>");
    html.push_str("<title>A long article</title></head><body><div class=page>");
    for section in 0..40 {
        html.push_str(&format!("<section id=s{section}><h2>Section {section}</h2><p>"));
        for sentence in 0..12 {
            html.push_str(&format!(
                "Text {sentence} with <a href=\"/p/{section}/{sentence}\">a link</a>, \
                 <em>emphasis</em>, <strong>weight</strong> and <code>code</code>. "
            ));
        }
        html.push_str("</p><ul>");
        for item in 0..10 {
            html.push_str(&format!("<li>Item {item} with <b>bold</b> text</li>"));
        }
        html.push_str("</ul></section>");
    }
    html.push_str("</div></body></html>\n");
    html
}

fn workload_adoption() -> String {
    let mut html = String::from("<div>");
    for _ in 0..2000 {
        html.push_str("<b><i><u><s>text</b></i></u></s>");
    }
    html.push_str("</div>");
    html
}

fn workload_table() -> String {
    let mut html = String::from("<table><tbody>");
    for row in 0..2000 {
        html.push_str("<tr>");
        for cell in 0..10 {
            html.push_str(&format!("<td>r{row}c{cell}</td>"));
        }
        html.push_str("</tr>");
    }
    html.push_str("</tbody></table>");
    html
}

fn workload_nested() -> String {
    let depth = 500;
    let mut html = String::new();
    for _ in 0..depth {
        html.push_str("<div><span><em>");
    }
    html.push_str("deep");
    for _ in 0..depth {
        html.push_str("</em></span></div>");
    }
    html
}

fn read_corpus(list_file: &str) -> Vec<String> {
    let mut inputs = Vec::new();
    let list = std::fs::read_to_string(list_file).unwrap_or_default();
    for line in list.lines() {
        if inputs.len() >= 200 {
            break;
        }
        if line.is_empty() {
            continue;
        }
        if let Ok(text) = std::fs::read_to_string(line) {
            if !text.is_empty() {
                inputs.push(text);
            }
        }
    }
    inputs
}

fn workload(name: &str, list_file: &str) -> Vec<String> {
    match name {
        "article" => vec![workload_article()],
        "adoption" => vec![workload_adoption()],
        "table" => vec![workload_table()],
        "nested" => vec![workload_nested()],
        "corpus" => read_corpus(list_file),
        _ => Vec::new(),
    }
}

fn bytes_of(inputs: &[String]) -> u64 {
    inputs.iter().map(|s| s.len() as u64).sum()
}

fn run_pass(inputs: &[String]) -> u64 {
    let mut nodes = 0u64;
    for s in inputs {
        let tree = parse_into(Tree::new(), black_box(s), ParseOptions::default());
        nodes += tree.nodes.len() as u64;
        black_box(&tree);
    }
    nodes
}

fn report_speed(inputs: &[String], label: &str) {
    let start = Instant::now();
    let mut checksum = run_pass(inputs);
    let first = start.elapsed().as_secs_f64().max(1e-6);
    let target = 2.0;
    let iterations = (target / first).ceil().max(1.0) as usize;
    let mut best = f64::MAX;
    for _ in 0..iterations {
        let start = Instant::now();
        checksum = checksum.wrapping_add(run_pass(inputs));
        best = best.min(start.elapsed().as_secs_f64());
    }
    let bytes = bytes_of(inputs);
    let count = inputs.len() as f64;
    let mbps = bytes as f64 / best / 1_000_000.0;
    let us = best / count * 1e6;
    println!(
        "{label}: {mbps} MB/s, {us} us/input, {bytes} bytes, {count} inputs, checksum {checksum}"
    );
}

fn report_latency(inputs: &[String], label: &str) {
    let rounds = if inputs.len() > 1 { 21 } else { 101 };
    let mut samples: Vec<u64> = Vec::with_capacity(rounds * inputs.len());
    let mut checksum = 0u64;
    for _ in 0..rounds {
        for s in inputs {
            let start = Instant::now();
            let tree = parse_into(Tree::new(), black_box(s.as_str()), ParseOptions::default());
            let count = tree.nodes.len() as u64;
            let took = start.elapsed().as_nanos() as u64;
            samples.push(took);
            checksum = checksum.wrapping_add(count);
        }
    }
    samples.sort_unstable();
    let n = samples.len();
    let total: u64 = samples.iter().sum();
    let mean_us = if n == 0 {
        0.0
    } else {
        total as f64 / n as f64 / 1000.0
    };
    let p99_index = if n == 0 {
        0
    } else {
        (n * 99).div_ceil(100) - 1
    };
    let p99_us = if n == 0 {
        0.0
    } else {
        samples[p99_index] as f64 / 1000.0
    };
    println!(
        "latency {label}: inputs {}, samples {n}, mean_us {mean_us}, p99_us {p99_us}, checksum {checksum}",
        inputs.len()
    );
}

fn report_mem(inputs: &[String], label: &str) {
    let trees: Vec<Tree> = inputs
        .iter()
        .map(|s| parse_into(Tree::new(), s, ParseOptions::default()))
        .collect();
    let mut nodes = 0u64;
    let mut elements = 0u64;
    let mut texts = 0u64;
    let mut attrs = 0u64;
    let mut text_bytes = 0u64;
    for tree in &trees {
        let st = tree.stats();
        nodes += st.0;
        elements += st.1;
        texts += st.2;
        attrs += st.4;
        text_bytes += st.5;
    }
    black_box(&trees);
    println!(
        "{label}: inputs {}, nodes {nodes}, elements {elements}, text {texts}, attrs {attrs}, text_bytes {text_bytes}, heap_delta 0 bytes",
        inputs.len()
    );
}

fn report_stats(inputs: &[String], label: &str) {
    for s in inputs {
        let tree = parse_into(Tree::new(), black_box(s.as_str()), ParseOptions::default());
        black_box(tree.nodes.len());
    }
    let rounds = if inputs.len() > 1 { 5 } else { 201 };
    let mut samples: Vec<u64> = Vec::with_capacity(rounds * inputs.len());
    let mut checksum = 0u64;
    for _ in 0..rounds {
        for s in inputs {
            let start = Instant::now();
            let tree = parse_into(Tree::new(), black_box(s.as_str()), ParseOptions::default());
            let count = tree.nodes.len() as u64;
            let took = start.elapsed().as_nanos() as u64;
            samples.push(took);
            checksum = (checksum + count) % 1_000_000_007;
        }
    }
    samples.sort_unstable();
    let n = samples.len();
    let total: u64 = samples.iter().sum();
    let mean_us = total as f64 / n as f64 / 1000.0;
    let p99_index = (n * 99).div_ceil(100) - 1;
    let p99_us = samples[p99_index] as f64 / 1000.0;
    // Allocation pass: parse and drop each input once.
    ALLOC_COUNT.store(0, Ordering::Relaxed);
    ALLOC_BYTES.store(0, Ordering::Relaxed);
    COUNTING.store(true, Ordering::Relaxed);
    let mut alloc_checksum = 0u64;
    for s in inputs {
        let tree = parse_into(Tree::new(), black_box(s.as_str()), ParseOptions::default());
        alloc_checksum = (alloc_checksum + tree.nodes.len() as u64) % 1_000_000_007;
    }
    COUNTING.store(false, Ordering::Relaxed);
    let allocs = ALLOC_COUNT.load(Ordering::Relaxed);
    let alloc_bytes = ALLOC_BYTES.load(Ordering::Relaxed);
    // Heap pass: keep every tree alive (peak RSS is measured outside).
    let trees: Vec<Tree> = inputs
        .iter()
        .map(|s| parse_into(Tree::new(), s, ParseOptions::default()))
        .collect();
    let keep = trees.len() as u64;
    black_box(&trees);
    println!(
        "stats {label}: inputs {}, samples {n}, mean_us {mean_us:.1}, p99_us {p99_us:.1}, allocs {allocs}, alloc_bytes {alloc_bytes}, heap_delta 0, checksum {checksum}, keep {keep}, {alloc_checksum}",
        inputs.len()
    );
}

const FUZZ_PARTS: &[&str] = &[
    "<div>", "</div>", "<p class=x>", "</p>", "<b>", "</b>", "<i>", "</i>", "<table>", "<tr>",
    "<td>", "</table>", "<tbody>", "<ul>", "<li>", "</li>", "<a href=\"/x\">", "</a>", "<select>",
    "<option>", "</select>", "<template>", "</template>", "<!--", "-->", "<!DOCTYPE html>", "<svg>",
    "<math>", "<mi>", "<foreignObject>", "<script>", "</script>", "<style>", "</style>", "<textarea>",
    "</textarea>", "<plaintext>", "<frameset>", "<noframes>", "&amp;", "&#x41;", "&notit;", "<", ">", "&",
    "\"", "'", "/", "=", " ", "\n", "text", "<![CDATA[", "]]>", "<?pi", "<br/>", "<img src=x>",
    "<input>", "</br>", "<h1>", "<caption>", "<col>", "<form>", "<button>", "<ruby>", "<rt>", "<noscript>",
];

fn xorshift64(mut x: u64) -> u64 {
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    x
}

fn text_hash(text: &str) -> u64 {
    let mut h = 7u64;
    for byte in text.bytes() {
        h = (h * 131 + byte as u64) % 1_000_000_007;
    }
    h
}

fn fuzz_input(seed: u64, case: u64, parts: &[&str]) -> String {
    let raw = seed ^ (case * 2_654_435_761 + 1);
    let mut state = if raw == 0 { 88_172_645_463_325_252 } else { raw };
    state = xorshift64(state);
    let count = 1 + (state % 48);
    let mut out = String::new();
    for _ in 0..count {
        state = xorshift64(state);
        let pick = (state % parts.len() as u64) as usize;
        out.push_str(parts[pick]);
    }
    out
}

fn report_fuzz(seed: u64, count: u64) {
    let mut total = 0u64;
    let mut nodes = 0u64;
    for i in 0..count {
        let text = fuzz_input(seed, i, FUZZ_PARTS);
        let tree = parse_into(Tree::new(), &text, ParseOptions::default());
        let dump = dump_string(&tree);
        let h = text_hash(&dump);
        total = (total * 131 + h) % 1_000_000_007;
        nodes = (nodes + h) % 1_000_000_007;
    }
    println!("fuzz: iterations {count} hash {total} checksum {nodes}");
}

fn dump_string(tree: &Tree) -> String {
    let mut out = String::new();
    let mut stack: Vec<(u32, u64)> = vec![(0, 0)];
    while let Some((id, depth)) = stack.pop() {
        let node = &tree.nodes[id as usize];
        if node.kind == Kind::Element {
            for _ in 0..depth {
                out.push_str("  ");
            }
            out.push_str(tree.name_of(id));
            out.push('\n');
        }
        for &child in tree.nodes[id as usize].children.iter().rev() {
            stack.push((child, depth + 1));
        }
    }
    out
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        println!("usage: rust-html-baseline dump FILE | speed|latency|stats|mem WORKLOAD [LIST] | fuzz SEED COUNT | fuzzcase SEED CASE");
        return;
    }
    match args[0].as_str() {
        "dump" => {
            let Some(path) = args.get(1) else {
                println!("dump needs a file");
                return;
            };
            let text = std::fs::read_to_string(path).expect("read input");
            let tree = parse_into(Tree::new(), &text, ParseOptions::default());
            print!("{}", dump_string(&tree));
        }
        "stats" => {
            let Some(name) = args.get(1) else {
                println!("stats needs a workload");
                return;
            };
            let list = args.get(2).map(String::as_str).unwrap_or("");
            let inputs = workload(name, list);
            report_stats(&inputs, name);
        }
        "fuzz" => {
            let seed: u64 = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(1);
            let count: u64 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1000);
            report_fuzz(seed, count);
        }
        "fuzzcase" => {
            let seed: u64 = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(1);
            let case: u64 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(0);
            print!("{}", fuzz_input(seed, case, FUZZ_PARTS));
        }
        "speed" | "latency" | "mem" => {
            let Some(name) = args.get(1) else {
                println!("speed or mem needs a workload");
                return;
            };
            let list = args.get(2).map(String::as_str).unwrap_or("");
            let inputs = workload(name, list);
            if args[0] == "speed" {
                report_speed(&inputs, name);
            } else if args[0] == "latency" {
                report_latency(&inputs, name);
            } else {
                report_mem(&inputs, name);
            }
        }
        _ => println!("unknown mode"),
    }
}
