// Entry point of the connection bundle. The Rust module embeds the generated
// script with `include_str!`.

import { host as zipHost } from 'zip:host';
import { installCurrentScript } from './current-script';
import { installParseState } from './parse-state';
import { installReferrerBridges } from './referrer-bridges';
import { installParserScripts } from './parser-scripts';
import { installImageBridges } from './images';
import { installConnectionBridges } from './bridges';

function install(): void {
  const globals = zipHost as unknown as {
    __zipConnectionClasses?: boolean;
    __zipScriptImportPolicy?: string;
  };
  if (globals.__zipConnectionClasses === true) {
    return;
  }
  globals.__zipConnectionClasses = true;

  installCurrentScript();
  installParseState();
  installReferrerBridges();
  installParserScripts();
  installImageBridges();
  installConnectionBridges();
}

install();
