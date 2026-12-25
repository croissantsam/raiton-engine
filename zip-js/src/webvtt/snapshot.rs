//! Snapshot of the active WebVTT cues for rendering.
//!
//! The layout and paint crates see only the document, not the JavaScript
//! text-track objects. Before a realm closes, this module reads the active
//! cues of each showing track and the track's `STYLE` blocks, and gives them
//! to the host as plain values. The host decorates a private copy of the
//! document with cue boxes for the next render.

use v8::PinScope;

/// One numeric cue setting: `auto`, or a number that counts lines or percent.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum WebVttNumber {
    /// The `auto` value.
    #[default]
    Auto,
    /// A finite number.
    Number(f64),
}

/// The rendering settings of one WebVTT region.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WebVttRegionData {
    /// Region identifier.
    pub id: String,
    /// Width in percent of the video viewport.
    pub width: f64,
    /// Number of lines.
    pub lines: f64,
    /// Region anchor X in percent.
    pub region_anchor_x: f64,
    /// Region anchor Y in percent.
    pub region_anchor_y: f64,
    /// Viewport anchor X in percent.
    pub viewport_anchor_x: f64,
    /// Viewport anchor Y in percent.
    pub viewport_anchor_y: f64,
    /// Scroll mode (`""`, `"up"` or `"none"`).
    pub scroll: String,
}

/// One node of the cue text tree built by `getCueAsHTML`.
#[derive(Clone, Debug, PartialEq)]
pub enum WebVttNodeKind {
    /// An element, with its tag, classes, voice title and language.
    Element {
        /// Lowercase tag name.
        tag: String,
        /// Space-separated classes.
        classes: String,
        /// Voice title, when the element is a `v` span.
        title: String,
        /// Language, when the element is a `lang` span.
        lang: String,
    },
    /// A text node.
    Text(String),
}

/// One node of the cue text tree with its depth below the fragment.
#[derive(Clone, Debug, PartialEq)]
pub struct WebVttNode {
    /// Depth from the fragment, zero for its direct children.
    pub depth: usize,
    /// Element or text.
    pub kind: WebVttNodeKind,
}

/// One active cue with its display settings and text tree.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WebVttCue {
    /// Raw DOM node identifier of the owning `video` element.
    pub video: u32,
    /// Track index in the media element's `textTracks` list.
    pub track: usize,
    /// Start time in seconds.
    pub start: f64,
    /// End time in seconds.
    pub end: f64,
    /// Preferred writing direction (`""`, `"rl"` or `"lr"`).
    pub vertical: String,
    /// Whether line snapping is enabled.
    pub snap_to_lines: bool,
    /// Line setting.
    pub line: WebVttNumber,
    /// Line alignment (`"start"`, `"center"` or `"end"`).
    pub line_align: String,
    /// Position setting.
    pub position: WebVttNumber,
    /// Position alignment (`"auto"`, `"line-left"`, `"center"`, `"line-right"`).
    pub position_align: String,
    /// Size in percent.
    pub size: f64,
    /// Text alignment (`"start"`, `"center"`, `"end"`, `"left"`, `"right"`).
    pub align: String,
    /// The attached region, when there is one.
    pub region: Option<WebVttRegionData>,
    /// Cue identifier.
    pub id: String,
    /// The cue text tree.
    pub nodes: Vec<WebVttNode>,
}

/// One `STYLE` block of a track.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WebVttTrackStyle {
    /// Raw DOM node identifier of the owning `video` element.
    pub video: u32,
    /// Track index in the media element's `textTracks` list.
    pub track: usize,
    /// CSS text of the block.
    pub css: String,
}

/// All active cues and track style blocks of a document.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WebVttSnapshot {
    /// Active cues of showing tracks, in video and track order.
    pub cues: Vec<WebVttCue>,
    /// `STYLE` blocks collected from tracks.
    pub styles: Vec<WebVttTrackStyle>,
}

