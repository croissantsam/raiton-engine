// Hand-written supplements for TypeScript helpers that TypeScript's DOM
// library provides but WebIDL does not model. The rest of the declarations
// come from `tests/wpt/interfaces/*.idl` through scripts/webidl-dts.mjs.
//
// Keep this file small: prefer a generator fix when the WebIDL already says
// the right thing. The comments below say why each block cannot come from
// WebIDL.

// WebIDL has no generic collections; TypeScript's DOM library adds these
// two specialisations so callers do not have to cast query results.
interface NodeListOf<TNode extends Node> extends NodeList {
  item(index: number): TNode;
  forEach(
    callbackfn: (value: TNode, key: number, parent: NodeListOf<TNode>) => void,
    thisArg?: any,
  ): void;
  [index: number]: TNode;
}

interface HTMLCollectionOf<T extends Element> extends HTMLCollection {
  item(index: number): T | null;
  namedItem(name: string): T | null;
  [index: number]: T;
}

// TypeScript's DOM library makes these methods generic or more specific than
// WebIDL. Putting them before the generated interfaces gives them overload
// priority, because TypeScript tries merged interface overloads in order.
interface Document {
  getElementById(elementId: string): HTMLElement | null;
  querySelector<K extends keyof HTMLElementTagNameMap>(
    selectors: K,
  ): HTMLElementTagNameMap[K] | null;
  querySelector<K extends keyof SVGElementTagNameMap>(selectors: K): SVGElementTagNameMap[K] | null;
  querySelector<E extends Element = Element>(selectors: string): E | null;
  querySelectorAll<K extends keyof HTMLElementTagNameMap>(
    selectors: K,
  ): NodeListOf<HTMLElementTagNameMap[K]>;
  querySelectorAll<K extends keyof SVGElementTagNameMap>(
    selectors: K,
  ): NodeListOf<SVGElementTagNameMap[K]>;
  querySelectorAll<E extends Element = Element>(selectors: string): NodeListOf<E>;
  getElementsByTagName<K extends keyof HTMLElementTagNameMap>(
    qualifiedName: K,
  ): HTMLCollectionOf<HTMLElementTagNameMap[K]>;
  getElementsByTagName<K extends keyof SVGElementTagNameMap>(
    qualifiedName: K,
  ): HTMLCollectionOf<SVGElementTagNameMap[K]>;
  getElementsByTagName(qualifiedName: string): HTMLCollectionOf<HTMLElement>;
  getElementsByTagNameNS(namespaceURI: string | null, localName: string): HTMLCollectionOf<Element>;
  getElementsByClassName(classNames: string): HTMLCollectionOf<Element>;
  createElement<K extends keyof HTMLElementTagNameMap>(
    tagName: K,
    options?: ElementCreationOptions,
  ): HTMLElementTagNameMap[K];
  createElement<K extends keyof HTMLElementDeprecatedTagNameMap>(
    tagName: K,
    options?: ElementCreationOptions,
  ): HTMLElementDeprecatedTagNameMap[K];
  createElement(tagName: string, options?: string | ElementCreationOptions): HTMLElement;
  createElementNS(namespaceURI: 'http://www.w3.org/1999/xhtml', qualifiedName: string): HTMLElement;
  createElementNS<K extends keyof SVGElementTagNameMap>(
    namespaceURI: 'http://www.w3.org/2000/svg',
    qualifiedName: K,
  ): SVGElementTagNameMap[K];
  createElementNS(namespaceURI: 'http://www.w3.org/2000/svg', qualifiedName: string): SVGElement;
  createElementNS<K extends keyof MathMLElementTagNameMap>(
    namespaceURI: 'http://www.w3.org/1998/Math/MathML',
    qualifiedName: K,
  ): MathMLElementTagNameMap[K];
  createElementNS(
    namespaceURI: 'http://www.w3.org/1998/Math/MathML',
    qualifiedName: string,
  ): MathMLElement;
  createElementNS(
    namespaceURI: string | null,
    qualifiedName: string,
    options?: string | ElementCreationOptions,
  ): Element;
}

