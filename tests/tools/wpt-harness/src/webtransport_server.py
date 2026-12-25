"""Starts the WPT WebTransport over HTTP/3 server for one harness run.

Usage: webtransport_server.py ROOT PORT CERT KEY

ROOT is the `tests/wpt` checkout. The server reads the handlers of
`webtransport/handlers/` below it and answers on 127.0.0.1:PORT/UDP.
"""

import logging
import sys
import threading
import time

root, port, cert, key = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
sys.path.insert(0, root)
sys.path.insert(0, root + "/tools")
sys.path.insert(0, root + "/tools/webtransport")
from tools import localpaths  # noqa: F401
from webtransport.h3.webtransport_h3_server import WebTransportH3Server, WebTransportSession

class MemoryStash:
    """In-process stash shared by the handlers of the WebTransport server."""

    def __init__(self, default_path='/webtransport/handlers'):
        self.default_path = default_path
        self.lock = threading.Lock()
        self.data = {}

    def _key(self, key, path=None):
        if isinstance(key, str):
            key = key.encode()
        if path is None:
            path = self.default_path
        if isinstance(path, str):
            path = path.encode()
        return (path, key)

    def take(self, key, path=None):
        with self.lock:
            return self.data.pop(self._key(key, path), None)

    def put(self, key, value, path=None):
        if value is None:
            raise ValueError('SharedStash value may not be set to None')
        with self.lock:
            self.data[self._key(key, path)] = value

    def set(self, key, value, path=None):
        self.put(key, value, path)

    def delete(self, key, path=None):
        with self.lock:
            self.data.pop(self._key(key, path), None)


logging.basicConfig(level=logging.WARNING)
server = WebTransportH3Server(
    host="127.0.0.1",
    port=port,
    doc_root=root,
    cert_path=cert,
    key_path=key,
    logger=logging.getLogger("zip-webtransport"),
)
_shared_stash = MemoryStash()
WebTransportSession.stash = property(lambda self: _shared_stash)
server.start()
print("ready", flush=True)
try:
    while True:
        time.sleep(3600)
except KeyboardInterrupt:
    server.stop()
