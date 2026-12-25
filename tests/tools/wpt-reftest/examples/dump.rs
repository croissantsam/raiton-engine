//! Temporary geometry dump for reftests.
use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use zip_engine::{Page, RgbaImage, ViewportSize};

fn inline(suite: &Path, html: &str, page: &str) -> String {
    let base = Path::new(page)
        .parent()
        .map_or_else(|| suite.to_path_buf(), |d| suite.join(d));
    let mut out = String::new();
    let mut pos = 0;
    while let Some(offset) = html[pos..].find("<link") {
        let at = pos + offset;
        out.push_str(&html[pos..at]);
        let Some(end) = html[at..].find('>').map(|i| at + i + 1) else {
            out.push_str(&html[at..]);
            return strip_fonts(&out);
        };
        let tag = &html[at..end];
        let href = tag
            .split("href=")
            .nth(1)
            .and_then(|r| r.split(['"', '\'']).nth(1))
            .unwrap_or("");
        let is_css = tag.to_ascii_lowercase().contains("stylesheet");
        if is_css {
            let path = if let Some(abs) = href.strip_prefix('/') {
                suite.join(abs)
            } else {
                base.join(href)
            };
            if let Ok(css) = fs::read_to_string(&path) {
                out.push_str("<style>");
                out.push_str(&strip_fonts(&css));
                out.push_str("</style>");
                pos = end;
                continue;
            }
        }
        out.push_str(tag);
        pos = end;
    }
    out.push_str(&html[pos..]);
    strip_fonts(&out)
}

fn strip_fonts(css: &str) -> String {
    let mut out = String::new();
    let mut pos = 0;
    while let Some(offset) = css[pos..].to_ascii_lowercase().find("@font-face") {
        let at = pos + offset;
        out.push_str(&css[pos..at]);
        let rest = &css[at..];
        let end = rest.find('}').map_or(rest.len(), |i| i + 1);
        pos = at + end;
    }
    out.push_str(&css[pos..]);
    out
}

fn summary(name: &str, image: &RgbaImage) {
    let mut colors: BTreeMap<[u8; 4], (usize, u32, u32, u32, u32)> = BTreeMap::new();
    for y in 0..image.height() {
        for x in 0..image.width() {
            let p = image.pixel(x, y).unwrap();
            if p == [255, 255, 255, 255] {
                continue;
            }
            let e = colors.entry(p).or_insert((0, x, y, x, y));
            e.0 += 1;
            e.1 = e.1.min(x);
            e.2 = e.2.min(y);
            e.3 = e.3.max(x);
            e.4 = e.4.max(y);
        }
    }
    println!("== {name} ==");
    for (color, (count, x0, y0, x1, y1)) in &colors {
        println!("  {:?}: {count} px bbox=({x0},{y0})-({x1},{y1})", color);
    }
    for color in [
        [0, 128, 128, 255],
        [0, 255, 0, 255],
        [0, 128, 0, 255],
        [255, 0, 0, 255],
        [255, 255, 0, 255],
        [0, 0, 255, 255],
    ] {
        if !colors.contains_key(&color) {
            continue;
        }
        let mut seen = vec![false; (image.width() * image.height()) as usize];
        let mut comps = Vec::new();
        for y in 0..image.height() {
            for x in 0..image.width() {
                let i = (y * image.width() + x) as usize;
                if seen[i] || image.pixel(x, y) != Some(color) {
                    continue;
                }
                let mut stack = vec![(x, y)];
                seen[i] = true;
                let mut n = 0usize;
                let mut x0 = x;
                let mut y0 = y;
                let mut x1 = x;
                let mut y1 = y;
                while let Some((cx, cy)) = stack.pop() {
                    n += 1;
                    x0 = x0.min(cx);
                    y0 = y0.min(cy);
                    x1 = x1.max(cx);
                    y1 = y1.max(cy);
                    for (dx, dy) in [(1i32, 0i32), (-1, 0), (0, 1), (0, -1)] {
                        let nx = cx as i32 + dx;
                        let ny = cy as i32 + dy;
                        if nx < 0
                            || ny < 0
                            || nx >= image.width() as i32
                            || ny >= image.height() as i32
                        {
                            continue;
                        }
                        let ni = (ny as u32 * image.width() + nx as u32) as usize;
                        if !seen[ni] && image.pixel(nx as u32, ny as u32) == Some(color) {
                            seen[ni] = true;
                            stack.push((nx as u32, ny as u32));
                        }
                    }
                }
                if n > 10 {
                    comps.push((x0, y0, x1, y1, n));
                }
            }
        }
        comps.sort();
        println!("  components {color:?}: {comps:?}");
    }
}

