// Entry point of the HTML streaming and Trusted Types bundle.
// Each module installs its globals and prototypes when it is evaluated, in the
// same order as the original single file.

import { host as zipHost } from 'zip:host';
import './stream-script';
import './script-accessors';
import './trusted-types';
import './sanitizer';
import './streaming';

const flag = zipHost as unknown as { __zipHtmlStreamClasses?: boolean };
if (flag.__zipHtmlStreamClasses !== true) {
  flag.__zipHtmlStreamClasses = true;
}
