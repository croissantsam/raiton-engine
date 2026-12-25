// Measures the C ABI interop cost of the Blood HTML parser.
//
// The Blood parser is linked in-process as a static library built by:
//   blood build html.cabi --emit staticlib -o <dir>/libblood_html.a
// `blood_html_parse` writes a binary event stream into a caller buffer; this
// program replays that stream through `zip_dom::Document`'s `TreeSink` and
// compares the result with the direct Rust parser on the same DOM sink.
//
// Modes:
//   check FILE...                 compare direct DOM and Blood+replay DOM dumps
//   trap                          prove a Blood trap is reported, not fatal
//   bench WORKLOAD [LIST] [N]     workloads: article, adoption, table, nested, corpus

use std::hint::black_box;
use std::time::Instant;

use html5lib_parser::{Namespace as ParserNamespace, ParseOptions, TreeSink, parse_into};
use zip_dom::{Document, NodeId};
use zip_wpt_html_parser::serialize_document;

mod blood_ffi;
use blood_ffi::*;

// Calls the Blood parser into a reusable buffer. Grows the buffer and retries
// when the library reports the bytes it needs.
struct Blood {
    buffer: Vec<u8>,
    calls: u64,
}

impl Blood {
    fn new() -> Self {
        Self {
            buffer: vec![0u8; 64 * 1024],
            calls: 0,
        }
    }

    fn parse(&mut self, input: &str) -> Result<&[u8], String> {
        loop {
            let cap = self.buffer.len();
            let result = blood_ffi::parse(
                input.as_ptr(),
                input.len(),
                self.buffer.as_mut_ptr(),
                cap,
            );
            self.calls += 1;
            let code = trap_code();
            if code != 0 {
                return Err(format!("trap {code}: {}", trap_message()));
            }
            if result < 0 {
                let need = (-result) as usize;
                if need <= cap {
                    return Err(format!("library asked for {need} bytes, buffer has {cap}"));
                }
                self.buffer.resize(need, 0);
                continue;
            }
            let written = result as usize;
            return Ok(&self.buffer[..written]);
        }
    }
}

// --- binary event stream reader ---

struct Reader<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn new(bytes: &'a [u8]) -> Self {
        Self { bytes, pos: 0 }
    }

    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self
            .pos
            .checked_add(n)
            .ok_or_else(|| "length overflow".to_owned())?;
        let slice = self
            .bytes
            .get(self.pos..end)
            .ok_or_else(|| format!("truncated stream at byte {}", self.pos))?;
        self.pos = end;
        Ok(slice)
    }

    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }

    fn u32(&mut self) -> Result<u32, String> {
        let b = self.take(4)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn text(&mut self) -> Result<&'a str, String> {
        let len = self.u32()? as usize;
        let bytes = self.take(len)?;
        std::str::from_utf8(bytes).map_err(|_| "field is not UTF-8".to_owned())
    }
}

fn namespace(code: u8) -> Result<ParserNamespace, String> {
    match code {
        0 => Ok(ParserNamespace::Html),
        1 => Ok(ParserNamespace::Svg),
        2 => Ok(ParserNamespace::MathMl),
        other => Err(format!("unknown namespace code {other}")),
    }
}

fn parent_and_truncate(stack: &mut Vec<NodeId>, root: NodeId, depth: u32) -> Result<NodeId, String> {
    let depth = depth as usize;
    if depth > stack.len() {
        return Err(format!("depth {depth} exceeds open stack of {}", stack.len()));
    }
    stack.truncate(depth);
    Ok(if depth == 0 {
        root
    } else {
        stack[depth - 1]
    })
}

fn attach(document: &mut Document, parent: NodeId, child: NodeId, what: &str) -> Result<(), String> {
    if TreeSink::append_child(document, parent, child) {
        Ok(())
    } else {
        Err(format!("append_child rejected {what}"))
    }
}

