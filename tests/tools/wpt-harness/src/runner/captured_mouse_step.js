(function () {
  var state = globalThis[Symbol.for('zip.window.state')];
  var capture = state.capturedMouse;
  if (!capture) return 'missing';
  if (!capture.controller) {
    var button = document.getElementById('start_capture');
    if (!button || button.disabled || typeof button.click !== 'function') return 'wait';
    state.userActivationActive = true;
    state.userInitiatedClick = true;
    try { button.click(); } finally { state.userInitiatedClick = false; }
    return 'clicked';
  }
  var width = Number(globalThis.outerWidth) || 1024;
  var height = Number(globalThis.outerHeight) || 768;
  if (!capture.sequence) {
    capture.sequence = [
      [0, 0], [width, 0], [width, height], [0, height],
      [Math.floor(width / 2), Math.floor(height / 2)], [-1, -1], [1, 1]
    ];
  }
  var point = capture.sequence[capture.index % capture.sequence.length];
  capture.index += 1;
  var event = new globalThis.CapturedMouseEvent('capturedmousechange', {
    surfaceX: point[0], surfaceY: point[1]
  });
  capture.controller.dispatchEvent(event);
  return 'event';
})()