interface Element {
  querySelector<K extends keyof HTMLElementTagNameMap>(
    selectors: K,
  ): HTMLElementTagNameMap[K] | null;
  querySelector<K extends keyof SVGElementTagNameMap>(selectors: K): SVGElementTagNameMap[K] | null;
  querySelector<E extends Element = Element>(selectors: string): E | null;
  querySelectorAll<K extends keyof HTMLElementTagNameMap>(
    selectors: K,
  ): NodeListOf<HTMLElementTagNameMap[K]>;
  querySelectorAll<K extends keyof SVGElementTagNameMap>(
    selectors: K,
  ): NodeListOf<SVGElementTagNameMap[K]>;
  querySelectorAll<E extends Element = Element>(selectors: string): NodeListOf<E>;
  closest<K extends keyof HTMLElementTagNameMap>(selector: K): HTMLElementTagNameMap[K] | null;
  closest<K extends keyof SVGElementTagNameMap>(selector: K): SVGElementTagNameMap[K] | null;
  closest<E extends Element = Element>(selectors: string): E | null;
  matches(selectors: string): boolean;
  getElementsByTagName<K extends keyof HTMLElementTagNameMap>(
    qualifiedName: K,
  ): HTMLCollectionOf<HTMLElementTagNameMap[K]>;
  getElementsByTagName(qualifiedName: string): HTMLCollectionOf<HTMLElement>;
  getElementsByTagNameNS(namespaceURI: string | null, localName: string): HTMLCollectionOf<Element>;
  getElementsByClassName(classNames: string): HTMLCollectionOf<Element>;
}

interface DocumentFragment {
  querySelector<K extends keyof HTMLElementTagNameMap>(
    selectors: K,
  ): HTMLElementTagNameMap[K] | null;
  querySelector<E extends Element = Element>(selectors: string): E | null;
  querySelectorAll<K extends keyof HTMLElementTagNameMap>(
    selectors: K,
  ): NodeListOf<HTMLElementTagNameMap[K]>;
  querySelectorAll<E extends Element = Element>(selectors: string): NodeListOf<E>;
}

interface ShadowRoot {
  querySelector<K extends keyof HTMLElementTagNameMap>(
    selectors: K,
  ): HTMLElementTagNameMap[K] | null;
  querySelector<E extends Element = Element>(selectors: string): E | null;
  querySelectorAll<K extends keyof HTMLElementTagNameMap>(
    selectors: K,
  ): NodeListOf<HTMLElementTagNameMap[K]>;
  querySelectorAll<E extends Element = Element>(selectors: string): NodeListOf<E>;
}

