// Entry point of the computed-style bundle. Each module holds one part of the
// declarations; the install parts run their global side effects in the order
// of the original bundle.
import './state';
import './normalize-length';
import './normalize-color';
import './normalize-svg';
import './properties';
import './counter-rules';
import './stylesheets';
import './cssom';
import './sheet-loading';
import './trees';
import './mathml';
import './computed-values';
import './computed-items';
import './declaration';
import './computed-style';
import { installPart1 } from './install-01';
import { installPart2 } from './install-02';
import { installPart3 } from './install-03';
import { installPart4 } from './install-04';
import { installCssom } from './cssom';
import { installPseudo } from './pseudo';
import { installParserApi } from './parser-api';

installPart1();
installPart2();
installPart3();
installPart4();
installCssom();
installPseudo();
installParserApi();
