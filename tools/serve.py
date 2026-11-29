#!/usr/bin/env python3
"""ローカル開発サーバー / Local dev server.

静的ファイルを配信し、README 用スクリーンショットを POST /save?name=xxx.png で
docs/img/ に保存します。 Serves the repo statically and accepts canvas captures
(data URLs) at POST /save?name=xxx.png, writing them to docs/img/.

    python3 tools/serve.py   # → http://localhost:8931
"""
import base64, http.server, os, re, sys, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "img")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        url = urllib.parse.urlparse(self.path)
        name = urllib.parse.parse_qs(url.query).get("name", [""])[0]
        if url.path != "/save" or not re.fullmatch(r"[\w\-/]+\.png", name) or ".." in name:
            self.send_error(400)
            return
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        data = base64.b64decode(body.split(",", 1)[1])
        path = os.path.join(OUT, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8931
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