// CSS property accessors (for example `style.userSelect`) are prose in the
// CSSOM specification, not WebIDL, so they cannot be generated. The standard
// property list below mirrors the camelCase accessors of CSSStyleDeclaration;
// non-standard names still work at runtime, and are read through the CSSOM
// methods getPropertyValue/setProperty.
interface CSSStyleDeclaration {
  accentColor: string;
  alignContent: string;
  alignItems: string;
  alignSelf: string;
  alignmentBaseline: string;
  all: string;
  animation: string;
  animationComposition: string;
  animationDelay: string;
  animationDirection: string;
  animationDuration: string;
  animationFillMode: string;
  animationIterationCount: string;
  animationName: string;
  animationPlayState: string;
  animationTimingFunction: string;
  appearance: string;
  aspectRatio: string;
  backdropFilter: string;
  backfaceVisibility: string;
  background: string;
  backgroundAttachment: string;
  backgroundBlendMode: string;
  backgroundClip: string;
  backgroundColor: string;
  backgroundImage: string;
  backgroundOrigin: string;
  backgroundPosition: string;
  backgroundPositionX: string;
  backgroundPositionY: string;
  backgroundRepeat: string;
  backgroundSize: string;
  baselineShift: string;
  baselineSource: string;
  blockSize: string;
  border: string;
  borderBlock: string;
  borderBlockColor: string;
  borderBlockEnd: string;
  borderBlockEndColor: string;
  borderBlockEndStyle: string;
  borderBlockEndWidth: string;
  borderBlockStart: string;
  borderBlockStartColor: string;
  borderBlockStartStyle: string;
  borderBlockStartWidth: string;
  borderBlockStyle: string;
  borderBlockWidth: string;
  borderBottom: string;
  borderBottomColor: string;
  borderBottomLeftRadius: string;
  borderBottomRightRadius: string;
  borderBottomStyle: string;
  borderBottomWidth: string;
  borderCollapse: string;
  borderColor: string;
  borderEndEndRadius: string;
  borderEndStartRadius: string;
  borderImage: string;
  borderImageOutset: string;
  borderImageRepeat: string;
  borderImageSlice: string;
  borderImageSource: string;
  borderImageWidth: string;
  borderInline: string;
  borderInlineColor: string;
  borderInlineEnd: string;
  borderInlineEndColor: string;
  borderInlineEndStyle: string;
  borderInlineEndWidth: string;
  borderInlineStart: string;
  borderInlineStartColor: string;
  borderInlineStartStyle: string;
  borderInlineStartWidth: string;
  borderInlineStyle: string;
  borderInlineWidth: string;
  borderLeft: string;
  borderLeftColor: string;
  borderLeftStyle: string;
  borderLeftWidth: string;
  borderRadius: string;
  borderRight: string;
  borderRightColor: string;
  borderRightStyle: string;
  borderRightWidth: string;
  borderSpacing: string;
  borderStartEndRadius: string;
  borderStartStartRadius: string;
  borderStyle: string;
  borderTop: string;
  borderTopColor: string;
  borderTopLeftRadius: string;
  borderTopRightRadius: string;
  borderTopStyle: string;
  borderTopWidth: string;
  borderWidth: string;
  bottom: string;
  boxDecorationBreak: string;
  boxShadow: string;
  boxSizing: string;
  breakAfter: string;
  breakBefore: string;
  breakInside: string;
  captionSide: string;
  caretColor: string;
  clear: string;
  clip: string;
  clipPath: string;
  clipRule: string;
  color: string;
  colorInterpolation: string;
  colorInterpolationFilters: string;
  colorScheme: string;
  columnCount: string;
  columnFill: string;
  columnGap: string;
  columnRule: string;
  columnRuleColor: string;
  columnRuleStyle: string;
  columnRuleWidth: string;
  columnSpan: string;
  columnWidth: string;
  columns: string;
  contain: string;
  containIntrinsicBlockSize: string;
  containIntrinsicHeight: string;
  containIntrinsicInlineSize: string;
  containIntrinsicSize: string;
  containIntrinsicWidth: string;
  container: string;
  containerName: string;
  containerType: string;
  content: string;
  contentVisibility: string;
  counterIncrement: string;
  counterReset: string;
  counterSet: string;
  cssFloat: string;
  cssText: string;
  cursor: string;
  cx: string;
  cy: string;
  d: string;
  direction: string;
  display: string;
  dominantBaseline: string;
  emptyCells: string;
  fill: string;
  fillOpacity: string;
  fillRule: string;
  filter: string;
  flex: string;
  flexBasis: string;
  flexDirection: string;
  flexFlow: string;
  flexGrow: string;
  flexShrink: string;
  flexWrap: string;
  float: string;
  floodColor: string;
  floodOpacity: string;
  font: string;
  fontFamily: string;
  fontFeatureSettings: string;
  fontKerning: string;
  fontOpticalSizing: string;
  fontPalette: string;
  fontSize: string;
  fontSizeAdjust: string;
  fontStretch: string;
  fontStyle: string;
  fontSynthesis: string;
  fontSynthesisSmallCaps: string;
  fontSynthesisStyle: string;
  fontSynthesisWeight: string;
  fontVariant: string;
  fontVariantAlternates: string;
  fontVariantCaps: string;
  fontVariantEastAsian: string;
  fontVariantLigatures: string;
  fontVariantNumeric: string;
  fontVariantPosition: string;
  fontVariationSettings: string;
  fontWeight: string;
  forcedColorAdjust: string;
  gap: string;
  grid: string;
  gridArea: string;
  gridAutoColumns: string;
  gridAutoFlow: string;
  gridAutoRows: string;
  gridColumn: string;
  gridColumnEnd: string;
  gridColumnGap: string;
  gridColumnStart: string;
  gridGap: string;
  gridRow: string;
  gridRowEnd: string;
  gridRowGap: string;
  gridRowStart: string;
  gridTemplate: string;
  gridTemplateAreas: string;
  gridTemplateColumns: string;
  gridTemplateRows: string;
  height: string;
  hyphenateCharacter: string;
  hyphenateLimitChars: string;
  hyphens: string;
  imageOrientation: string;
  imageRendering: string;
  inlineSize: string;
  inset: string;
  insetBlock: string;
  insetBlockEnd: string;
  insetBlockStart: string;
  insetInline: string;
  insetInlineEnd: string;
  insetInlineStart: string;
  isolation: string;
  justifyContent: string;
  justifyItems: string;
  justifySelf: string;
  left: string;
  letterSpacing: string;
  lightingColor: string;
  lineBreak: string;
  lineHeight: string;
  listStyle: string;
  listStyleImage: string;
  listStylePosition: string;
  listStyleType: string;
  margin: string;
  marginBlock: string;
  marginBlockEnd: string;
  marginBlockStart: string;
  marginBottom: string;
  marginInline: string;
  marginInlineEnd: string;
  marginInlineStart: string;
  marginLeft: string;
  marginRight: string;
  marginTop: string;
  marker: string;
  markerEnd: string;
  markerMid: string;
  markerStart: string;
  mask: string;
  maskClip: string;
  maskComposite: string;
  maskImage: string;
  maskMode: string;
  maskOrigin: string;
  maskPosition: string;
  maskRepeat: string;
  maskSize: string;
  maskType: string;
  mathDepth: string;
  mathStyle: string;
  maxBlockSize: string;
  maxHeight: string;
  maxInlineSize: string;
  maxWidth: string;
  minBlockSize: string;
  minHeight: string;
  minInlineSize: string;
  minWidth: string;
  mixBlendMode: string;
  objectFit: string;
  objectPosition: string;
  offset: string;
  offsetAnchor: string;
  offsetDistance: string;
  offsetPath: string;
  offsetPosition: string;
  offsetRotate: string;
  opacity: string;
  order: string;
  orphans: string;
  outline: string;
  outlineColor: string;
  outlineOffset: string;
  outlineStyle: string;
  outlineWidth: string;
  overflow: string;
  overflowAnchor: string;
  overflowBlock: string;
  overflowClipMargin: string;
  overflowInline: string;
  overflowWrap: string;
  overflowX: string;
  overflowY: string;
  overscrollBehavior: string;
  overscrollBehaviorBlock: string;
  overscrollBehaviorInline: string;
  overscrollBehaviorX: string;
  overscrollBehaviorY: string;
  padding: string;
  paddingBlock: string;
  paddingBlockEnd: string;
  paddingBlockStart: string;
  paddingBottom: string;
  paddingInline: string;
  paddingInlineEnd: string;
  paddingInlineStart: string;
  paddingLeft: string;
  paddingRight: string;
  paddingTop: string;
  page: string;
  pageBreakAfter: string;
  pageBreakBefore: string;
  pageBreakInside: string;
  paintOrder: string;
  perspective: string;
  perspectiveOrigin: string;
  placeContent: string;
  placeItems: string;
  placeSelf: string;
  pointerEvents: string;
  position: string;
  printColorAdjust: string;
  quotes: string;
  r: string;
  resize: string;
  right: string;
  rotate: string;
  rowGap: string;
  rubyAlign: string;
  rubyPosition: string;
  rx: string;
  ry: string;
  scale: string;
  scrollBehavior: string;
  scrollMargin: string;
  scrollMarginBlock: string;
  scrollMarginBlockEnd: string;
  scrollMarginBlockStart: string;
  scrollMarginBottom: string;
  scrollMarginInline: string;
  scrollMarginInlineEnd: string;
  scrollMarginInlineStart: string;
  scrollMarginLeft: string;
  scrollMarginRight: string;
  scrollMarginTop: string;
  scrollPadding: string;
  scrollPaddingBlock: string;
  scrollPaddingBlockEnd: string;
  scrollPaddingBlockStart: string;
  scrollPaddingBottom: string;
  scrollPaddingInline: string;
  scrollPaddingInlineEnd: string;
  scrollPaddingInlineStart: string;
  scrollPaddingLeft: string;
  scrollPaddingRight: string;
  scrollPaddingTop: string;
  scrollSnapAlign: string;
  scrollSnapStop: string;
  scrollSnapType: string;
  scrollbarColor: string;
  scrollbarGutter: string;
  scrollbarWidth: string;
  shapeImageThreshold: string;
  shapeMargin: string;
  shapeOutside: string;
  shapeRendering: string;
  stopColor: string;
  stopOpacity: string;
  stroke: string;
  strokeDasharray: string;
  strokeDashoffset: string;
  strokeLinecap: string;
  strokeLinejoin: string;
  strokeMiterlimit: string;
  strokeOpacity: string;
  strokeWidth: string;
  tabSize: string;
  tableLayout: string;
  textAlign: string;
  textAlignLast: string;
  textAnchor: string;
  textBox: string;
  textBoxEdge: string;
  textBoxTrim: string;
  textCombineUpright: string;
  textDecoration: string;
  textDecorationColor: string;
  textDecorationLine: string;
  textDecorationSkipInk: string;
  textDecorationStyle: string;
  textDecorationThickness: string;
  textEmphasis: string;
  textEmphasisColor: string;
  textEmphasisPosition: string;
  textEmphasisStyle: string;
  textIndent: string;
  textOrientation: string;
  textOverflow: string;
  textRendering: string;
  textShadow: string;
  textTransform: string;
  textUnderlineOffset: string;
  textUnderlinePosition: string;
  textWrap: string;
  textWrapMode: string;
  textWrapStyle: string;
  top: string;
  touchAction: string;
  transform: string;
  transformBox: string;
  transformOrigin: string;
  transformStyle: string;
  transition: string;
  transitionBehavior: string;
  transitionDelay: string;
  transitionDuration: string;
  transitionProperty: string;
  transitionTimingFunction: string;
  translate: string;
  unicodeBidi: string;
  userSelect: string;
  vectorEffect: string;
  verticalAlign: string;
  viewTransitionClass: string;
  viewTransitionName: string;
  visibility: string;
  webkitAlignContent: string;
  webkitAlignItems: string;
  webkitAlignSelf: string;
  webkitAnimation: string;
  webkitAnimationDelay: string;
  webkitAnimationDirection: string;
  webkitAnimationDuration: string;
  webkitAnimationFillMode: string;
  webkitAnimationIterationCount: string;
  webkitAnimationName: string;
  webkitAnimationPlayState: string;
  webkitAnimationTimingFunction: string;
  webkitAppearance: string;
  webkitBackfaceVisibility: string;
  webkitBackgroundClip: string;
  webkitBackgroundOrigin: string;
  webkitBackgroundSize: string;
  webkitBorderBottomLeftRadius: string;
  webkitBorderBottomRightRadius: string;
  webkitBorderRadius: string;
  webkitBorderTopLeftRadius: string;
  webkitBorderTopRightRadius: string;
  webkitBoxAlign: string;
  webkitBoxFlex: string;
  webkitBoxOrdinalGroup: string;
  webkitBoxOrient: string;
  webkitBoxPack: string;
  webkitBoxShadow: string;
  webkitBoxSizing: string;
  webkitFilter: string;
  webkitFlex: string;
  webkitFlexBasis: string;
  webkitFlexDirection: string;
  webkitFlexFlow: string;
  webkitFlexGrow: string;
  webkitFlexShrink: string;
  webkitFlexWrap: string;
  webkitJustifyContent: string;
  webkitLineClamp: string;
  webkitMask: string;
  webkitMaskBoxImage: string;
  webkitMaskBoxImageOutset: string;
  webkitMaskBoxImageRepeat: string;
  webkitMaskBoxImageSlice: string;
  webkitMaskBoxImageSource: string;
  webkitMaskBoxImageWidth: string;
  webkitMaskClip: string;
  webkitMaskComposite: string;
  webkitMaskImage: string;
  webkitMaskOrigin: string;
  webkitMaskPosition: string;
  webkitMaskRepeat: string;
  webkitMaskSize: string;
  webkitOrder: string;
  webkitPerspective: string;
  webkitPerspectiveOrigin: string;
  webkitTextFillColor: string;
  webkitTextSizeAdjust: string;
  webkitTextStroke: string;
  webkitTextStrokeColor: string;
  webkitTextStrokeWidth: string;
  webkitTransform: string;
  webkitTransformOrigin: string;
  webkitTransformStyle: string;
  webkitTransition: string;
  webkitTransitionDelay: string;
  webkitTransitionDuration: string;
  webkitTransitionProperty: string;
  webkitTransitionTimingFunction: string;
  webkitUserSelect: string;
  whiteSpace: string;
  whiteSpaceCollapse: string;
  widows: string;
  width: string;
  willChange: string;
  wordBreak: string;
  wordSpacing: string;
  wordWrap: string;
  writingMode: string;
  x: string;
  y: string;
  zIndex: string;
  zoom: string;
}

