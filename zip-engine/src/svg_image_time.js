(function () {
  var root = document.documentElement;
  if (!root || typeof root.pauseAnimations !== 'function') return;
  root.pauseAnimations();
  root.setCurrentTime(__ZIP_TIME__);
})()