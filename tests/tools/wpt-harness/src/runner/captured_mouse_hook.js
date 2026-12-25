(function () {
  var state = globalThis[Symbol.for('zip.window.state')];
  var capture = { controller: null, index: 0 };
  state.capturedMouse = capture;
  state.displayCaptureStart = function (controller) {
    var stream = new globalThis.MediaStream();
    var Track = globalThis.MediaStreamTrack;
    if (typeof Track === 'function') stream.addTrack(new Track('video', null));
    capture.controller = controller;
    return stream;
  };
  return 'ok';
})()