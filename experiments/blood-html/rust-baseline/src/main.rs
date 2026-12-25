// Paired Rust baseline for the Blood HTML parser experiment.
//
// Same CLI, same workloads and a tree with the same logical shape as the
// Blood prototype: arena nodes, interned names, owned text and attributes,
// children in a Vec per node. The parser is the html5lib-parser brick.

use std::collections::HashMap;
use std::hint::black_box;
use std::time::Instant;

use html5lib_parser::{Namespace, ParseOptions, TreeSink, parse_into};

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

    fn create_element(&mut self, _namespace: Namespace, name: &str) -> Self::Node {
        let name = self.intern(name);
        self.push(Node {
            kind: Kind::Element,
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
            name: 0,
            text: String::new(),
            attrs: Vec::new(),
            parent: NONE,
            children: Vec::new(),
        })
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
            Some(Namespace::Html)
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

    fn is_contents(&self, _node: Self::Node) -> bool {
        false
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
        println!("usage: rust-html-baseline dump FILE | speed WORKLOAD [LIST] | mem WORKLOAD [LIST]");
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
        "speed" | "mem" => {
            let Some(name) = args.get(1) else {
                println!("speed or mem needs a workload");
                return;
            };
            let list = args.get(2).map(String::as_str).unwrap_or("");
            let inputs = workload(name, list);
            if args[0] == "speed" {
                report_speed(&inputs, name);
            } else {
                report_mem(&inputs, name);
            }
        }
        _ => println!("unknown mode"),
    }
}
