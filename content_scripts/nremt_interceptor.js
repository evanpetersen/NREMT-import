// Runs in the page's MAIN world at document_start — wraps fetch and XHR to
// capture the Bearer token before the SPA's own code runs.
if (!window.__nremtInterceptorLoaded) {
  window.__nremtInterceptorLoaded = true;

  function _nremtCapture(value) {
    if (value && typeof value === 'string' && value.indexOf('Bearer ') === 0) {
      window.__nremtToken = value.slice(7);
    }
  }

  var _origFetch = window.fetch;
  window.fetch = function (input, init) {
    if (init && init.headers) {
      var h = init.headers;
      _nremtCapture(typeof h.get === 'function'
        ? (h.get('Authorization') || h.get('authorization'))
        : (h['Authorization'] || h['authorization']));
    }
    return _origFetch.apply(this, arguments);
  };

  var _origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (name.toLowerCase() === 'authorization') _nremtCapture(value);
    return _origSetHeader.apply(this, arguments);
  };
}