fn parse_number(text: &str) -> WebVttNumber {
    if text == "auto" || text.is_empty() {
        WebVttNumber::Auto
    } else {
        text.parse::<f64>()
            .map(WebVttNumber::Number)
            .unwrap_or(WebVttNumber::Auto)
    }
}

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).ok();
            if let Some(byte) = hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Runs the snapshot script and decodes its lines into typed values.
pub(crate) fn snapshot(scope: &mut PinScope<'_, '_>) -> WebVttSnapshot {
    const SCRIPT: &str = r#"(function () {
  'use strict';
  var doc = globalThis.document;
  if (!doc || typeof doc.getElementsByTagName !== 'function') return '';
  var videos = doc.getElementsByTagName('video');
  if (!videos || !videos.length) return '';
  var out = [];
  var cueIndex = 0;
  function enc(value) {
    return encodeURIComponent(value === null || value === undefined ? '' : String(value));
  }
  function collect(cue, depth, node, nodes) {
    if (!node) return;
    var type = node.nodeType;
    if (type === 3 || type === 4) {
      var text = node.nodeValue;
      if (typeof text !== 'string') text = node.textContent;
      if (typeof text !== 'string') text = '';
      nodes.push('N\t' + cue + '\t' + depth + '\tT\t' + enc(text) + '\t\t\t');
      return;
    }
    if (type === 1) {
      var name = node.localName || String(node.nodeName || '').toLowerCase();
      var get = typeof node.getAttribute === 'function'
        ? function (key) { return node.getAttribute(key); }
        : function () { return null; };
      nodes.push(
        'N\t' + cue + '\t' + depth + '\tE\t' + enc(name) +
          '\t' + enc(get('class')) +
          '\t' + enc(get('title')) +
          '\t' + enc(get('lang'))
      );
      var children = node.childNodes;
      if (children) {
        for (var i = 0; i < children.length; i += 1) {
          collect(cue, depth + 1, children[i], nodes);
        }
      }
      return;
    }
    if (type === 7) {
      var data = node.data || node.nodeValue || '';
      nodes.push('N\t' + cue + '\t' + depth + '\tP\t' + enc(data) + '\t\t\t');
    }
  }
  for (var v = 0; v < videos.length; v += 1) {
    var video = videos[v];
    if (!video || typeof video.__node !== 'number') continue;
    var list = null;
    try { list = video.textTracks; } catch (error) { list = null; }
    if (!list) continue;
    for (var t = 0; t < list.length; t += 1) {
      var track = list[t];
      if (!track || track.__zipMode !== 'showing') continue;
      var styles = track.__zipStyles || [];
      for (var s = 0; s < styles.length; s += 1) {
        out.push('STYLE\t' + video.__node + '\t' + t + '\t' + enc(styles[s]));
      }
      var active = null;
      try { active = track.activeCues; } catch (error) { active = null; }
      if (!active) continue;
      for (var c = 0; c < active.length; c += 1) {
        var cue = active[c];
        if (!cue) continue;
        var region = cue.__zipRegion || null;
        var index = cueIndex;
        cueIndex += 1;
        out.push(
          'CUE\t' + video.__node + '\t' + t +
            '\t' + cue.__zipStartTime + '\t' + cue.__zipEndTime +
            '\t' + enc(cue.__zipVertical) +
            '\t' + (cue.__zipSnapToLines ? '1' : '0') +
            '\t' + enc(cue.__zipLine) +
            '\t' + enc(cue.__zipLineAlign) +
            '\t' + enc(cue.__zipPosition) +
            '\t' + enc(cue.__zipPositionAlign) +
            '\t' + cue.__zipSize +
            '\t' + enc(cue.__zipAlign) +
            '\t' + (region ? '1' : '0') +
            '\t' + (region ? region.__zipWidth : 100) +
            '\t' + (region ? region.__zipLines : 3) +
            '\t' + (region ? region.__zipRegionAnchorX : 0) +
            '\t' + (region ? region.__zipRegionAnchorY : 100) +
            '\t' + (region ? region.__zipViewportAnchorX : 0) +
            '\t' + (region ? region.__zipViewportAnchorY : 100) +
            '\t' + enc(region ? region.__zipId : '') +
            '\t' + enc(region ? region.__zipScroll : '') +
            '\t' + enc(cue.__zipId || '')
        );
        var nodes = [];
        try {
          var fragment = typeof cue.getCueAsHTML === 'function' ? cue.getCueAsHTML() : null;
          if (fragment && fragment.childNodes) {
            for (var n = 0; n < fragment.childNodes.length; n += 1) {
              collect(index, 0, fragment.childNodes[n], nodes);
            }
          }
        } catch (error) {}
        for (var k = 0; k < nodes.length; k += 1) out.push(nodes[k]);
      }
    }
  }
  return out.join('\n');
})"#;
    let Some(text) = crate::js_modules::run_with_host_result(scope, SCRIPT) else {
        return WebVttSnapshot::default();
    };
    let mut snapshot = WebVttSnapshot::default();
    for line in text.lines() {
        let fields: Vec<&str> = line.split('\t').collect();
        match fields.first().copied() {
            Some("STYLE") if fields.len() >= 4 => {
                let (Ok(video), Ok(track)) = (fields[1].parse::<u32>(), fields[2].parse::<usize>())
                else {
                    continue;
                };
                snapshot.styles.push(WebVttTrackStyle {
                    video,
                    track,
                    css: decode(fields[3]),
                });
            }
            Some("CUE") if fields.len() >= 23 => {
                let (Ok(video), Ok(track)) = (fields[1].parse::<u32>(), fields[2].parse::<usize>())
                else {
                    continue;
                };
                let region = if fields[13] == "1" {
                    Some(WebVttRegionData {
                        id: decode(fields[20]),
                        width: fields[14].parse().unwrap_or(100.0),
                        lines: fields[15].parse().unwrap_or(3.0),
                        region_anchor_x: fields[16].parse().unwrap_or(0.0),
                        region_anchor_y: fields[17].parse().unwrap_or(100.0),
                        viewport_anchor_x: fields[18].parse().unwrap_or(0.0),
                        viewport_anchor_y: fields[19].parse().unwrap_or(100.0),
                        scroll: decode(fields[21]),
                    })
                } else {
                    None
                };
                snapshot.cues.push(WebVttCue {
                    video,
                    track,
                    start: fields[3].parse().unwrap_or(0.0),
                    end: fields[4].parse().unwrap_or(0.0),
                    vertical: decode(fields[5]),
                    snap_to_lines: fields[6] == "1",
                    line: parse_number(&decode(fields[7])),
                    line_align: decode(fields[8]),
                    position: parse_number(&decode(fields[9])),
                    position_align: decode(fields[10]),
                    size: fields[11].parse().unwrap_or(100.0),
                    align: decode(fields[12]),
                    region,
                    id: decode(fields[22]),
                    nodes: Vec::new(),
                });
            }
            Some("N") if fields.len() >= 5 => {
                let (Ok(cue), Ok(depth)) = (fields[1].parse::<usize>(), fields[2].parse::<usize>())
                else {
                    continue;
                };
                let Some(entry) = snapshot.cues.get_mut(cue) else {
                    continue;
                };
                let kind = match fields[3] {
                    "T" => WebVttNodeKind::Text(decode(fields[4])),
                    "E" => WebVttNodeKind::Element {
                        tag: decode(fields[4]),
                        classes: decode(fields.get(5).copied().unwrap_or("")),
                        title: decode(fields.get(6).copied().unwrap_or("")),
                        lang: decode(fields.get(7).copied().unwrap_or("")),
                    },
                    _ => continue,
                };
                entry.nodes.push(WebVttNode { depth, kind });
            }
            _ => {}
        }
    }
    snapshot
}
