// Entry point of the Document classes bundle.

import { host as zipHost } from 'zip:host';
import { installDocumentBasics } from './document-basics';
import { installFonts } from './fonts';
import { installDocumentCollections } from './collections';
import { installDesignMode } from './design-mode';
import { installDocumentClasses } from './document-classes';
import { installDocumentHost } from './document-host';
import { installDocumentView } from './document-view';
import { installFullscreen } from './fullscreen';
import { installPrivateToken } from './private-token';

if ((zipHost as unknown as { __zipDocumentClasses?: boolean }).__zipDocumentClasses === true) {
  // The classes are already installed in this realm.
} else {
  (zipHost as unknown as { __zipDocumentClasses: boolean }).__zipDocumentClasses = true;
  installDocumentBasics();
  installFonts();
  installDocumentCollections();
  installDesignMode();
  installDocumentClasses();
  installDocumentHost();
  installDocumentView();
  installFullscreen();
  installPrivateToken();
}
