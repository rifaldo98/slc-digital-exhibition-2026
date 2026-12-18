"""Build the exhibition index from the grade folders beside this directory."""
import hashlib
import json
import os
import re
import stat
import tempfile
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote

DASHBOARD = Path(__file__).resolve().parent
SOURCE = DASHBOARD.parent
CATALOG = DASHBOARD / "catalog.json"
CLASS = re.compile(r"Project\s+Smt\s*1_\s*Grade\s*(7|8|9|10|11|12)\s+(Red|White)_2026", re.I)
KINDS = {
    "image": "jpg jpeg jfif png webp gif svg",
    "document": "pdf doc docx txt",
    "presentation": "ppt pptx",
    "spreadsheet": "xls xlsx csv",
    "web": "html htm css js",
    "video": "mp4 webm",
    "audio": "mp3 wav mpeg",
}
TYPE = {ext: kind for kind, extensions in KINDS.items() for ext in extensions.split()}
DOCUMENT_TYPES = {"pdf", "doc", "docx", "ppt", "pptx"}
GROUP_POSTER = re.compile(
    r"slc_(?P<subject>.+)_(?P<owner>[^\W\d_]+)s_group(?:_g\d+(?:_red|_white)?)?_qr", re.I
)
COVER = re.compile("cover|thumbnail|preview|poster|title", re.I)
# These are collection headings in the supplied tree. Spelling variants are
# matched here only. The catalog and URLs preserve every original name.
SHELF = re.compile(
    r"subject projects?|co[ -]?cur+ic+ul+ar(?: projects?)?|hinnovate|hinovate|"
    r"(?:porject |project )?websites?(?: g(?:rade)?\s*\d+\s*(?:white|red)?)?|"
    r"bio art|el|sociology|students?|projects|submissions", re.I
)
SUPPORT = re.compile(
    r"(?:assets?|css|js|scripts?|images?|img|pictures?|photos?|audio|videos?|media|"
    r"poster|data|presentation[_ ]?report|reports?|documents?|src|fonts?|files?)", re.I
)


def disk_path(path):
    """Use extended-length paths even on Windows without the long-path policy."""
    name = str(path.absolute())
    if os.name != "nt" or name.startswith("\\\\?\\"):
        return path
    return Path("\\\\?\\UNC\\" + name[2:] if name.startswith("\\\\") else "\\\\?\\" + name)


def linked(info):
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & 0x400)


def sort_key(path):
    return path.name.casefold(), path.name


