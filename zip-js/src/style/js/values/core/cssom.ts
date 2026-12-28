import { installAdoptedStyleSheets, installStyleDisabled } from './cssom-adopted';
import { installListsAndSheets } from './cssom-install-sheets';
import { installRulePrototypesAndAccessors } from './cssom-install-rules';

export type { RuleExtra, RuleState } from './cssom-state';
export { RULE_STATE, ruleState } from './cssom-state';
export {
  CSSContainerRule,
  CSSConditionRule,
  CSSFontFaceRule,
  CSSFontPaletteValuesRule,
  CSSGroupingRule,
  CSSKeyframeRule,
  CSSKeyframesRule,
  CSSLayerBlockRule,
  CSSLayerStatementRule,
  CSSMarginRule,
  CSSMediaRule,
  CSSNestedDeclarations,
  CSSNamespaceRule,
  CSSPageRule,
  CSSPropertyRule,
  CSSRule,
  CSSRuleList,
  CSSScopeRule,
  CSSStyleRule,
  CSSSupportsRule,
  MediaList,
  makeRuleList,
  mediaList,
  mediaTextOf,
} from './cssom-constructors';
export { makeRule } from './cssom-rules';

export function installCssom(): void {
  installRulePrototypesAndAccessors();
  installListsAndSheets();
  installStyleDisabled();
  installAdoptedStyleSheets();
}
