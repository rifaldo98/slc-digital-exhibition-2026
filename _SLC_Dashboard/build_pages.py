"""Prepare local Git worktrees for the approved exhibition. Never push automatically."""
import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path
from urllib.parse import unquote

from generate_catalog import DASHBOARD, SOURCE, Scanner, disk_path, linked
from office_preview import OFFICE_TYPES, office_pdf

ASSETS = ("index.html", "app.js", "styles.css", "document-viewer.js", "exhibition.png")
TOOLS = ("generate_catalog.py", "launch_dashboard.py", "office_preview.py",
         "start_dashboard.bat", "build_pages.py", "README.md")
WEB_POLICY = b"""<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob: 'unsafe-inline';
img-src 'self' data: blob: https:; frame-src 'self'; connect-src 'none'; object-src 'none';
base-uri 'none'; form-action 'none'">"""


def check_worktree(folder, branch):
    def git(*args):
        return subprocess.check_output(["git", "-C", str(folder), *args],
                                       encoding="utf-8").strip()

    if (not (folder / ".git").exists() or linked(folder.lstat())
            or Path(git("rev-parse", "--show-toplevel")) != folder
            or git("branch", "--show-current") != branch):
        raise SystemExit(f"Expected a {branch} worktree at {folder}")
    if git("status", "--porcelain"):
        raise SystemExit(f"Review and commit any pending changes in {folder} first.")
    return set(git("ls-files", "-z").rstrip("\0").split("\0")) - {""}


def build(site):
    folder = DASHBOARD / ("pages-site" if site else "github-pages")
    existing = check_worktree(folder, "gh-pages" if site else "main")
    catalog = Scanner(SOURCE).scan()
    if catalog["warnings"] or not catalog["fileCount"]:
        raise SystemExit("Incomplete scan. Check the local dashboard before publishing.")
    output = disk_path(folder)
    written = set()

    def destination(relative):
        relative = Path(relative)
        if relative.anchor or ".." in relative.parts or any(
                part.lower() in (".git", ".github") for part in relative.parts):
            raise ValueError("Unexpected publication path")
        path = output / relative
        for parent in (path, *path.parents):
            if parent == output:
                break
            if parent.exists() and linked(parent.lstat()):
                raise ValueError("Unexpected link in output")
        path.parent.mkdir(parents=True, exist_ok=True)
        written.add(relative.as_posix())
        return path

    def copy(src, relative):
        if linked(src.lstat()) or src.stat().st_size > 100 * 1024 ** 2:
            raise ValueError(f"Cannot publish {src.name}")
        shutil.copyfile(src, destination(relative))

    assets = list(ASSETS)
    for directory in ("fonts", "pdfjs"):
        assets.extend(p.relative_to(DASHBOARD).as_posix()
                      for p in (DASHBOARD / directory).rglob("*")
                      if p.is_file() and not p.name.startswith("."))
    prefix = "" if site else "_SLC_Dashboard/"
    for name in assets:
        copy(DASHBOARD / name, prefix + name)

    if site:
        destination(".nojekyll").write_bytes(b"")
        index = destination("index.html")
        html = index.read_text(encoding="utf-8")
        html = html.replace('<html lang="en">', '<html lang="en" data-static>', 1)
        html = html.replace(" Local files work offline.", "")
        if "data-static" not in html:
            raise ValueError("Missing static site marker")
        index.write_text(html, encoding="utf-8")
    else:
        for name in TOOLS:
            copy(DASHBOARD / name, prefix + name)
        destination(".gitattributes").write_text("* -text\n", encoding="utf-8")
        destination(".gitignore").write_text(
            "__pycache__/\n*.pyc\n/_SLC_Dashboard/.previews/\n/_SLC_Dashboard/catalog.json\n"
            "/_SLC_Dashboard/github-pages/\n/_SLC_Dashboard/pages-site/\n", encoding="utf-8")
        destination("README.md").write_text(
            "# SLC Digital Exhibition 2026\n\nHighfield Bekasi · Panen Karya\n\n"
            "[Open the exhibition](https://rifaldo98.github.io/slc-digital-exhibition-2026/)\n\n"
            "This branch contains the original submissions and the local exhibition software. "
            "The `gh-pages` branch hosts the browser version.\n\n"
            "[Local setup and publishing guide](_SLC_Dashboard/README.md)\n", encoding="utf-8")

    for group in catalog["grades"]:
        for project in group["projects"]:
            if site and project["thumbnail"]:
                project["thumbnail"] = "." + project["thumbnail"]
            for file in project["files"]:
                relative = unquote(file["url"][1:])
                original = disk_path(SOURCE / relative)
                if not site:
                    copy(original, relative)
                    continue
                file["url"] = "." + file["url"]
                if file["type"] in ("htm", "html"):
                    # Keep relative links intact. Only the preview gets the web policy.
                    page, count = re.subn(rb"<head\b[^>]*>", lambda m: m[0] + WEB_POLICY,
                                          original.read_bytes(), count=1, flags=re.I)
                    if not count:
                        page = WEB_POLICY + page
                    destination(relative).write_bytes(page)
                    file["downloadUrl"] = file["url"] + ".txt"
                    copy(original, relative + ".txt")
                else:
                    copy(original, relative)
                if file["type"] == "pdf":
                    file["previewUrl"] = file["url"]
                elif file["type"] in OFFICE_TYPES:
                    preview = office_pdf(original)
                    with preview.open("rb") as stream:
                        if stream.read(5) != b"%PDF-":
                            raise ValueError("Invalid Office preview")
                    file["previewUrl"] = f"previews/{preview.name}"
                    copy(preview, file["previewUrl"])
                file.pop("modified", None)

    if site:
        for key in ("sourceDirectory", "emptyFolders", "generatedAt"):
            catalog.pop(key, None)
        destination("catalog.json").write_text(
            json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    stale = existing - written
    if stale:
        raise SystemExit(f"Review obsolete files in the publication copy before committing: {sorted(stale)}")
    size = sum((output / name).stat().st_size for name in written)
    if site and size > 1_000_000_000:
        raise SystemExit("Site exceeds the GitHub Pages size limit.")
    print(f'{folder.name}: {catalog["projectCount"]} projects, {catalog["fileCount"]} submissions, '
          f'{len(written)} files, {size / 1024**2:.1f} MiB')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=["source", "site"])
    build(parser.parse_args().target == "site")
