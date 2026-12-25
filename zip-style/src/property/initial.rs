//! The initial value of each property.

use super::PropertyId;

impl PropertyId {
    /// Returns the initial value of the property, as CSS text.
    ///
    /// Relative values such as `medium` and `start` stay as written; resolving
    /// them needs a font and a writing mode, which arrive with layout.
    pub const fn initial(self) -> &'static str {
        match self {
            Self::Display => "inline",
            Self::Visibility => "visible",
            Self::Color => "black",
            Self::BackgroundColor => "transparent",
            Self::FontSize => "medium",
            Self::FontWeight => "400",
            Self::FontStyle => "normal",
            Self::FontFamily => "serif",
            Self::TextAlign => "start",
            Self::Width | Self::Height | Self::AspectRatio => "auto",
            Self::MarginTop
            | Self::MarginRight
            | Self::MarginBottom
            | Self::MarginLeft
            | Self::PaddingTop
            | Self::PaddingRight
            | Self::PaddingBottom
            | Self::PaddingLeft => "0px",
            Self::BorderWidth
            | Self::BorderLeftWidth
            | Self::BorderBottomWidth
            | Self::BorderRightWidth
            | Self::BorderTopWidth => "medium",
            Self::BorderLeftStyle
            | Self::BorderBottomStyle
            | Self::BorderRightStyle
            | Self::BorderTopStyle => "none",
            Self::BorderStyle => "none",
            Self::BorderColor
            | Self::BorderLeftColor
            | Self::BorderBottomColor
            | Self::BorderRightColor
            | Self::BorderTopColor => "currentcolor",
            Self::BorderRadius => "0px",
            Self::BackgroundImage => "none",
            Self::Position => "static",
            Self::ZIndex => "auto",
            Self::Top | Self::Right | Self::Bottom | Self::Left => "auto",
            Self::Float => "none",
            Self::Overflow | Self::OverflowY => "visible",
            Self::OverflowClipMargin => "padding-box",
            Self::LineHeight => "normal",
            Self::LetterSpacing => "normal",
            Self::WordSpacing => "normal",
            Self::WhiteSpace => "normal",
            Self::TextIndent => "0px",
            Self::HangingPunctuation => "none",
            Self::TextTransform => "none",
            Self::TextDecorationLine => "none",
            Self::TextDecorationColor => "currentcolor",
            Self::TextDecorationStyle => "solid",
            Self::TextDecorationThickness => "auto",
            Self::TextShadow => "none",
            Self::OutlineWidth => "0px",
            Self::OutlineStyle => "none",
            Self::OutlineColor => "auto",
            Self::OutlineOffset => "0px",
            Self::BoxShadow => "none",
            Self::OverflowWrap => "normal",
            Self::WordBreak => "normal",
            Self::LineBreak => "auto",
            Self::WrapInside => "auto",
            Self::Contain
            | Self::ContainIntrinsicSize
            | Self::ContainIntrinsicInlineSize
            | Self::ContainIntrinsicBlockSize => "none",
            Self::TextUnderlineOffset => "auto",
            Self::TextDecorationInset => "auto",
            Self::TabSize => "8",
            Self::TextAlignLast => "auto",
            Self::BackgroundRepeat => "repeat",
            Self::BackgroundPosition => "0% 0%",
            Self::BackgroundSize => "auto",
            Self::BackgroundClip => "border-box",
            Self::BackgroundOrigin => "padding-box",
            Self::BackgroundAttachment => "scroll",
            Self::TextBoxTrim => "none",
            Self::Transform => "none",
            Self::TransformStyle => "flat",
            Self::TransformOrigin => "50% 50%",
            Self::WillChange => "auto",
            Self::Translate => "none",
            Self::Rotate => "none",
            Self::Scale => "none",
            Self::OffsetPath => "none",
            Self::OffsetDistance => "0px",
            Self::OffsetRotate => "auto",
            Self::OffsetPosition => "normal",
            Self::OffsetAnchor => "auto",
            Self::CornerShape => "round",
            Self::FlexDirection => "row",
            Self::FlexWrap => "nowrap",
            Self::JustifyContent => "normal",
            Self::AlignItems => "normal",
            Self::AlignContent => "normal",
            Self::Clear => "none",
            Self::Direction => "ltr",
            Self::WritingMode => "horizontal-tb",
            Self::RowGap | Self::ColumnGap => "normal",
            Self::FlexGrow => "0",
            Self::Clip => "auto",
            Self::ClipPath => "none",
            Self::VerticalAlign => "baseline",
            Self::RuleWidth | Self::RowRuleWidth | Self::ColumnRuleWidth => "medium",
            Self::RuleStyle | Self::RowRuleStyle | Self::ColumnRuleStyle => "none",
            Self::RuleColor | Self::RowRuleColor | Self::ColumnRuleColor => "black",
            Self::RuleBreak | Self::RowRuleBreak | Self::ColumnRuleBreak => "normal",
            Self::RowRuleInsetStart
            | Self::RowRuleInsetEnd
            | Self::ColumnRuleInsetStart
            | Self::ColumnRuleInsetEnd
            | Self::RowRuleInsetCapStart
            | Self::RowRuleInsetCapEnd
            | Self::RowRuleInsetJunctionStart
            | Self::RowRuleInsetJunctionEnd
            | Self::ColumnRuleInsetCapStart
            | Self::ColumnRuleInsetCapEnd
            | Self::ColumnRuleInsetJunctionStart
            | Self::ColumnRuleInsetJunctionEnd => "0px",
            Self::RuleOverlap => "row-over-column",
            Self::MinWidth | Self::MaxWidth | Self::MinHeight | Self::MaxHeight => "auto",
            Self::FlexShrink => "1",
            Self::AlignSelf => "auto",
            Self::FlexBasis => "auto",
            Self::BoxSizing => "content-box",
            Self::GridTemplateColumns | Self::GridTemplateRows => "none",
            Self::GridTemplateAreas => "none",
            Self::GridAutoColumns | Self::GridAutoRows => "auto",
            Self::GridAutoFlow => "row",
            Self::GridColumnStart | Self::GridColumnEnd | Self::GridRowStart | Self::GridRowEnd => {
                "auto"
            }
            Self::JustifyItems => "normal",
            Self::JustifySelf => "auto",
            Self::Order => "0",
            Self::ColumnCount | Self::ColumnWidth | Self::ColumnHeight | Self::ColumnWrap => "auto",
            Self::ColumnFill => "balance",
            Self::TextWrap => "wrap",
            Self::UnicodeBidi => "normal",
            Self::BackgroundImage2 => "none",
            Self::BackgroundRepeat2 => "repeat",
            Self::BackgroundPosition2 => "0% 0%",
            Self::BackgroundSize2 => "auto",
            Self::BackgroundClip2 => "border-box",
            Self::BackgroundOrigin2 => "padding-box",
            Self::BackgroundAttachment2 => "scroll",
            Self::ObjectFit => "fill",
            Self::ObjectPosition => "50% 50%",
            Self::ImageRendering => "auto",
            Self::ListStyleImage => "none",
            Self::BorderImageSource => "none",
            Self::MaskImage => "none",
            Self::MaskRepeat => "repeat",
            Self::MaskPosition => "center",
            Self::MaskSize => "auto",
            Self::MaskClip => "border-box",
            Self::MaskOrigin => "border-box",
            Self::MaskComposite => "add",
            Self::MaskMode => "match-source",
            Self::LinkParameters => "none",
            Self::Content => "normal",
            Self::CounterReset | Self::CounterIncrement => "none",
            Self::Quotes => "auto",
            Self::AccentColor => "auto",
            Self::BorderCollapse => "separate",
            Self::BorderSpacing => "0px",
            Self::CaptionSide => "top",
            Self::EmptyCells => "show",
            Self::TableLayout => "auto",
            Self::BreakBefore | Self::BreakAfter | Self::BreakInside => "auto",
            Self::BoxDecorationBreak => "slice",
            Self::Orphans | Self::Widows => "2",
            Self::FitTolerance => "normal",
            Self::GridLanesDirection => "normal",
            Self::GridLanesPack => "normal",
            Self::ListStyleType => "disc",
            Self::ListStylePosition => "outside",
            Self::CounterSet => "none",
            Self::TransformBox => "view-box",
            Self::ShapeOutside => "none",
            Self::ShapeMargin => "0px",
            Self::TextEmphasisStyle => "none",
            Self::TextEmphasisColor => "currentcolor",
            Self::TextEmphasisPosition => "over right",
            Self::Filter => "none",
            Self::BackdropFilter => "none",
            Self::MixBlendMode => "normal",
            Self::Opacity => "1",
            Self::AnimationName => "none",
            Self::AnimationDuration => "0s",
            Self::AnimationTimingFunction => "ease",
            Self::AnimationDelay => "0s",
            Self::AnimationIterationCount => "1",
            Self::AnimationDirection => "normal",
            Self::AnimationFillMode => "none",
            Self::AnimationPlayState => "running",
            Self::LineClamp => "none",
            Self::AnchorName => "none",
            Self::PositionAnchor => "normal",
            Self::PositionArea => "none",
            Self::PositionTryFallbacks => "none",
            Self::PositionTry => "none",
            Self::PositionVisibility => "always",
            Self::AnchorScope => "none",
            Self::TextOverflow => "clip",
            Self::Hyphens => "manual",
            Self::TextOrientation => "mixed",
            Self::TextCombineUpright => "none",
            Self::AlignmentBaseline => "baseline",
            Self::DominantBaseline => "auto",
            Self::ColumnSpan => "none",
            Self::ScrollbarGutter => "auto",
            Self::ScrollbarWidth => "auto",
            Self::BorderTopLeftRadius
            | Self::BorderTopRightRadius
            | Self::BorderBottomRightRadius
            | Self::BorderBottomLeftRadius => "0px",
            Self::FlexLineCount => "normal",
            Self::BorderShape => "none",
            Self::CornerTopLeftShape => "round",
            Self::CornerTopRightShape => "round",
            Self::CornerBottomRightShape => "round",
            Self::CornerBottomLeftShape => "round",
            Self::ColorScheme => "normal",
        }
    }
}
