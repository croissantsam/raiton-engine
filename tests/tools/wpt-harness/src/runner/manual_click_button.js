(function () {
  var state = globalThis[Symbol.for('zip.window.state')];
  var button = document.getElementById('color');
  if (!button) return 'missing';
  if (state) state.userActivationActive = true;
  try {
    if (state) state.userInitiatedClick = true;
    button.click();
  } finally {
    if (state) state.userInitiatedClick = false;
  }
  return 'ok';
})()