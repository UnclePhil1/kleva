"""Local dev server. Serves real files, and sends every other path
(like /admin or /guides/kitchen-gas-safety) to index.html so clean URLs work.
Run:  python3 server.py   then open http://localhost:5178

/api/geo copies what Vercel does online. To pretend you're in another country:
  GEO_COUNTRY=NG python3 server.py"""
import http.server, json, os, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5178

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/api/geo":
            body = json.dumps({"country": os.environ.get("GEO_COUNTRY", "").upper()}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def send_head(self):
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        if not os.path.isfile(os.path.join(ROOT, path.lstrip("/"))):
            self.path = "/index.html"
        return super().send_head()

http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