// Transferable is a WebIDL extended attribute, not a type declaration.
type Transferable =
  | OffscreenCanvas
  | ImageBitmap
  | MessagePort
  | MediaSourceHandle
  | ReadableStream
  | WritableStream
  | TransformStream
  | AudioData
  | VideoFrame
  | RTCDataChannel
  | ArrayBuffer;

// Tag-name maps are prose in the HTML and SVG specifications, not WebIDL.
// Unknown tags fall back to HTMLElement in the overloads above.
interface HTMLElementTagNameMap {
  a: HTMLAnchorElement;
  abbr: HTMLElement;
  address: HTMLElement;
  area: HTMLAreaElement;
  article: HTMLElement;
  aside: HTMLElement;
  audio: HTMLAudioElement;
  b: HTMLElement;
  base: HTMLBaseElement;
  bdi: HTMLElement;
  bdo: HTMLElement;
  blockquote: HTMLQuoteElement;
  body: HTMLBodyElement;
  br: HTMLBRElement;
  button: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  caption: HTMLTableCaptionElement;
  cite: HTMLElement;
  code: HTMLElement;
  col: HTMLTableColElement;
  colgroup: HTMLTableColElement;
  data: HTMLDataElement;
  datalist: HTMLDataListElement;
  dd: HTMLElement;
  del: HTMLModElement;
  details: HTMLDetailsElement;
  dfn: HTMLElement;
  dialog: HTMLDialogElement;
  div: HTMLDivElement;
  dl: HTMLDListElement;
  dt: HTMLElement;
  em: HTMLElement;
  embed: HTMLEmbedElement;
  fieldset: HTMLFieldSetElement;
  figcaption: HTMLElement;
  figure: HTMLElement;
  footer: HTMLElement;
  form: HTMLFormElement;
  h1: HTMLHeadingElement;
  h2: HTMLHeadingElement;
  h3: HTMLHeadingElement;
  h4: HTMLHeadingElement;
  h5: HTMLHeadingElement;
  h6: HTMLHeadingElement;
  head: HTMLHeadElement;
  header: HTMLElement;
  hgroup: HTMLElement;
  hr: HTMLHRElement;
  html: HTMLHtmlElement;
  i: HTMLElement;
  iframe: HTMLIFrameElement;
  img: HTMLImageElement;
  input: HTMLInputElement;
  ins: HTMLModElement;
  kbd: HTMLElement;
  label: HTMLLabelElement;
  legend: HTMLLegendElement;
  li: HTMLLIElement;
  link: HTMLLinkElement;
  main: HTMLElement;
  map: HTMLMapElement;
  mark: HTMLElement;
  menu: HTMLMenuElement;
  meta: HTMLMetaElement;
  meter: HTMLMeterElement;
  nav: HTMLElement;
  noscript: HTMLElement;
  object: HTMLObjectElement;
  ol: HTMLOListElement;
  optgroup: HTMLOptGroupElement;
  option: HTMLOptionElement;
  output: HTMLOutputElement;
  p: HTMLParagraphElement;
  picture: HTMLPictureElement;
  pre: HTMLPreElement;
  progress: HTMLProgressElement;
  q: HTMLQuoteElement;
  rp: HTMLElement;
  rt: HTMLElement;
  ruby: HTMLElement;
  s: HTMLElement;
  samp: HTMLElement;
  script: HTMLScriptElement;
  search: HTMLElement;
  section: HTMLElement;
  select: HTMLSelectElement;
  slot: HTMLSlotElement;
  small: HTMLElement;
  source: HTMLSourceElement;
  span: HTMLSpanElement;
  strong: HTMLElement;
  style: HTMLStyleElement;
  sub: HTMLElement;
  summary: HTMLElement;
  sup: HTMLElement;
  table: HTMLTableElement;
  tbody: HTMLTableSectionElement;
  td: HTMLTableCellElement;
  template: HTMLTemplateElement;
  textarea: HTMLTextAreaElement;
  tfoot: HTMLTableSectionElement;
  th: HTMLTableCellElement;
  thead: HTMLTableSectionElement;
  time: HTMLTimeElement;
  title: HTMLTitleElement;
  tr: HTMLTableRowElement;
  track: HTMLTrackElement;
  u: HTMLElement;
  ul: HTMLUListElement;
  var: HTMLElement;
  video: HTMLVideoElement;
  wbr: HTMLElement;
}

