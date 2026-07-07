#!/usr/bin/env python3
"""Static dev server with caching disabled (so edits show on reload)."""
import http.server
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        super().end_headers()

    def do_PUT(self):
        # Dev convenience: let the page upload screenshots into docs/.
        import os
        path = self.path.lstrip('/')
        if not (path.startswith('docs/') and path.endswith(('.png', '.jpg'))
                and '..' not in path):
            self.send_error(403)
            return
        length = int(self.headers.get('Content-Length', 0))
        if length > 20_000_000:
            self.send_error(413)
            return
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f:
            f.write(self.rfile.read(length))
        self.send_response(201)
        self.end_headers()


if __name__ == '__main__':
    import os
    port = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get('PORT', 8873))
    http.server.ThreadingHTTPServer(('127.0.0.1', port), NoCacheHandler).serve_forever()
