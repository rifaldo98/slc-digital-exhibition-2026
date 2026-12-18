"""Local PDF copies of Office submissions for the exhibition viewer."""
import hashlib
import os
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path

from generate_catalog import DASHBOARD, linked

OFFICE_TYPES = {"doc", "docx", "ppt", "pptx"}
CACHE = DASHBOARD / ".previews"
EXPORT_LOCK = threading.Lock()

# Office receives a disposable local copy. Never open the student's actual path
# in Word or PowerPoint, including for read-only access or temporary lock files.
EXPORT = r"""
$ErrorActionPreference = 'Stop'
$source = $env:SLC_DOCUMENT
$target = $env:SLC_PDF
$app = $null
$document = $null
$noSave = 0
$yes = $true
$no = $false
$word = [IO.Path]::GetExtension($source) -in '.doc','.docx'
try {
    if ($word) {
        $app = New-Object -ComObject Word.Application
        $app.Visible = $false
        $app.DisplayAlerts = 0
        $app.AutomationSecurity = 3
        $updateLinks = $app.Options.UpdateLinksAtOpen
        try {
            $app.Options.UpdateLinksAtOpen = $false
            $document = $app.Documents.Open([ref]$source, [ref]$no, [ref]$yes, [ref]$no)
        } finally {
            $app.Options.UpdateLinksAtOpen = $updateLinks
        }
        $document.ExportAsFixedFormat($target, 17)
    } else {
        $existing = Get-Process -Name POWERPNT -ErrorAction SilentlyContinue
        $app = New-Object -ComObject PowerPoint.Application
        $security = $app.AutomationSecurity
        $alerts = $app.DisplayAlerts
        try {
            $app.AutomationSecurity = 3
            $app.DisplayAlerts = 1
            $document = $app.Presentations.Open($source, -1, -1, 0)
            $document.SaveAs($target, 32)
        } finally {
            $app.AutomationSecurity = $security
            $app.DisplayAlerts = $alerts
        }
    }
} finally {
    if ($document) {
        if ($word) { $document.Close([ref]$noSave) } else { $document.Close() }
        [void][Runtime.InteropServices.Marshal]::ReleaseComObject($document)
    }
    if ($app) {
        if ($word) { $app.Quit([ref]$noSave) }
        elseif (!$existing -and $app.Presentations.Count -eq 0) { $app.Quit() }
        [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
    }
}
"""


class PreviewError(Exception):
    pass


def office_pdf(source: Path):
    ext = source.suffix.lower()
    if ext[1:] not in OFFICE_TYPES:
        raise PreviewError("Unsupported format")
    digest = hashlib.sha256(ext.encode("ascii"))
    with source.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    with EXPORT_LOCK:
        CACHE.mkdir(exist_ok=True)
        if linked(CACHE.lstat()):
            raise PreviewError("Invalid preview directory")
        target = CACHE / (digest.hexdigest() + ".pdf")
        if target.is_file() and not linked(target.lstat()):
            return target
        if os.name != "nt":
            raise PreviewError("Office export requires Windows")
        with tempfile.TemporaryDirectory(dir=CACHE) as folder:
            local = Path(folder) / ("input" + ext)
            pdf = Path(folder) / "preview.pdf"
            shutil.copyfile(source, local)
            env = dict(os.environ, SLC_DOCUMENT=str(local), SLC_PDF=str(pdf))
            try:
                subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive",
                                "-STA", "-Command", EXPORT], env=env,
                               creationflags=subprocess.CREATE_NO_WINDOW,
                               check=True, capture_output=True, timeout=75)
                with pdf.open("rb") as stream:
                    if stream.read(5) != b"%PDF-":
                        raise PreviewError("Invalid export")
                os.replace(pdf, target)
            except (OSError, subprocess.SubprocessError) as exc:
                raise PreviewError("Office could not export this document") from exc
        return target
