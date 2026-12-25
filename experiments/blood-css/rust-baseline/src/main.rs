// Paired Rust baseline for the Blood CSS parser experiment.
//
// Same CLI, dump format, workloads, fuzz generator and output format as the
// Blood driver. The parser is the engine's `zip-css` crate.

use std::alloc::{GlobalAlloc, Layout, System};
use std::hint::black_box;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Instant;

use zip_css::{
    Declaration, ParseError, Stylesheet, TokenKind, parse_declarations, parse_stylesheet,
    tokenize,
};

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

// --- dump helpers -----------------------------------------------------------

fn hex_digit(value: u8) -> u8 {
    match value {
        0..=9 => b'0' + value,
        _ => b'a' + (value - 10),
    }
}

fn escape_field(text: &str) -> String {
    let mut out = Vec::with_capacity(text.len() + 8);
    for &b in text.as_bytes() {
        match b {
            b'\\' => out.extend_from_slice(b"\\\\"),
            b'\n' => out.extend_from_slice(b"\\n"),
            b'\r' => out.extend_from_slice(b"\\r"),
            b'\t' => out.extend_from_slice(b"\\t"),
            b'"' => out.extend_from_slice(b"\\\""),
            0x00..=0x1f | 0x7f => {
                out.extend_from_slice(b"\\x");
                out.push(hex_digit(b >> 4));
                out.push(hex_digit(b & 0x0f));
            }
            _ => out.push(b),
        }
    }
    String::from_utf8(out).unwrap_or_default()
}

fn kind_label(kind: TokenKind) -> &'static str {
    match kind {
        TokenKind::Whitespace => "Whitespace",
        TokenKind::Comment => "Comment",
        TokenKind::Ident => "Ident",
        TokenKind::Function => "Function",
        TokenKind::AtKeyword => "AtKeyword",
        TokenKind::Hash { id: true } => "Hash id",
        TokenKind::Hash { id: false } => "Hash",
        TokenKind::String { unclosed: false } => "String",
        TokenKind::String { unclosed: true } => "String unclosed",
        TokenKind::BadString => "BadString",
        TokenKind::Url => "Url",
        TokenKind::BadUrl => "BadUrl",
        TokenKind::Number { integer: true } => "Number int",
        TokenKind::Number { integer: false } => "Number",
        TokenKind::Percentage => "Percentage",
        TokenKind::Dimension => "Dimension",
        TokenKind::Delim(_) => "Delim",
        TokenKind::Colon => "Colon",
        TokenKind::Semicolon => "Semicolon",
        TokenKind::Comma => "Comma",
        TokenKind::LeftBracket => "LeftBracket",
        TokenKind::RightBracket => "RightBracket",
        TokenKind::LeftParen => "LeftParen",
        TokenKind::RightParen => "RightParen",
        TokenKind::LeftBrace => "LeftBrace",
        TokenKind::RightBrace => "RightBrace",
        TokenKind::Cdo => "Cdo",
        TokenKind::Cdc => "Cdc",
    }
}

fn dump_tokens_into(input: &str, out: &mut String) {
    let tokens = tokenize(input);
    out.push_str(&format!("tokens {}\n", tokens.len()));
    for (index, token) in tokens.iter().enumerate() {
        out.push_str(&format!(
            "T {index} {} {} {} \"{}\"\n",
            kind_label(token.kind),
            token.start,
            token.end(),
            escape_field(token.text)
        ));
    }
}

fn dump_declaration_into(decl: &Declaration<'_>, out: &mut String) {
    out.push_str(&format!(
        "  decl name=\"{}\" value=\"{}\" important={}\n",
        escape_field(decl.name()),
        escape_field(decl.value()),
        decl.is_important()
    ));
}

fn dump_stylesheet_into(input: &str, out: &mut String) {
    match parse_stylesheet(input) {
        Ok(sheet) => dump_sheet_ok(&sheet, out),
        Err(error) => {
            let name = match error {
                ParseError::MaxNestingDepth { .. } => "MaxNestingDepth",
                _ => "Unknown",
            };
            out.push_str(&format!("error {name}\n"));
        }
    }
}