interface HTMLElementDeprecatedTagNameMap {
  acronym: HTMLElement;
  applet: HTMLUnknownElement;
  basefont: HTMLElement;
  bgsound: HTMLUnknownElement;
  big: HTMLElement;
  blink: HTMLUnknownElement;
  center: HTMLElement;
  dir: HTMLDirectoryElement;
  tt: HTMLElement;
  xmp: HTMLPreElement;
}

interface SVGElementTagNameMap {
  a: SVGAElement;
  animate: SVGAnimateElement;
  animateMotion: SVGAnimateMotionElement;
  animateTransform: SVGAnimateTransformElement;
  circle: SVGCircleElement;
  clipPath: SVGClipPathElement;
  defs: SVGDefsElement;
  desc: SVGDescElement;
  ellipse: SVGEllipseElement;
  feBlend: SVGFEBlendElement;
  feColorMatrix: SVGFEColorMatrixElement;
  feComponentTransfer: SVGFEComponentTransferElement;
  feComposite: SVGFECompositeElement;
  feConvolveMatrix: SVGFEConvolveMatrixElement;
  feDiffuseLighting: SVGFEDiffuseLightingElement;
  feDisplacementMap: SVGFEDisplacementMapElement;
  feDistantLight: SVGFEDistantLightElement;
  feDropShadow: SVGFEDropShadowElement;
  feFlood: SVGFEFloodElement;
  feFuncA: SVGFEFuncAElement;
  feFuncB: SVGFEFuncBElement;
  feFuncG: SVGFEFuncGElement;
  feFuncR: SVGFEFuncRElement;
  feGaussianBlur: SVGFEGaussianBlurElement;
  feImage: SVGFEImageElement;
  feMerge: SVGFEMergeElement;
  feMergeNode: SVGFEMergeNodeElement;
  feMorphology: SVGFEMorphologyElement;
  feOffset: SVGFEOffsetElement;
  fePointLight: SVGFEPointLightElement;
  feSpecularLighting: SVGFESpecularLightingElement;
  feSpotLight: SVGFESpotLightElement;
  feTile: SVGFETileElement;
  feTurbulence: SVGFETurbulenceElement;
  filter: SVGFilterElement;
  foreignObject: SVGForeignObjectElement;
  g: SVGGElement;
  image: SVGImageElement;
  line: SVGLineElement;
  linearGradient: SVGLinearGradientElement;
  marker: SVGMarkerElement;
  mask: SVGMaskElement;
  metadata: SVGMetadataElement;
  mpath: SVGMPathElement;
  path: SVGPathElement;
  pattern: SVGPatternElement;
  polygon: SVGPolygonElement;
  polyline: SVGPolylineElement;
  radialGradient: SVGRadialGradientElement;
  rect: SVGRectElement;
  script: SVGScriptElement;
  set: SVGSetElement;
  stop: SVGStopElement;
  style: SVGStyleElement;
  svg: SVGSVGElement;
  switch: SVGSwitchElement;
  symbol: SVGSymbolElement;
  text: SVGTextElement;
  textPath: SVGTextPathElement;
  title: SVGTitleElement;
  tspan: SVGTSpanElement;
  use: SVGUseElement;
  view: SVGViewElement;
}

