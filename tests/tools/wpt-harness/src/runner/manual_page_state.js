(function () {
  var doc = document;
  var marker = doc.querySelector('span.passed') || doc.querySelector('span.failed');
  if (marker) {
    var parent = marker.parentElement || doc.getElementById('action');
    var text = parent ? String(parent.textContent || '') : '';
    return (marker.getAttribute('class') === 'passed' ? 'PASS|' : 'FAIL|') + text;
  }
  return 'WAIT|';
})()