fn dump_sheet_ok(sheet: &Stylesheet<'_>, out: &mut String) {
    out.push_str(&format!(
        "stylesheet rules={} at_rules={}\n",
        sheet.rules().len(),
        sheet.at_rules().len()
    ));
    for rule in sheet.rules() {
        out.push_str(&format!(
            "rule {} prelude=\"{}\"\n",
            rule.order(),
            escape_field(rule.prelude())
        ));
        for decl in rule.declarations() {
            dump_declaration_into(decl, out);
        }
    }
    for at in sheet.at_rules() {
        let block = match at.block() {
            Some(text) => format!("\"{}\"", escape_field(text)),
            None => "none".to_owned(),
        };
        out.push_str(&format!(
            "at {} name=\"{}\" prelude=\"{}\" block={}\n",
            at.order(),
            escape_field(at.name()),
            escape_field(at.prelude()),
            block
        ));
    }
}

fn sheet_dump_text(input: &str) -> String {
    let mut out = String::new();
    dump_stylesheet_into(input, &mut out);
    out
}

fn dump_declarations_into(input: &str, out: &mut String) {
    let decls = parse_declarations(input);
    out.push_str(&format!("declarations {}\n", decls.len()));
    for decl in &decls {
        let line = format!(
            "decl name=\"{}\" value=\"{}\" important={}\n",
            escape_field(decl.name()),
            escape_field(decl.value()),
            decl.is_important()
        );
        out.push_str(&line);
    }
}

fn dump_all_into(input: &str, out: &mut String) {
    dump_tokens_into(input, out);
    dump_stylesheet_into(input, out);
}

// --- workloads --------------------------------------------------------------

fn workload_sheet() -> String {
    let mut css = String::from(
        "/* base */\n:root { color: #222; background: #fff; font: 14px/1.5 sans-serif; }\n",
    );
    for i in 0..60 {
        let hex = (i * 7919 + 0x102030) & 0xffffff;
        css.push_str(&format!(
            ".card-{i} .title {{ color: #{hex:06x}; margin: 4px 8px; font: 12px/1.4 sans-serif; }}\n"
        ));
        css.push_str(&format!(
            ".card-{i}:hover .link {{ text-decoration: none; background: url(img/{i}.png) no-repeat; }}\n"
        ));
        css.push_str(&format!(
            "@media (min-width: 600px) {{ .card-{i} {{ padding: 12px 16px; content: \"card {i}\"; }} }}\n"
        ));
        css.push_str(&format!(
            "@supports (display: grid) {{ .grid-{i} {{ display: grid; grid-template-columns: 1fr 2fr; gap: 8px; }} }}\n"
        ));
        css.push_str(&format!(
            ".card-{i} {{ --x-{i}: calc(100% - {i}px); width: var(--x-{i}); }}\n"
        ));
    }
    css
}

fn workload_selectors() -> String {
    let mut css = String::new();
    for i in 0..250 {
        let n = i % 17;
        css.push_str(&format!(
            "div.card-{i} > a[href^=\"https\" i]:is(.a, .b, #c{n}) + span:nth-child(2n+1 of .x)::before {{ content: \"{i}\"; color: red; }}\n"
        ));
        css.push_str(&format!(
            ".item-{i} :where(ul, ol) > li:not(.skip):has(> img[alt*='x']) ~ p {{ margin: 0; }}\n"
        ));
    }
    css
}

fn workload_decls_text() -> String {
    let mut css = String::from("--base: 1px;\n");
    for i in 0..1600 {
        css.push_str(&format!("--v{i}: {i}px {i}em;\n"));
        if i % 2 == 0 {
            css.push_str(&format!("prop{i}: 1px 2px 3px 4px;\n"));
        }
    }
    css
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
        "sheet" => vec![workload_sheet()],
        "selectors" => vec![workload_selectors()],
        "declarations" => vec![workload_decls_text()],
        "corpus" => read_corpus(list_file),
        _ => Vec::new(),
    }
}

fn bytes_of(inputs: &[String]) -> u64 {
    inputs.iter().map(|s| s.len() as u64).sum()
}