interface MathMLElementTagNameMap {
  math: MathMLElement;
  [tagName: string]: MathMLElement;
}

// WebAssembly is a JavaScript API defined by the WebAssembly specification,
// not WebIDL. This is the subset the engine references.
declare namespace WebAssembly {
  interface CompileError extends Error {}
  interface LinkError extends Error {}
  interface RuntimeError extends Error {}

  interface Module {}
  interface Memory {
    readonly buffer: ArrayBuffer;
    grow(delta: number): number;
  }
  interface Table {
    readonly length: number;
    get(index: number): unknown;
    set(index: number, value: unknown): void;
    grow(delta: number): number;
  }
  interface Global {
    value: unknown;
    valueOf(): unknown;
  }
  interface Instance {
    readonly exports: Record<string, unknown>;
  }
  interface WebAssemblyInstantiatedSource {
    module: Module;
    instance: Instance;
  }
  interface MemoryDescriptor {
    initial: number;
    maximum?: number;
    shared?: boolean;
  }

  var Module: {
    prototype: Module;
    new (bytes: BufferSource): Module;
    customSections(module: Module, sectionName: string): ArrayBuffer[];
    exports(module: Module): { name: string; kind: string }[];
    imports(module: Module): { module: string; name: string; kind: string }[];
  };
  var Memory: {
    prototype: Memory;
    new (descriptor: MemoryDescriptor): Memory;
  };
  var Table: {
    prototype: Table;
    new (descriptor: unknown, value?: unknown): Table;
  };
  var Global: {
    prototype: Global;
    new (descriptor: unknown, value?: unknown): Global;
  };
  var Instance: {
    prototype: Instance;
    new (module: Module, importObject?: Record<string, unknown>): Instance;
  };
  var CompileError: {
    prototype: CompileError;
    new (message?: string): CompileError;
  };
  var LinkError: {
    prototype: LinkError;
    new (message?: string): LinkError;
  };
  var RuntimeError: {
    prototype: RuntimeError;
    new (message?: string): RuntimeError;
  };

