(function () {
  var button = document.getElementById('continue');
  if (!button || typeof button.click !== 'function') return 'missing';
  button.click();
  return 'ok';
})()