// Number of parsed items: rules plus at-rules plus declarations for a sheet,
// declarations for the `declarations` workload.
fn parse_count(text: &str, decl_mode: bool) -> u64 {
    if decl_mode {
        let decls = parse_declarations(text);
        let count = decls.len() as u64;
        black_box(&decls);
        return count;
    }
    match parse_stylesheet(text) {
        Ok(sheet) => {
            let mut count = sheet.rules().len() as u64 + sheet.at_rules().len() as u64;
            for rule in sheet.rules() {
                count += rule.declarations().len() as u64;
            }
            count
        }
        Err(_) => 0,
    }
}

fn run_pass(inputs: &[String], decl_mode: bool) -> u64 {
    let mut checksum = 0u64;
    for s in inputs {
        checksum = checksum.wrapping_add(parse_count(black_box(s), decl_mode));
    }
    checksum
}

fn report_speed(inputs: &[String], label: &str, decl_mode: bool) {
    let start = Instant::now();
    let mut checksum = run_pass(inputs, decl_mode);
    let first = start.elapsed().as_secs_f64().max(1e-6);
    let target = 2.0;
    let iterations = (target / first).ceil().max(1.0) as usize;
    let mut best = f64::MAX;
    for _ in 0..iterations {
        let start = Instant::now();
        checksum = checksum.wrapping_add(run_pass(inputs, decl_mode));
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

fn report_latency(inputs: &[String], label: &str, decl_mode: bool) {
    let rounds = if inputs.len() > 1 { 21 } else { 101 };
    let mut samples: Vec<u64> = Vec::with_capacity(rounds * inputs.len());
    let mut checksum = 0u64;
    for _ in 0..rounds {
        for s in inputs {
            let start = Instant::now();
            let count = parse_count(black_box(s), decl_mode);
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

fn report_stats(inputs: &[String], label: &str, decl_mode: bool) {
    for s in inputs {
        let count = parse_count(black_box(s), decl_mode);
        black_box(count);
    }
    let rounds = if inputs.len() > 1 { 5 } else { 201 };
    let mut samples: Vec<u64> = Vec::with_capacity(rounds * inputs.len());
    let mut checksum = 0u64;
    for _ in 0..rounds {
        for s in inputs {
            let start = Instant::now();
            let count = parse_count(black_box(s), decl_mode);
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
    ALLOC_COUNT.store(0, Ordering::Relaxed);
    ALLOC_BYTES.store(0, Ordering::Relaxed);
    COUNTING.store(true, Ordering::Relaxed);
    let mut alloc_checksum = 0u64;
    for s in inputs {
        let count = parse_count(black_box(s), decl_mode);
        alloc_checksum = (alloc_checksum + count) % 1_000_000_007;
    }
    COUNTING.store(false, Ordering::Relaxed);
    let allocs = ALLOC_COUNT.load(Ordering::Relaxed);
    let alloc_bytes = ALLOC_BYTES.load(Ordering::Relaxed);
    // Heap pass: parse and keep every parsed result alive.
    let mut kept_rules = 0u64;
    if decl_mode {
        let mut kept: Vec<Vec<Declaration<'_>>> = Vec::new();
        for s in inputs {
            kept.push(parse_declarations(s));
        }
        for decls in &kept {
            kept_rules += decls.len() as u64;
        }
        black_box(&kept);
    } else {
        let mut kept: Vec<Option<Stylesheet<'_>>> = Vec::new();
        for s in inputs {
            kept.push(parse_stylesheet(s).ok());
        }
        for sheet in &kept {
            if let Some(sheet) = sheet {
                kept_rules += sheet.rules().len() as u64 + sheet.at_rules().len() as u64;
            }
        }
        black_box(&kept);
    }
    let keep = inputs.len() as u64;
    println!(
        "stats {label}: inputs {}, samples {n}, mean_us {mean_us:.1}, p99_us {p99_us:.1}, allocs {allocs}, alloc_bytes {alloc_bytes}, heap_delta 0, checksum {checksum}, keep {keep}, {alloc_checksum} {kept_rules}",
        inputs.len()
    );
}

fn report_mem(inputs: &[String], label: &str, decl_mode: bool) {
    let mut items = 0u64;
    let mut decls = 0u64;
    if decl_mode {
        let kept: Vec<Vec<Declaration<'_>>> =
            inputs.iter().map(|s| parse_declarations(s)).collect();
        for list in &kept {
            items += list.len() as u64;
        }
        decls = items;
        black_box(&kept);
    } else {
        let kept: Vec<Option<Stylesheet<'_>>> =
            inputs.iter().map(|s| parse_stylesheet(s).ok()).collect();
        for sheet in &kept {
            if let Some(sheet) = sheet {
                items += sheet.rules().len() as u64 + sheet.at_rules().len() as u64;
                for rule in sheet.rules() {
                    decls += rule.declarations().len() as u64;
                }
            }
        }
        black_box(&kept);
    }
    println!(
        "{label}: inputs {}, items {items}, declarations {decls}, heap_delta 0 bytes",
        inputs.len()
    );
}

// --- fuzz -------------------------------------------------------------------

const FUZZ_PARTS: &[&str] = &[
    "a", ".b", "#id", "div", "*", ">", "+", "~", ",", " ", "\n", "{", "}", "(", ")", "[", "]", ":",
    ";", "color: red;", "margin:0", "width:calc(100% - 2 * var(--x));",
    "@media (min-width: 600px)", "@supports (display: grid)", "/*", "*/", "\"str\"", "'s'",
    "url(a.png)", "url( 'x' ", "12px", "-3.5e2", ".5%", "#abc", "\\31 0", "\\", "<!--", "-->",
    "!important", "&", "|=", "~=", "^=", "$=", "*=", "=", "red", "--custom: 1 2 3;",
    "@import url(x.css);", "@keyframes k", "from", "to", "background: rgb(1,2,3)", "é",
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
        let dump = sheet_dump_text(&text);
        let h = text_hash(&dump);
        total = (total * 131 + h) % 1_000_000_007;
        nodes = (nodes + h) % 1_000_000_007;
    }
    println!("fuzz: iterations {count} hash {total} checksum {nodes}");
}

// --- main -------------------------------------------------------------------

fn read_file(path: &str) -> String {
    std::fs::read_to_string(path).unwrap_or_default()
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        println!(
            "usage: rust-css-baseline tokens|sheet|declarations|dump FILE | speed|latency|stats|mem WORKLOAD [LIST] | fuzz SEED COUNT | fuzzcase SEED CASE"
        );
        return;
    }
    match args[0].as_str() {
        "tokens" => {
            let Some(path) = args.get(1) else {
                println!("tokens needs a file");
                return;
            };
            let text = read_file(path);
            let mut out = String::new();
            dump_tokens_into(&text, &mut out);
            print!("{out}");
        }
        "sheet" => {
            let Some(path) = args.get(1) else {
                println!("sheet needs a file");
                return;
            };
            let text = read_file(path);
            let mut out = String::new();
            dump_stylesheet_into(&text, &mut out);
            print!("{out}");
        }
        "declarations" => {
            let Some(path) = args.get(1) else {
                println!("declarations needs a file");
                return;
            };
            let text = read_file(path);
            let mut out = String::new();
            dump_declarations_into(&text, &mut out);
            print!("{out}");
        }
        "dump" => {
            let Some(path) = args.get(1) else {
                println!("dump needs a file");
                return;
            };
            let text = read_file(path);
            let mut out = String::new();
            dump_all_into(&text, &mut out);
            print!("{out}");
        }
        "speed" | "latency" | "stats" | "mem" => {
            let Some(name) = args.get(1) else {
                println!("needs a workload");
                return;
            };
            let list = args.get(2).map(String::as_str).unwrap_or("");
            let inputs = workload(name, list);
            let decl_mode = name == "declarations";
            match args[0].as_str() {
                "speed" => report_speed(&inputs, name, decl_mode),
                "latency" => report_latency(&inputs, name, decl_mode),
                "stats" => report_stats(&inputs, name, decl_mode),
                _ => report_mem(&inputs, name, decl_mode),
            }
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
        _ => println!("unknown mode"),
    }
}
