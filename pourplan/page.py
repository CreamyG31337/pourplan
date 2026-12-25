"""Build the one-file interactive page (and a PDF) from a job file."""
from __future__ import annotations

import base64
import html
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from .job import Job

WEB = Path(__file__).resolve().parent / "web"
ARCHIVO = ("/* Archivo: Copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo), SIL OFL 1.1 */\n"
           "@font-face{font-family:Archivo;font-style:normal;font-weight:100 900;font-stretch:62% 125%;font-display:swap;"
           'src:url(data:font/woff2;base64,@@FONT@@) format("woff2")}\n')


def north_arrow(deg: float) -> str:
    """The shared surfpatch north arrow as a data URI, or "" when surfpatch isn't installed."""
    try:
        import io

        from matplotlib.backends.backend_svg import FigureCanvasSVG
        from matplotlib.figure import Figure
        from surfpatch.maputil import north_arrow as draw
    except ImportError:
        return ""
    fig = Figure(figsize=(0.96, 1.2))
    FigureCanvasSVG(fig)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set(xlim=(0, 1), ylim=(0, 1))
    ax.axis("off")
    draw(ax, rotation_deg=deg, background_alpha=1.0, alpha=1.0)
    out = io.BytesIO()
    fig.savefig(out, format="svg", transparent=True, metadata={"Date": None})
    return "data:image/svg+xml;base64," + base64.b64encode(out.getvalue()).decode()


def _notes(d: dict) -> str:
    cols = [(n["title"], n["items"]) for n in d.get("notes", [])]
    if d.get("sources"):
        cols.append(("Where the numbers came from", list(d["sources"].values())))
    return "".join(f"<div><h3>{html.escape(t)}</h3><ul>" + "".join(f"<li>{html.escape(i)}</li>" for i in items) + "</ul></div>"
                   for t, items in cols)


def render(job: Job, url: str = "") -> str:
    d = job.data
    own = d.get("page")
    s = ((job.path.parent / own) if own else WEB / "template.html").read_text("utf-8")
    js = {k: (WEB / f"{k}.js").read_text("utf-8") for k in ("engine", "pictures")}
    data = json.dumps(d, ensure_ascii=False, default=str).replace("<", "\\u003c")
    scripts = (f"<script>\n{js['engine']}</script>\n<script>\n{js['pictures']}</script>\n"
               f"<script>window.PLAN=PourPlan.create({data});window.PICS=PourPictures.create(window.PLAN)</script>")

    if d.get("model"):  # solids for the 3D viewer, made by the job's own script
        model = json.dumps(json.loads((job.path.parent / d["model"]).read_text("utf-8-sig")), separators=(",", ":")).replace("<", "\\u003c")
        scripts += f"\n<script>\n{(WEB / 'viewer3d.js').read_text('utf-8')}</script>\n<script>window.MODEL={model}</script>"

    def put(pattern, new, need=1):
        nonlocal s
        s, n = re.subn(pattern, lambda m: new, s, flags=re.S)
        if need is not None and n != need:
            raise ValueError(f"{own or 'template.html'}: expected {need} of {pattern!r}, found {n}")

    if not own:
        put(r"<title>.*?</title>", f"<title>{html.escape(d['title'])}</title>")
        put(r"@@NOTES@@", _notes(d))
        put(r"@@SUBTITLE@@", html.escape(d.get("subtitle", "")))
        put(r"@@URL@@", html.escape(url))
        put(r"@@NORTH@@", north_arrow(d["view"]["north_deg"]) if "north_deg" in d.get("view", {}) else "")
    if not own:
        slab = d.get("kind") == "slab"
        words = {"wall": "strip", "walls": "strips", "lift": "Layer"} if slab else {"wall": "wall", "walls": "walls", "lift": "Lift"}
        for k, v in {**words, **d.get("words", {})}.items():
            s = s.replace(f"@@{k}@@", html.escape(v))
    # Nothing may load from the internet. Stop rather than strip it: a dropped web font changes the page without a word.
    outside = re.findall(r'<(?:link|script|img|iframe)\b[^>]*?(?:href|src)\s*=\s*["\']?((?:https?:)?//[^"\'\s>]+)', s, re.I)
    if outside:
        raise ValueError(f"{own or 'template.html'} loads {', '.join(outside)}. Embed it in the page instead")
    put(r"@@SCRIPTS@@", scripts)
    if "darkreader-lock" not in s:
        s = s.replace("<head>\n", '<head>\n<meta name="darkreader-lock">\n', 1)
    if "Archivo" in s:
        font = base64.b64encode((WEB / "archivo-latin-wdth-normal.woff2").read_bytes()).decode()
        s = s.replace("<style>\n", "<style>\n" + ARCHIVO.replace("@@FONT@@", font), 1)
    return s


def build(job: Job, out, url: str = "", pdf: bool = False) -> Path:
    out = Path(out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(render(job, url), "utf-8", newline="\n")
    if pdf:
        print_pdf(out, out.with_suffix(".pdf"))
    return out


def find_browser() -> str | None:
    for p in (r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"):
        if Path(p).exists():
            return p
    return shutil.which("msedge") or shutil.which("google-chrome") or shutil.which("chromium")


def print_pdf(page: Path, pdf: Path) -> None:
    browser = find_browser()
    if not browser:
        raise RuntimeError("no Edge or Chrome found to print the PDF")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        fresh = Path(tmp) / "page.pdf"  # Edge fails silently when the target is open, so print here first
        subprocess.run([browser, "--headless=new", "--disable-gpu", f"--user-data-dir={tmp}/profile", "--virtual-time-budget=4000",
                        "--no-pdf-header-footer", f"--print-to-pdf={fresh}", page.as_uri()], capture_output=True, timeout=90)
        if not fresh.exists():
            raise RuntimeError("the browser did not produce a PDF")
        shutil.copyfile(fresh, pdf)