fn replay(events: &[u8]) -> Result<Document, String> {
    let mut reader = Reader::new(events);
    if reader.take(2)? != b"BH" {
        return Err("bad stream magic".to_owned());
    }
    let version = reader.u8()?;
    if version != 1 {
        return Err(format!("unknown stream version {version}"));
    }
    let quirks = reader.u8()? != 0;
    let mut document = Document::new();
    TreeSink::set_quirks(&mut document, quirks);
    let root = TreeSink::root(&document);
    let mut stack: Vec<NodeId> = Vec::new();
    loop {
        let tag = reader.u8()?;
        match tag {
            1 => {
                let depth = reader.u32()?;
                let ns = namespace(reader.u8()?)?;
                let name = reader.text()?;
                let attr_count = reader.u32()?;
                let node = TreeSink::create_element(&mut document, ns, name);
                for _ in 0..attr_count {
                    let prefix = reader.text()?;
                    let attr_name = reader.text()?;
                    let value = reader.text()?;
                    let prefix = if prefix.is_empty() { None } else { Some(prefix) };
                    if !TreeSink::set_attribute(&mut document, node, prefix, attr_name, value) {
                        return Err(format!("set_attribute rejected `{attr_name}` on `{name}`"));
                    }
                }
                let parent = parent_and_truncate(&mut stack, root, depth)?;
                attach(&mut document, parent, node, name)?;
                stack.push(node);
            }
            2 => {
                let depth = reader.u32()?;
                let text = reader.text()?;
                let parent = parent_and_truncate(&mut stack, root, depth)?;
                if TreeSink::append_text(&mut document, parent, text).is_none() {
                    return Err("append_text was rejected".to_owned());
                }
            }
            3 => {
                let depth = reader.u32()?;
                let text = reader.text()?;
                let node = TreeSink::create_comment(&mut document, text);
                let parent = parent_and_truncate(&mut stack, root, depth)?;
                attach(&mut document, parent, node, "comment")?;
            }
            4 => {
                let depth = reader.u32()?;
                let name = reader.text()?;
                let public_id = reader.text()?;
                let system_id = reader.text()?;
                let public_id = if public_id.is_empty() { None } else { Some(public_id) };
                let system_id = if system_id.is_empty() { None } else { Some(system_id) };
                let node = TreeSink::create_doctype(&mut document, name, public_id, system_id);
                let parent = parent_and_truncate(&mut stack, root, depth)?;
                attach(&mut document, parent, node, "doctype")?;
            }
            5 => {
                let depth = reader.u32()?;
                let target = reader.text()?;
                let data = reader.text()?;
                let node = TreeSink::create_processing_instruction(&mut document, target, data);
                let parent = parent_and_truncate(&mut stack, root, depth)?;
                attach(&mut document, parent, node, "instruction")?;
            }
            6 => {
                let depth = reader.u32()?;
                let node = TreeSink::create_contents(&mut document);
                let parent = parent_and_truncate(&mut stack, root, depth)?;
                attach(&mut document, parent, node, "contents")?;
                stack.push(node);
            }
            7 => break,
            other => return Err(format!("unknown event {other} at byte {}", reader.pos - 1)),
        }
    }
    if reader.pos != events.len() {
        return Err(format!("trailing bytes: {} unread", events.len() - reader.pos));
    }
    Ok(document)
}

fn direct(input: &str) -> Document {
    parse_into(Document::new(), input, ParseOptions::default())
}

// --- workloads: same text as experiments/blood-html/rust-baseline ---

