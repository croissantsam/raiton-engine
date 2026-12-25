(function () {
  var uri = document.getElementById('uri');
  var annotation = document.getElementById('annotation');
  var button = document.getElementById('endpoint-submit-button');
  if (!uri || !annotation || !button) {
    throw new Error('annotation-protocol diagnostic: form controls not found');
  }
  uri.value = '__ZIP_CONTAINER__';
  annotation.value = '__ZIP_ANNOTATION__';
  button.click();
})();