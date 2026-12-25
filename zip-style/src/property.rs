//! Known properties, their inheritance and their initial values.

/// A property that has a computed value.
///
/// The set is fixed: a declaration for any other property is ignored by the
/// cascade. The `margin`, `padding`, `border`, `background`, `font`,
/// `text-decoration` and `outline` shorthands expand in `shorthand.rs` and
/// `value.rs` before the cascade orders the declarations.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum PropertyId {
    /// `display`
    Display,
    /// `visibility`
    Visibility,
    /// `color`
    Color,
    /// `background-color`
    BackgroundColor,
    /// `font-size`
    FontSize,
    /// `font-weight`
    FontWeight,
    /// `font-style`
    FontStyle,
    /// `font-family`
    FontFamily,
    /// `text-align`
    TextAlign,
    /// `width`
    Width,
    /// `height`
    Height,
    /// `aspect-ratio`
    AspectRatio,
    /// `margin-top`
    MarginTop,
    /// `margin-right`
    MarginRight,
    /// `margin-bottom`
    MarginBottom,
    /// `margin-left`
    MarginLeft,
    /// `padding-top`
    PaddingTop,
    /// `padding-right`
    PaddingRight,
    /// `padding-bottom`
    PaddingBottom,
    /// `padding-left`
    PaddingLeft,
    /// `border-width`
    BorderWidth,
    /// `border-left-width`
    BorderLeftWidth,
    /// `border-left-style`
    BorderLeftStyle,
    /// `border-left-color`
    BorderLeftColor,
    /// `border-bottom-width`
    BorderBottomWidth,
    /// `border-bottom-style`
    BorderBottomStyle,
    /// `border-bottom-color`
    BorderBottomColor,
    /// `border-right-width`
    BorderRightWidth,
    /// `border-right-style`
    BorderRightStyle,
    /// `border-right-color`
    BorderRightColor,
    /// `border-top-width`
    BorderTopWidth,
    /// `border-top-style`
    BorderTopStyle,
    /// `border-top-color`
    BorderTopColor,
    /// `border-style`
    BorderStyle,
    /// `border-color`
    BorderColor,
    /// `border-radius`
    BorderRadius,
    /// `background-image`
    BackgroundImage,
    /// `position`
    Position,
    /// `z-index`
    ZIndex,
    /// `top`
    Top,
    /// `right`
    Right,
    /// `bottom`
    Bottom,
    /// `left`
    Left,
    /// `float`
    Float,
    /// `overflow`
    Overflow,
    /// `overflow-y`
    OverflowY,
    /// `overflow-clip-margin`
    OverflowClipMargin,
    /// `line-height`
    LineHeight,
    /// `letter-spacing`
    LetterSpacing,
    /// `word-spacing`
    WordSpacing,
    /// `white-space`
    WhiteSpace,
    /// `text-indent`
    TextIndent,
    /// `hanging-punctuation`
    HangingPunctuation,
    /// `text-transform`
    TextTransform,
    /// `text-decoration-line`
    TextDecorationLine,
    /// `text-decoration-color`
    TextDecorationColor,
    /// `text-decoration-style`
    TextDecorationStyle,
    /// `text-decoration-thickness`
    TextDecorationThickness,
    /// `text-shadow`
    TextShadow,
    /// `outline-width`
    OutlineWidth,
    /// `outline-style`
    OutlineStyle,
    /// `outline-color`
    OutlineColor,
    /// `outline-offset`
    OutlineOffset,
    /// `box-shadow`
    BoxShadow,
    /// `overflow-wrap`
    OverflowWrap,
    /// `word-break`
    WordBreak,
    /// `line-break`
    LineBreak,
    /// `wrap-inside`
    WrapInside,
    /// `contain`
    Contain,
    /// `contain-intrinsic-size`
    ContainIntrinsicSize,
    /// `contain-intrinsic-inline-size`
    ContainIntrinsicInlineSize,
    /// `contain-intrinsic-block-size`
    ContainIntrinsicBlockSize,
    /// `text-underline-offset`
    TextUnderlineOffset,
    /// `text-decoration-inset`
    TextDecorationInset,
    /// `tab-size`
    TabSize,
    /// `text-align-last`
    TextAlignLast,
    /// `background-repeat`
    BackgroundRepeat,
    /// `background-position`
    BackgroundPosition,
    /// `background-size`
    BackgroundSize,
    /// `background-clip`
    BackgroundClip,
    /// `background-origin`
    BackgroundOrigin,
    /// `background-attachment`
    BackgroundAttachment,
    /// The second layer of a `background` shorthand: image.
    BackgroundImage2,
    /// The second layer of a `background` shorthand: repeat.
    BackgroundRepeat2,
    /// The second layer of a `background` shorthand: position.
    BackgroundPosition2,
    /// The second layer of a `background` shorthand: size.
    BackgroundSize2,
    /// The second layer of a `background` shorthand: clip.
    BackgroundClip2,
    /// The second layer of a `background` shorthand: origin.
    BackgroundOrigin2,
    /// The second layer of a `background` shorthand: attachment.
    BackgroundAttachment2,
    /// `text-box-trim`
    TextBoxTrim,
    /// `transform`
    Transform,
    /// `transform-style`
    TransformStyle,
    /// `transform-origin`
    TransformOrigin,
    /// `will-change`
    WillChange,
    /// `translate`
    Translate,
    /// `rotate`
    Rotate,
    /// `scale`
    Scale,
    /// `offset-path`
    OffsetPath,
    /// `offset-distance`
    OffsetDistance,
    /// `offset-rotate`
    OffsetRotate,
    /// `offset-position`
    OffsetPosition,
    /// `offset-anchor`
    OffsetAnchor,
    /// `corner-shape`
    CornerShape,
    /// `flex-direction`
    FlexDirection,
    /// `flex-wrap`
    FlexWrap,
    /// `justify-content`
    JustifyContent,
    /// `align-items`
    AlignItems,
    /// `align-content`
    AlignContent,
    /// `clear`
    Clear,
    /// `direction`
    Direction,
    /// `writing-mode`
    WritingMode,
    /// `clip`
    Clip,
    /// `clip-path`
    ClipPath,
    /// `vertical-align`
    VerticalAlign,
    /// `rule-width`
    RuleWidth,
    /// `rule-style`
    RuleStyle,
    /// `rule-color`
    RuleColor,
    /// `row-rule-width`
    RowRuleWidth,
    /// `row-rule-style`
    RowRuleStyle,
    /// `row-rule-color`
    RowRuleColor,
    /// `column-rule-width`
    ColumnRuleWidth,
    /// `column-rule-style`
    ColumnRuleStyle,
    /// `column-rule-color`
    ColumnRuleColor,
    /// `rule-break`
    RuleBreak,
    /// `row-rule-break`
    RowRuleBreak,
    /// `column-rule-break`
    ColumnRuleBreak,
    /// `row-rule-inset-start`
    RowRuleInsetStart,
    /// `row-rule-inset-end`
    RowRuleInsetEnd,
    /// `column-rule-inset-start`
    ColumnRuleInsetStart,
    /// `column-rule-inset-end`
    ColumnRuleInsetEnd,
    /// `row-rule-inset-cap-start`
    RowRuleInsetCapStart,
    /// `row-rule-inset-cap-end`
    RowRuleInsetCapEnd,
    /// `row-rule-inset-junction-start`
    RowRuleInsetJunctionStart,
    /// `row-rule-inset-junction-end`
    RowRuleInsetJunctionEnd,
    /// `rule-overlap`
    RuleOverlap,
    /// `column-rule-inset-cap-start`
    ColumnRuleInsetCapStart,
    /// `column-rule-inset-cap-end`
    ColumnRuleInsetCapEnd,
    /// `column-rule-inset-junction-start`
    ColumnRuleInsetJunctionStart,
    /// `column-rule-inset-junction-end`
    ColumnRuleInsetJunctionEnd,
    /// `min-width`
    MinWidth,
    /// `max-width`
    MaxWidth,
    /// `min-height`
    MinHeight,
    /// `max-height`
    MaxHeight,
    /// `flex-shrink`
    FlexShrink,
    /// `align-self`
    AlignSelf,
    /// `row-gap`
    RowGap,
    /// `column-gap`
    ColumnGap,
    /// `flex-grow`
    FlexGrow,
    /// `flex-basis`
    FlexBasis,
    /// `box-sizing`
    BoxSizing,
    /// `grid-template-columns`
    GridTemplateColumns,
    /// `grid-template-rows`
    GridTemplateRows,
    /// `grid-template-areas`
    GridTemplateAreas,
    /// `grid-auto-columns`
    GridAutoColumns,
    /// `grid-auto-rows`
    GridAutoRows,
    /// `grid-auto-flow`
    GridAutoFlow,
    /// `grid-column-start`
    GridColumnStart,
    /// `grid-column-end`
    GridColumnEnd,
    /// `grid-row-start`
    GridRowStart,
    /// `grid-row-end`
    GridRowEnd,
    /// `justify-items`
    JustifyItems,
    /// `justify-self`
    JustifySelf,
    /// `order`
    Order,
    /// `column-count`
    ColumnCount,
    /// `column-width`
    ColumnWidth,
    /// `column-height`
    ColumnHeight,
    /// `column-wrap`
    ColumnWrap,
    /// `column-fill`
    ColumnFill,
    /// `text-wrap`
    TextWrap,
    /// `unicode-bidi`
    UnicodeBidi,
    /// `object-fit`
    ObjectFit,
    /// `object-position`
    ObjectPosition,
    /// `image-rendering`
    ImageRendering,
    /// `list-style-image`
    ListStyleImage,
    /// `border-image-source`
    BorderImageSource,
    /// `mask-image`
    MaskImage,
    /// `mask-repeat`
    MaskRepeat,
    /// `mask-position`
    MaskPosition,
    /// `mask-size`
    MaskSize,
    /// `mask-clip`
    MaskClip,
    /// `mask-origin`
    MaskOrigin,
    /// `mask-composite`
    MaskComposite,
    /// `mask-mode`
    MaskMode,
    /// `link-parameters`
    LinkParameters,
    /// `content`
    Content,
    /// `counter-reset`
    CounterReset,
    /// `counter-increment`
    CounterIncrement,
    /// `quotes`
    Quotes,
    /// `accent-color`
    AccentColor,
    /// `border-collapse`
    BorderCollapse,
    /// `border-spacing`
    BorderSpacing,
    /// `caption-side`
    CaptionSide,
    /// `empty-cells`
    EmptyCells,
    /// `table-layout`
    TableLayout,
    /// `break-before`
    BreakBefore,
    /// `break-after`
    BreakAfter,
    /// `break-inside`
    BreakInside,
    /// `box-decoration-break`
    BoxDecorationBreak,
    /// `orphans`
    Orphans,
    /// `widows`
    Widows,
    /// `fit-tolerance`
    FitTolerance,
    /// `grid-lanes-direction`
    GridLanesDirection,
    /// `grid-lanes-pack`
    GridLanesPack,
    /// `list-style-type`
    ListStyleType,
    /// `list-style-position`
    ListStylePosition,
    /// `counter-set`
    CounterSet,
    /// `transform-box`
    TransformBox,
    /// `shape-outside`
    ShapeOutside,
    /// `shape-margin`
    ShapeMargin,
    /// `text-emphasis-style`
    TextEmphasisStyle,
    /// `text-emphasis-color`
    TextEmphasisColor,
    /// `text-emphasis-position`
    TextEmphasisPosition,
    /// `filter`
    Filter,
    /// `backdrop-filter`
    BackdropFilter,
    /// `mix-blend-mode`
    MixBlendMode,
    /// `opacity`
    Opacity,
    /// `animation-name`
    AnimationName,
    /// `animation-duration`
    AnimationDuration,
    /// `animation-timing-function`
    AnimationTimingFunction,
    /// `animation-delay`
    AnimationDelay,
    /// `animation-iteration-count`
    AnimationIterationCount,
    /// `animation-direction`
    AnimationDirection,
    /// `animation-fill-mode`
    AnimationFillMode,
    /// `animation-play-state`
    AnimationPlayState,
    /// `line-clamp`
    LineClamp,
    /// `anchor-name`
    AnchorName,
    /// `position-anchor`
    PositionAnchor,
    /// `position-area`
    PositionArea,
    /// `position-try-fallbacks`
    PositionTryFallbacks,
    /// `position-try`
    PositionTry,
    /// `position-visibility`
    PositionVisibility,
    /// `anchor-scope`
    AnchorScope,
    /// `text-overflow`
    TextOverflow,
    /// `hyphens`
    Hyphens,
    /// `text-orientation`
    TextOrientation,
    /// `text-combine-upright`
    TextCombineUpright,
    /// `alignment-baseline`
    AlignmentBaseline,
    /// `dominant-baseline`
    DominantBaseline,
    /// `column-span`
    ColumnSpan,
    /// `scrollbar-gutter`
    ScrollbarGutter,
    /// `scrollbar-width`
    ScrollbarWidth,
    /// `border-top-left-radius`
    BorderTopLeftRadius,
    /// `border-top-right-radius`
    BorderTopRightRadius,
    /// `border-bottom-right-radius`
    BorderBottomRightRadius,
    /// `border-bottom-left-radius`
    BorderBottomLeftRadius,
    /// `flex-line-count`
    FlexLineCount,
    /// `border-shape`
    BorderShape,
    /// `corner-top-left-shape`
    CornerTopLeftShape,
    /// `corner-top-right-shape`
    CornerTopRightShape,
    /// `corner-bottom-right-shape`
    CornerBottomRightShape,
    /// `corner-bottom-left-shape`
    CornerBottomLeftShape,
    /// `color-scheme`
    ColorScheme,
}

mod all;
mod index;
mod inherited;
mod initial;
mod name;
