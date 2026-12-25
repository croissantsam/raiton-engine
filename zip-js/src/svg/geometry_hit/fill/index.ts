import { documentHitTest } from './hit-test';
import { setSvgHitHooks } from '../../../shared/svg-hit';

// The document hit test, shared with the pointer target of the layout.
setSvgHitHooks(documentHitTest, function (doc: Document, x: number, y: number) {
  var hit = documentHitTest(doc, x, y);
  return hit === null ? [] : [hit];
});