fn render(suite: &Path, html: &str, page_path: &str, viewport: ViewportSize) -> RgbaImage {
    let mut page = Page::from_html(html, viewport);
    let suite_owned = suite.to_path_buf();
    let page_owned = page_path.to_owned();
    page.set_resource_loader(Some(Box::new(move |url| {
        let base = Path::new(&page_owned)
            .parent()
            .map_or_else(|| suite_owned.clone(), |d| suite_owned.join(d));
        let tail = url.split(['?', '#']).next().unwrap_or(url);
        let path = if let Some(abs) = tail.strip_prefix('/') {
            suite_owned.join(abs)
        } else {
            base.join(tail)
        };
        fs::read(path).ok()
    })));
    if let Ok(font) = fs::read(suite.join("fonts/Lato-Medium.ttf")) {
        page.set_default_font(&font);
    }
    page.render().unwrap()
}

fn write_ppm(path: &str, image: &RgbaImage) {
    let mut out = format!("P6\n{} {}\n255\n", image.width(), image.height()).into_bytes();
    for y in 0..image.height() {
        for x in 0..image.width() {
            let p = image.pixel(x, y).unwrap();
            out.extend_from_slice(&p[..3]);
        }
    }
    fs::write(path, out).unwrap();
}

fn main() {
    let suite = PathBuf::from("tests/wpt");
    let path = env::args().nth(1).expect("case path under tests/wpt");
    let text = fs::read_to_string(suite.join(&path)).unwrap();
    let rewritten = inline(&suite, &text, &path);
    let viewport = ViewportSize::new(800, 600);
    let test = render(&suite, &rewritten, &path, viewport);
    write_ppm("/tmp/dump-test.ppm", &test);
    summary("test", &test);
    let bounds: Vec<u32> = env::args().skip(2).filter_map(|a| a.parse().ok()).collect();
    let show = |name: &str, image: &RgbaImage| {
        if bounds.len() == 4 {
            println!("-- ascii {name} --");
            for y in bounds[1]..bounds[3].min(image.height()) {
                let mut line = String::new();
                for x in bounds[0]..bounds[2].min(image.width()) {
                    let p = image.pixel(x, y).unwrap();
                    let ch = match p {
                        [255, 255, 255, 255] => ' ',
                        [0, 0, 0, 255] => '#',
                        [0, 128, 128, 255] => 'T',
                        [0, 128, 0, 255] | [0, 255, 0, 255] => 'G',
                        [0, 0, 255, 255] => 'B',
                        [128, 0, 128, 255] => 'P',
                        [255, 165, 0, 255] => 'O',
                        [255, 0, 0, 255] => 'R',
                        [128, 128, 128, 255] => '.',
                        [255, 255, 0, 255] => 'Y',
                        _ => '?',
                    };
                    line.push(ch);
                }
                println!("{y:3} {line}");
            }
        }
    };
    show("test", &test);
    let mut href = None;
    let mut pos = 0;
    while let Some(offset) = text[pos..].find("<link") {
        let at = pos + offset;
        let end = text[at..].find('>').map_or(text.len(), |i| at + i + 1);
        let tag = &text[at..end];
        if tag.to_ascii_lowercase().contains("rel=\"match\"") {
            href = tag
                .split("href=")
                .nth(1)
                .and_then(|r| r.split(['"', '\'']).nth(1))
                .map(str::to_owned);
            break;
        }
        pos = end;
    }
    {
        if let Some(href) = href {
            let base = Path::new(&path).parent().unwrap();
            let ref_path = if let Some(abs) = href.strip_prefix('/') {
                abs.to_string()
            } else {
                base.join(href).to_string_lossy().into_owned()
            };
            let ref_path = ref_path.replace("/./", "/");
            if let Ok(ref_text) = fs::read_to_string(suite.join(&ref_path)) {
                let rewritten = inline(&suite, &ref_text, &ref_path);
                let image = render(&suite, &rewritten, &ref_path, viewport);
                write_ppm("/tmp/dump-ref.ppm", &image);
                summary("ref", &image);
                show("ref", &image);
                let mut first = None;
                let mut count = 0;
                for y in 0..test.height() {
                    for x in 0..test.width() {
                        if test.pixel(x, y) != image.pixel(x, y) {
                            if first.is_none() {
                                first = Some((x, y, test.pixel(x, y), image.pixel(x, y)));
                            }
                            count += 1;
                        }
                    }
                }
                println!("diff: {count} px first={first:?}");
            }
        }
    }
}
