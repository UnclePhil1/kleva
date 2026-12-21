"""Local dev server. Serves real files, and sends every other path
(like /admin or /guides/kitchen-gas-safety) to index.html so clean URLs work.
Run:  python3 server.py   then open http://localhost:5178"""
import http.server, os, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5178

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def send_head(self):
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        if not os.path.isfile(os.path.join(ROOT, path.lstrip("/"))):
            self.path = "/index.html"
        return super().send_head()

http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
