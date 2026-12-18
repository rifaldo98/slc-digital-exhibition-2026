"""Loopback-only exhibition server. Run with Python 3 or start_dashboard.bat."""
import argparse
import json
import mimetypes
import os
import re
import socket
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlsplit

from generate_catalog import DASHBOARD, SOURCE, disk_path, generate, linked
from office_preview import OFFICE_TYPES, PreviewError, office_pdf

HOME = "/_SLC_Dashboard/"
STATIC = {"index.html", "styles.css", "app.js", "document-viewer.js", "exhibition.png",
          "fonts/dm-sans.woff2", "fonts/montserrat.woff2",
          "fonts/playfair.woff2", "fonts/playfair-italic.woff2"}
STATIC.update(p.relative_to(DASHBOARD).as_posix() for p in (DASHBOARD / "pdfjs").glob("*/*")
              if p.suffix in (".mjs", ".js", ".wasm", ".pfb", ".ttf", ".bcmap", ".icc"))
MIME = {
    "mjs": "text/javascript", "wasm": "application/wasm",
    "html": "text/html", "htm": "text/html", "css": "text/css",
    "js": "text/javascript", "woff2": "font/woff2", "webp": "image/webp",
    "pdf": "application/pdf", "svg": "image/svg+xml", "jfif": "image/jpeg",
    "mp4": "video/mp4", "webm": "video/webm", "mp3": "audio/mpeg",
    "mpeg": "audio/mpeg", "wav": "audio/wav", "txt": "text/plain",
}


