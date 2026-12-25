// Snapshot of the active WebVTT cues for rendering.
//
// The layout and paint crates see only the document, not the JavaScript
// text-track objects. The host function installed here reads the active cues
// of each showing track and the track's `STYLE` blocks as text lines; the
// Rust bridge in `src/webvtt/snapshot.rs` decodes them.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface TreeNode {
    nodeType?: number;
    nodeValue?: unknown;
    textContent?: unknown;
    localName?: unknown;
    nodeName?: unknown;
    getAttribute?: (name: string) => unknown;
    childNodes?: ArrayLike<TreeNode> | null;
    data?: unknown;
    __node?: unknown;
  }
  interface Region {
    __zipWidth?: unknown;
    __zipLines?: unknown;
    __zipRegionAnchorX?: unknown;
    __zipRegionAnchorY?: unknown;
    __zipViewportAnchorX?: unknown;
    __zipViewportAnchorY?: unknown;
    __zipId?: unknown;
    __zipScroll?: unknown;
  }
  interface Cue {
    __zipRegion?: Region | null;
    __zipStartTime?: unknown;
    __zipEndTime?: unknown;
    __zipVertical?: unknown;
    __zipSnapToLines?: unknown;
    __zipLine?: unknown;
    __zipLineAlign?: unknown;
    __zipPosition?: unknown;
    __zipPositionAlign?: unknown;
    __zipSize?: unknown;
    __zipAlign?: unknown;
    __zipId?: unknown;
    getCueAsHTML?: () => TreeNode | null;
  }
  interface Track {
    __zipMode?: unknown;
    __zipStyles?: unknown;
    activeCues?: ArrayLike<Cue> | null;
  }
  interface Video extends TreeNode {
    textTracks?: ArrayLike<Track> | null;
  }
  interface DocumentLike {
    getElementsByTagName(name: string): ArrayLike<TreeNode>;
  }

  (zipHost as unknown as Record<string, unknown>)['__zipWebVttSnapshotResult'] =
    function (): string {
      var doc = globalThis.document as unknown as DocumentLike | undefined;
      if (!doc || typeof doc.getElementsByTagName !== 'function') return '';
      var videos = doc.getElementsByTagName('video') as ArrayLike<Video>;
      if (!videos || !videos.length) return '';
      var out: string[] = [];
      var cueIndex = 0;
      function enc(value: unknown): string {
        return encodeURIComponent(value === null || value === undefined ? '' : String(value));
      }
      function collect(
        cue: number,
        depth: number,
        node: TreeNode | null | undefined,
        nodes: string[],
      ): void {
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
          var get =
            typeof node.getAttribute === 'function'
              ? function (key: string) {
                  return node.getAttribute!(key);
                }
              : function () {
                  return null;
                };
          nodes.push(
            'N\t' +
              cue +
              '\t' +
              depth +
              '\tE\t' +
              enc(name) +
              '\t' +
              enc(get('class')) +
              '\t' +
              enc(get('title')) +
              '\t' +
              enc(get('lang')),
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
        var video = videos[v]!;
        if (!video || typeof video.__node !== 'number') continue;
        var list: ArrayLike<Track> | null = null;
        try {
          list = video.textTracks ?? null;
        } catch (error) {
          list = null;
        }
        if (!list) continue;
        for (var t = 0; t < list.length; t += 1) {
          var track = list[t]!;
          if (!track || track.__zipMode !== 'showing') continue;
          var styles = (track.__zipStyles as unknown[] | undefined) || [];
          for (var s = 0; s < styles.length; s += 1) {
            out.push('STYLE\t' + video.__node + '\t' + t + '\t' + enc(styles[s]));
          }
          var active: ArrayLike<Cue> | null = null;
          try {
            active = track.activeCues ?? null;
          } catch (error) {
            active = null;
          }
          if (!active) continue;
          for (var c = 0; c < active.length; c += 1) {
            var cue = active[c]!;
            if (!cue) continue;
            var region = cue.__zipRegion || null;
            var index = cueIndex;
            cueIndex += 1;
            out.push(
              'CUE\t' +
                video.__node +
                '\t' +
                t +
                '\t' +
                cue.__zipStartTime +
                '\t' +
                cue.__zipEndTime +
                '\t' +
                enc(cue.__zipVertical) +
                '\t' +
                (cue.__zipSnapToLines ? '1' : '0') +
                '\t' +
                enc(cue.__zipLine) +
                '\t' +
                enc(cue.__zipLineAlign) +
                '\t' +
                enc(cue.__zipPosition) +
                '\t' +
                enc(cue.__zipPositionAlign) +
                '\t' +
                cue.__zipSize +
                '\t' +
                enc(cue.__zipAlign) +
                '\t' +
                (region ? '1' : '0') +
                '\t' +
                (region ? region.__zipWidth : 100) +
                '\t' +
                (region ? region.__zipLines : 3) +
                '\t' +
                (region ? region.__zipRegionAnchorX : 0) +
                '\t' +
                (region ? region.__zipRegionAnchorY : 100) +
                '\t' +
                (region ? region.__zipViewportAnchorX : 0) +
                '\t' +
                (region ? region.__zipViewportAnchorY : 100) +
                '\t' +
                enc(region ? region.__zipId : '') +
                '\t' +
                enc(region ? region.__zipScroll : '') +
                '\t' +
                enc(cue.__zipId || ''),
            );
            var nodes: string[] = [];
            try {
              var fragment = typeof cue.getCueAsHTML === 'function' ? cue.getCueAsHTML() : null;
              if (fragment && fragment.childNodes) {
                for (var n = 0; n < fragment.childNodes.length; n += 1) {
                  collect(index, 0, fragment.childNodes[n], nodes);
                }
              }
            } catch (error) {}
            for (var k = 0; k < nodes.length; k += 1) out.push(nodes[k]!);
          }
        }
      }
      return out.join('\n');
    };
})();
