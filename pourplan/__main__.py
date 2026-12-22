"""python -m pourplan check job.toml | build job.toml [-o page.html] [--pdf] [--url ...]"""
import argparse
import sys

from .job import check, load
from .page import build


def main(argv=None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    ap = argparse.ArgumentParser(prog="pourplan", description="Pour schedule page from a job file.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check", help="look for missing or odd numbers in a job file")
    b = sub.add_parser("build", help="write the one-file interactive page")
    for p in (c, b):
        p.add_argument("job")
    b.add_argument("-o", "--out", help="output .html (default: next to the job file)")
    b.add_argument("--pdf", action="store_true", help="also print it to PDF with Edge or Chrome")
    b.add_argument("--url", default="", help="address to print on the PDF for the interactive version")
    a = ap.parse_args(argv)
    try:
        job = load(a.job)
    except (OSError, ValueError) as e:
        print(f"ERROR {e}")
        return 1
    notes = check(job)
    for n in notes:
        print(f"CHECK {n}")
    if a.cmd == "check":
        print(f"{len(notes)} thing(s) to look at")
        return 0
    out = build(job, a.out or job.path.with_suffix(".html"), a.url, a.pdf)
    print(f"Wrote {out}" + (" and the PDF beside it" if a.pdf else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
