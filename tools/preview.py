"""Serve the simulator and public files on loopback only."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import mimetypes

ROOT = Path(__file__).resolve().parents[1]


class Preview(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/sim.js":
            file = ROOT / "tools/sim.js"
        elif self.path in ("/", "/style.css", "/art.js", "/app.js"):
            file = ROOT / "data" / (self.path[1:] or "index.html")
        else:
            return self.send_error(404)
        if not file.is_file():
            return self.send_error(404)
        data = file.read_bytes().replace(b'<script defer src="/app.js">',
                                         b'<script defer src="/sim.js"></script><script defer src="/app.js">')
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(file)[0] or "text/plain")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    print("Valhalla simulation at http://127.0.0.1:8080")
    ThreadingHTTPServer(("127.0.0.1", 8080), Preview).serve_forever()