fn workload_article() -> String {
    let mut html = String::from("<!DOCTYPE html>\n<html><head><meta charset=utf-8>");
    html.push_str("<title>A long article</title></head><body><div class=page>");
    for section in 0..40 {
        html.push_str(&format!("<section id=s{section}><h2>Section {section}</h2><p>"));
        for sentence in 0..12 {
            html.push_str(&format!(
                "Text {sentence} with <a href=\"/p/{section}/{sentence}\">a link</a>, <em>emphasis</em>, <strong>weight</strong> and <code>code</code>. "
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

// --- statistics ---

fn stats(samples: &mut Vec<u64>) -> (f64, f64) {
    samples.sort_unstable();
    let n = samples.len();
    if n == 0 {
        return (0.0, 0.0);
    }
    let total: u64 = samples.iter().sum();
    let mean = total as f64 / n as f64 / 1000.0;
    let p99_index = (n * 99).div_ceil(100) - 1;
    let p99 = samples[p99_index] as f64 / 1000.0;
    (mean, p99)
}

fn bench(inputs: &[String], label: &str, rounds_arg: Option<usize>) {
    let mut blood = Blood::new();
    let mut ffi_samples = Vec::new();
    let mut replay_samples = Vec::new();
    let mut direct_samples = Vec::new();
    let mut input_bytes = 0u64;
    let mut event_bytes = 0u64;
    let mut nodes = 0u64;
    let rounds = rounds_arg.unwrap_or(if inputs.len() > 1 { 5 } else { 201 });

    // Correctness and size pass first. Keep each event stream for the replay
    // timing below, so replay time excludes the FFI call.
    let mut streams: Vec<Vec<u8>> = Vec::with_capacity(inputs.len());
    for text in inputs {
        let direct_dom = direct(text);
        let events = blood.parse(text).expect("Blood parse").to_vec();
        let replayed = replay(&events).expect("replay");
        let a = serialize_document(&direct_dom);
        let b = serialize_document(&replayed);
        if a != b {
            eprintln!("bench {label}: DOM mismatch on one input");
            std::process::exit(1);
        }
        input_bytes += text.len() as u64;
        event_bytes += events.len() as u64;
        nodes += count_nodes(&replayed);
        streams.push(events);
    }
    black_box(inputs.len());

    for _ in 0..rounds {
        for (index, text) in inputs.iter().enumerate() {
            let start = Instant::now();
            let written = {
                let events = blood.parse(text).expect("Blood parse");
                black_box(events.len())
            };
            ffi_samples.push(start.elapsed().as_nanos() as u64);
            black_box(written);

            let start = Instant::now();
            let replayed = replay(black_box(&streams[index])).expect("replay");
            replay_samples.push(start.elapsed().as_nanos() as u64);
            black_box(&replayed);

            let start = Instant::now();
            let dom = direct(black_box(text));
            black_box(&dom);
            direct_samples.push(start.elapsed().as_nanos() as u64);
        }
    }
    let mut ffi_s = ffi_samples.clone();
    let mut replay_s = replay_samples.clone();
    let mut direct_s = direct_samples.clone();
    let (ffi_mean, ffi_p99) = stats(&mut ffi_s);
    let (replay_mean, replay_p99) = stats(&mut replay_s);
    let (direct_mean, direct_p99) = stats(&mut direct_s);
    let total_mean = ffi_mean + replay_mean;
    let ratio = if ffi_mean > 0.0 {
        replay_mean / ffi_mean * 100.0
    } else {
        0.0
    };
    let n = ffi_samples.len();
    println!(
        "bench {label}: inputs {} samples {n} input_bytes {input_bytes} event_bytes {event_bytes} event_ratio {:.2} nodes {nodes}",
        inputs.len(),
        event_bytes as f64 / input_bytes.max(1) as f64
    );
    println!(
        "  blood ffi (parse+stream) mean_us {ffi_mean:.1} p99_us {ffi_p99:.1}"
    );
    println!(
        "  replay into zip-dom sink   mean_us {replay_mean:.1} p99_us {replay_p99:.1}  overhead_vs_ffi {ratio:.1}%"
    );
    println!(
        "  blood total (ffi+replay)   mean_us {total_mean:.1}"
    );
    println!(
        "  rust direct into zip-dom   mean_us {direct_mean:.1} p99_us {direct_p99:.1}  blood_total_vs_direct {:.2}x",
        if direct_mean > 0.0 { total_mean / direct_mean } else { 0.0 }
    );
}

fn count_nodes(document: &Document) -> u64 {
    fn walk(document: &Document, node: NodeId) -> u64 {
        let mut n = 1;
        for child in TreeSink::children(document, node) {
            n += walk(document, child);
        }
        n
    }
    walk(document, TreeSink::root(document))
}

fn run() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        println!(
            "usage: blood-html-interop check FILE... | trap | bench WORKLOAD [LIST] [ROUNDS] | benchall LIST"
        );
        return Ok(());
    }
    match args[0].as_str() {
        "trap" => {
            let result = blood_ffi::trap_probe(std::ptr::null(), 0);
            let code = trap_code();
            println!(
                "trap probe: result {result} trap_code {code} trap_msg {:?}",
                trap_message()
            );
            // Prove the process still works after the trap.
            let mut blood = Blood::new();
            let events = blood.parse("<p>after trap")?;
            println!("after trap: stream {} bytes, replay nodes {}", events.len(), count_nodes(&replay(events)?));
        }
        "check" => {
            let mut blood = Blood::new();
            let mut same = 0u64;
            let mut different = 0u64;
            let mut input_bytes = 0u64;
            let mut event_bytes = 0u64;
            for path in &args[1..] {
                let text = std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
                let a = serialize_document(&direct(&text));
                let events = blood.parse(&text)?;
                let b = serialize_document(&replay(events)?);
                if a == b {
                    same += 1;
                } else {
                    different += 1;
                    eprintln!("check {path}: DIFFERENT");
                }
                input_bytes += text.len() as u64;
                event_bytes += events.len() as u64;
            }
            println!(
                "check: files {} identical {same} different {different} input_bytes {input_bytes} event_bytes {event_bytes} calls {}",
                same + different,
                blood.calls
            );
        }
        "bench" => {
            let Some(name) = args.get(1) else {
                return Err("bench needs a workload".to_owned());
            };
            let list = args.get(2).map(String::as_str).unwrap_or("");
            let rounds = args.get(3).and_then(|s| s.parse().ok());
            let inputs = workload(name, list);
            if inputs.is_empty() {
                return Err(format!("no input for workload {name}"));
            }
            bench(&inputs, name, rounds);
        }
        "benchall" => {
            let list = args.get(1).map(String::as_str).unwrap_or("");
            for name in ["article", "adoption", "table", "nested", "corpus"] {
                let inputs = workload(name, list);
                if inputs.is_empty() {
                    continue;
                }
                bench(&inputs, name, None);
            }
        }
        other => return Err(format!("unknown mode {other}")),
    }
    Ok(())
}

fn main() {
    let entered = blood_ffi::enter();
    if entered != 0 {
        eprintln!("blood_thread_enter failed: {entered}");
        std::process::exit(1);
    }
    if let Err(message) = run() {
        eprintln!("blood-html-interop: {message}");
        maybe_leave();
        std::process::exit(1);
    }
    maybe_leave();
}

fn maybe_leave() {
    blood_ffi::leave();
}
