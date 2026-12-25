(function () {
  var element = __ZIP_ELEMENT__;
  if (!element) return '';
  var style = null;
  try { style = getComputedStyle(element); } catch (error) {}
  var value = '';
  if (style) {
    try { value = String(style.getPropertyValue('background-color') || ''); } catch (error) {}
    if (!value) { try { value = String(style.backgroundColor || ''); } catch (error) {} }
  }
  if (!value) {
    try { value = String((element.style && element.style.backgroundColor) || ''); } catch (error) {}
  }
  return value;
})()