  function compile(bytes: BufferSource): Promise<Module>;
  function compileStreaming(source: Response | PromiseLike<Response>): Promise<Module>;
  function instantiate(
    bytes: BufferSource,
    importObject?: Record<string, unknown>,
  ): Promise<WebAssemblyInstantiatedSource>;
  function instantiate(
    moduleObject: Module,
    importObject?: Record<string, unknown>,
  ): Promise<Instance>;
  function instantiateStreaming(
    source: Response | PromiseLike<Response>,
    importObject?: Record<string, unknown>,
  ): Promise<WebAssemblyInstantiatedSource>;
  function validate(bytes: BufferSource): boolean;
}

// TypeScript's DOM library defines these outside WebIDL.
interface WindowProxy extends Window {}
interface EventListenerObject {
  handleEvent(event: Event): void;
}
type EventListenerOrEventListenerObject = EventListener | EventListenerObject;

// WebIDL string conversion accepts URL objects; TypeScript's DOM library shows
// that in the open() and history entry points.
declare function open(url?: string | URL, target?: string, features?: string): WindowProxy | null;

interface History {
  pushState(data: any, unused: string, url?: string | URL | null): void;
  replaceState(data: any, unused: string, url?: string | URL | null): void;
}

// Legacy SVG type aliases that the SVG specification removed; code may still
// test for the constructors at runtime.
declare var SVGPoint: typeof DOMPoint;
declare var SVGMatrix: typeof DOMMatrix;
declare var SVGRect: typeof DOMRect;
