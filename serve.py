#!/usr/bin/env python3
"""Dev server for MemoryBridge — never caches, so edits show on plain refresh."""
import http.server, functools

class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Expires', '0')
        super().end_headers()
    def log_message(self, *a):
        pass

if __name__ == '__main__':
    port = 9001
    http.server.ThreadingHTTPServer(
        ('', port),
        functools.partial(NoCacheHandler, directory='.')
    ).serve_forever()