class Exhibition(ThreadingHTTPServer):
    request_queue_size = 32
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def __init__(self, port, catalog):
        super().__init__(("127.0.0.1", port), Handler)
        self.origin = f"http://127.0.0.1:{self.server_port}"
        self.lock = threading.Lock()
        self.install(catalog)

    def install(self, catalog):
        # Publish a consistent catalog and allowlist together after each scan.
        files = {}
        documents = {}
        for group in catalog["grades"]:
            for project in group["projects"]:
                for item in project["files"]:
                    url = unquote(item["url"])
                    document_id = item.get("documentId")
                    files[url.casefold()] = (url[1:], item["kind"], document_id)
                    if document_id:
                        documents[document_id] = url
        self.snapshot = (json.dumps(catalog).encode(), files, documents)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Keep student names and filenames out of the terminal.

    def end_headers(self):
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def valid_host(self):
        return self.headers.get("Host") in (f"127.0.0.1:{self.server.server_port}",
                                             f"localhost:{self.server.server_port}")

    def send_json(self, data):
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def do_POST(self):
        if not self.valid_host() or self.headers.get("Origin") != "http://" + self.headers["Host"]:
            return self.send_error(403)
        if self.path == "/api/document":
            if self.headers.get("X-Exhibition") != "preview":
                return self.send_error(403)
            return self.serve_file(self.headers.get("X-Document-Id", ""))
        if self.path != "/api/refresh":
            return self.send_error(404)
        if self.headers.get("X-Exhibition") != "refresh":
            return self.send_error(403)
        try:
            with self.server.lock:
                self.server.install(generate())
            self.send_json(self.server.snapshot[0])
        except OSError:
            self.send_error(500, "Scan failed. Check folder access and retry.")

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        self.serve_file()

    def serve_file(self, preview_id=None):
        try:
            self.serve(preview_id)
        except PreviewError:
            self.send_error(503, "The local Office preview is unavailable")
        except (ConnectionError, TimeoutError):
            pass  # The browser closed a preview or sought to a new video position.
        except (OSError, ValueError, UnicodeError):
            self.send_error(404, "File unavailable. Refresh projects and try again.")

    def serve(self, preview_id):
        if not self.valid_host():
            return self.send_error(403)
        request = urlsplit(self.path)
        data, files, documents = self.server.snapshot
        preview = preview_id is not None
        if preview:
            path = documents.get(preview_id)
            if not path:
                return self.send_error(404)
        else:
            path = unquote(request.path, errors="strict")
        if path in ("/", HOME.rstrip("/")):
            self.send_response(302)
            self.send_header("Location", HOME)
            self.end_headers()
            return
        if path == HOME + "catalog.json":
            return self.send_json(data)
        if path == HOME:
            path += "index.html"
        # Support previously opened dashboards while they refresh.
        legacy_preview = path.startswith("/api/preview/")
        if legacy_preview:
            if self.headers.get("X-Exhibition") != "preview":
                return self.send_error(403)
            path = path[len("/api/preview"):]
        download = request.query == "download=1"
        if path.startswith(HOME) and path[len(HOME):] in STATIC:
            relative, kind = path[1:], "dashboard"
        else:
            item = files.get(path.casefold())
            if not item:
                return self.send_error(404)
            relative, kind, document_id = item
            # A browser opening an old direct document URL should land in the
            # reader even if its PDF preference is "always download".
            navigating = (self.headers.get("Sec-Fetch-Mode") == "navigate"
                          or "text/html" in self.headers.get("Accept", ""))
            if document_id and navigating and not (preview or legacy_preview or download):
                self.send_response(302)
                self.send_header("Location", HOME + "#document-" + document_id)
                self.end_headers()
                return

        # Only use filesystem components from the scanner, never from the request.
        file = disk_path(SOURCE)
        for part in relative.split("/"):
            file /= part
            if linked(file.lstat()):
                return self.send_error(404)
        ext = file.suffix[1:].lower()
        if legacy_preview or (preview and ext in OFFICE_TYPES):
            if ext not in OFFICE_TYPES:
                return self.send_error(404)
            file = office_pdf(file)
            ext, kind = "pdf", "document"
        mime = MIME.get(ext) or mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        with file.open("rb") as stream:
            size = os.fstat(stream.fileno()).st_size
            start, end = 0, size - 1
            requested = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
            if requested and any(requested.groups()):
                if requested[1]:
                    start = int(requested[1])
                    if requested[2]:
                        end = min(int(requested[2]), end)
                else:
                    start = max(0, size - int(requested[2]))
                if start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.end_headers()
                    return
                self.send_response(206)
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            else:
                self.send_response(200)
            if kind == "dashboard":
                self.send_header("Content-Security-Policy",
                                 "default-src 'self'; object-src 'none'; base-uri 'none'; "
                                 "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; "
                                 "font-src 'self' blob: data:; img-src 'self' blob: data:; "
                                 "frame-ancestors 'none'; form-action 'none'")
            elif preview:
                # PDF.js reads a binary response to a local POST. The browser
                # never navigates to a PDF or invokes its native download handler.
                mime = "application/octet-stream"
            elif download:
                self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + quote(file.name))
            elif ext == "pdf":
                self.send_header("Content-Disposition", "inline")
            elif ext in ("html", "htm", "svg"):
                origin = "http://" + self.headers["Host"]
                # Only student web pages may fetch external images. Keep scripts,
                # frames, form submissions and API requests under the local policy.
                image_policy = f"img-src {origin} data: blob: https:; " if ext in ("html", "htm") else ""
                self.send_header("Content-Security-Policy",
                                 f"sandbox allow-scripts allow-modals; default-src {origin} data: blob: 'unsafe-inline'; "
                                 f"{image_policy}"
                                 f"frame-src {origin}; connect-src {origin}; object-src 'none'; "
                                 "base-uri 'none'; form-action 'none'")
                self.send_header("X-DNS-Prefetch-Control", "off")
            elif kind in ("other", "presentation", "spreadsheet") or ext in ("doc", "docx"):
                self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + quote(file.name))
            self.send_header("Content-Type", mime)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(end - start + 1))
            self.end_headers()
            if self.command == "HEAD":
                return
            stream.seek(start)
            remaining = end - start + 1
            while remaining:
                block = stream.read(min(remaining, 256 * 1024))
                if not block:
                    break
                self.wfile.write(block)
                remaining -= len(block)


def start_server(port=8765):
    catalog = generate()
    try:
        return Exhibition(port, catalog)
    except OSError:
        print(f"Port {port} unavailable. Selecting an available port.")
        return Exhibition(0, catalog)


def main():
    parser = argparse.ArgumentParser(description="SLC Digital Exhibition 2026")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with start_server(args.port) as server:
        url = server.origin + HOME
        print(f"\nSLC Digital Exhibition 2026\n{url}\n"
              "Keep this window open. Press Ctrl+C to stop.\n", flush=True)
        if not args.no_browser:
            try:
                webbrowser.open_new_tab(url)
            except (OSError, webbrowser.Error):
                print("Please open the address above in your browser.")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("Exhibition stopped.")


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        raise SystemExit(f"Could not start the exhibition. {error}")