class PageTitle(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_title = False
        self.parts = []
        self.frames = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self.in_title = True
        if tag == "frameset":
            self.frames = True

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.parts.append(data)


def file_record(path, root):
    relative = path.relative_to(root).as_posix()
    ext = path.suffix[1:].lower()
    info = path.stat()
    with path.open("rb") as stream:
        data = stream.read(65536 if ext in ("html", "htm") else 1)
    record = dict(name=path.name, type=ext, kind=TYPE.get(ext, "other"),
                  size=info.st_size, modified=info.st_mtime_ns // 1000000,
                  url="/" + quote(relative))
    if ext in DOCUMENT_TYPES:
        record["documentId"] = hashlib.sha256(relative.encode()).hexdigest()[:24]
    if ext in ("html", "htm"):
        page = PageTitle()
        try:
            page.feed(data.decode("utf-8-sig", errors="replace"))
        except (ValueError, AssertionError):
            pass  # A malformed student page is still a real project file.
        title = " ".join("".join(page.parts).split())
        if title and len(title) <= 200 and "\ufffd" not in title:
            record["pageTitle"] = title
        if page.frames:
            record["frameset"] = True
    return record


def priority(item):
    ext = item["type"]
    if ext in ("html", "htm"):
        if Path(item["name"]).stem.lower() == "index":
            return 0
        return 1 if item.get("frameset") else 2 if item.get("pageTitle") else 3
    if ext == "pdf":
        # Prefer the exhibit over supporting files inside a team's Data folder.
        return 11 if item["path"].lower().startswith("data/") else 4
    return {"video": 5, "presentation": 6, "image": 7, "document": 8,
            "spreadsheet": 9, "audio": 10, "web": 11}.get(item["kind"], 12)


class Scanner:
    def __init__(self, source):
        self.root = disk_path(source)
        self.warnings = []
        self.empty = []

    def warn(self, path, reason):
        label = str(path.relative_to(self.root)).encode("utf-8", "replace").decode()
        self.warnings.append(f"{label} ({reason})")

    def children(self, directory):
        folders, files = [], []
        try:
            paths = sorted(directory.iterdir(), key=sort_key)
        except OSError as exc:
            if directory == self.root:
                raise
            self.warn(directory, type(exc).__name__)
            return folders, files
        for p in paths:
            if directory == self.root and not CLASS.fullmatch(p.name):
                continue
            if p.name.startswith((".", "~$")) or p.name.lower() in ("desktop.ini", "thumbs.db"):
                continue
            try:
                p.name.encode("utf-8")
                info = p.lstat()
                if linked(info):
                    self.warn(p, "link skipped")
                elif stat.S_ISDIR(info.st_mode):
                    folders.append(p)
                elif stat.S_ISREG(info.st_mode):
                    files.append(p)
            except (OSError, UnicodeError) as exc:
                self.warn(p, type(exc).__name__)
        if not folders and not files and directory != self.root:
            self.empty.append(directory.relative_to(self.root).as_posix())
        return folders, files

    def contents(self, folders, files):
        yield from files
        for folder in folders:
            yield from self.contents(*self.children(folder))

    def project(self, entry, paths, group, single=False):
        files = []
        for path in paths:
            try:
                item = file_record(path, self.root)
                item["path"] = path.name if single else path.relative_to(entry).as_posix()
                files.append(item)
            except (OSError, UnicodeError) as exc:
                self.warn(path, type(exc).__name__)
        if not files:
            return
        images = [f for f in files if f["kind"] == "image" and f["size"]]
        # A poster subdirectory is used by one of the multi-part research teams.
        cover = min(images, key=lambda f: (not COVER.search(f["name"]),
                                            not COVER.search(f["path"])), default=None)
        files.sort(key=priority)
        main = files[0]
        title = main.get("pageTitle") or Path(main["name"]).stem
        if not single and len(files) > 1 and "pageTitle" not in main:
            title = entry.name
        # Hinovate teams have a directory of underscore-separated names.
        # Keep the source labels intact and derive separate display fields.
        members = []
        team_name = ""
        hinovate = entry.parent.name.casefold() in ("hinovate", "hinnovate")
        if single and hinovate and main["kind"] == "image":
            # Examples use "_edgars_group_qr" and "_arias_group_g9_red_qr".
            poster = GROUP_POSTER.fullmatch(entry.stem)
            if poster:
                name = poster["owner"].capitalize()
                team_name = f"{name}'s Group"
                words = poster["subject"].split("_")
                title = " ".join(word.lower() if i and word.lower() in ("and", "of", "the")
                                 else word.capitalize() for i, word in enumerate(words))
        elif not single and hinovate:
            parts = [name.strip() for name in entry.name.split("_")]
            if len(parts) > 1 and all(name.isalpha() for name in parts):
                members = [name[0].upper() + name[1:] for name in parts]
                poster = re.fullmatch(r"slc_(.+)_g\d+_(?:red|white)_qr",
                                      Path(main["name"]).stem, re.I)
                if poster:
                    title = poster[1].replace("_", " ").title()
        relative = entry.relative_to(self.root).as_posix()
        group["projects"].append({
            "id": hashlib.sha256(relative.encode()).hexdigest()[:20],
            "grade": group["grade"], "group": group["group"],
            "title": title, "student": entry.name if not single else entry.parent.name,
            "members": members, "teamName": team_name,
            "source": relative, "isSingleFile": single,
            "thumbnail": cover["url"] if cover else None,
            "fileCount": len(files), "extensions": sorted({f["type"] for f in files}),
            "files": files,
        })

    def collection(self, folder, group, class_root=False, student=False):
        folders, files = self.children(folder)
        name = folder.name.strip("_ ")
        website_shelf = bool(SHELF.fullmatch(name) and "website" in name.lower())
        # A student's web directory may itself contain ZIPs, nested sites and assets.
        # Keep supporting folders together even if the project root has no files.
        container = class_root or (not student and (
            SHELF.fullmatch(name) or (not files and len(folders) > 1
                                      and not any(SUPPORT.fullmatch(p.name) for p in folders))
        ))
        if not container:
            self.project(folder, self.contents(folders, files), group)
            return
        for path in files:
            self.project(path, [path], group, single=True)
        for child in folders:
            self.collection(child, group, student=website_shelf)

    def scan(self):
        grades = []
        for folder in self.children(self.root)[0]:
            match = CLASS.fullmatch(folder.name)
            group = dict(grade=int(match[1]), group=match[2].title(),
                         folderName=folder.name, projects=[])
            self.collection(folder, group, class_root=True)
            grades.append(group)
        grades.sort(key=lambda g: (g["grade"], g["group"]))
        projects = [p for g in grades for p in g["projects"]]
        return dict(generatedAt=datetime.now(timezone.utc).isoformat(),
                    sourceDirectory=self.root.name, grades=grades,
                    projectCount=len(projects), fileCount=sum(p["fileCount"] for p in projects),
                    emptyFolders=self.empty, warnings=self.warnings)


def generate(source=SOURCE, output=CATALOG):
    catalog = Scanner(source).scan()
    # A refresh cannot expose a partly written JSON file to another browser.
    temp = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", delete=False,
                                       dir=output.parent, suffix=".tmp")
    try:
        with temp:
            json.dump(catalog, temp, ensure_ascii=False, indent=2)
            temp.write("\n")
        os.replace(temp.name, output)
    finally:
        if os.path.exists(temp.name):
            os.unlink(temp.name)
    print(f'{len(catalog["grades"])} classes, {catalog["projectCount"]} projects, '
          f'{catalog["fileCount"]} files, {len(catalog["emptyFolders"])} empty folders, '
          f'{len(catalog["warnings"])} warnings.', flush=True)
    return catalog


if __name__ == "__main__":
    try:
        generate()
    except OSError as error:
        raise SystemExit(f"Could not generate catalog. Check folder access. {error}")
