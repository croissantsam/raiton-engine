(function () {
  var element = document.getElementById(__ZIP_ID__);
  if (!element || typeof element.focus !== 'function') return 'missing';
  element.focus();
  return 'ok';
})()