"""Read a job file and check it before anything is drawn or scheduled."""
from __future__ import annotations

import tomllib
from dataclasses import dataclass
from pathlib import Path


KINDS = ("climbing", "wall", "slab")


@dataclass
class Job:
    path: Path
    data: dict


def load(path) -> Job:
    path = Path(path).resolve()
    data = tomllib.loads(path.read_text("utf-8-sig"))
    errors = structure_errors(data)
    if errors:
        raise ValueError(f"{path.name}:\n  " + "\n  ".join(errors))
    fill_areas(data)
    return Job(path, data)


def structure_errors(d: dict) -> list[str]:
    """Things that would stop the schedule from working at all."""
    out = []
    if not d.get("title"):
        out.append("title is missing")
    lifts, walls = d.get("lifts") or [], d.get("walls") or []
    if d.get("model") and not d.get("page"):
        out.append("model needs page: the general page draws its own pictures")
    kind = d.get("kind", "climbing")
    if kind not in KINDS:
        out.append(f"kind must be one of {', '.join(KINDS)}, got {kind!r}")
    if not lifts:
        out.append("no [[lifts]]")
    if not walls:
        out.append("no [[walls]]")
    for lift in lifts:
        if not {"no", "height"} <= lift.keys() or lift["height"] <= 0:
            out.append(f"lift {lift.get('no', '?')}: needs no and a height above 0")
    nos = [lift.get("no") for lift in lifts]
    if all(isinstance(n, int) for n in nos) and nos != list(range(nos[0], nos[0] + len(nos)) if nos else []):
        out.append(f"lift numbers must count up by one, got {nos}")
    ids = [w.get("id") for w in walls]
    if len(set(ids)) != len(ids):
        out.append("two walls have the same id")
    for w in walls:
        name = w.get("id", "?")
        missing = {"id", "name", "joints", "bay", "volume_m3", "rebar_t", "face_a", "face_b"} - w.keys()
        if missing:
            out.append(f"wall {name}: missing {', '.join(sorted(missing))}")
            continue
        joints = w["joints"]
        if joints != sorted(set(joints)):
            out.append(f"wall {name}: joints must increase")
        if len(w["bay"]) != len(joints) - 1:
            out.append(f"wall {name}: {len(joints)} joints make {len(joints) - 1} bays, but {len(w['bay'])} are listed")
        if len(w["volume_m3"]) != len(lifts):
            out.append(f"wall {name}: needs one volume per lift ({len(lifts)}), got {len(w['volume_m3'])}")
        if not 1 <= len(w["rebar_t"]) <= len(lifts):
            out.append(f"wall {name}: needs 1 to {len(lifts)} rebar weights, got {len(w['rebar_t'])}")
        for no, by in (w.get("rebar_by_bay") or {}).items():
            if len(by) != len(w["bay"]):
                out.append(f"wall {name}: rebar_by_bay {no} needs {len(w['bay'])} values, got {len(by)}")
        for f in ("face_a", "face_b"):
            xs = [p[0] for p in w[f]]
            if xs != sorted(xs) or abs(xs[0] - joints[0]) > 1e-6 or abs(xs[-1] - joints[-1]) > 1e-6:
                out.append(f"wall {name}: {f} must run from the first joint to the last")
        for o in w.get("follows", []):
            if o not in ids or o == name:
                out.append(f"wall {name}: follows {o!r}, which isn't another wall")
            elif next(x for x in walls if x.get("id") == o).get("follows"):
                out.append(f"wall {name}: follows {o}, which follows another wall. Only one level is supported")
        for o in w.get("touches", []):
            if o not in ids or o == name:
                out.append(f"wall {name}: touches {o!r}, which isn't another wall")
            elif o in w.get("follows", []):
                out.append(f"wall {name}: can't both touch and follow {o}")
        if kind == "slab" and w.get("follows"):
            out.append(f"wall {name}: follows is for walls, not slabs")
        if kind != "slab" and any(not b.get("runs") for b in w["bay"]):
            out.append(f"wall {name}: every bay needs runs (form lengths, one per face)")
    link_ids = [k.get("id") for k in d.get("links", [])]
    for k in d.get("links", []):
        name = f"link {k.get('id', '?')}"
        missing = {"id", "name", "lift", "touches", "volume_m3", "rebar_t", "height", "form_days"} - k.keys()
        if missing:
            out.append(f"{name}: missing {', '.join(sorted(missing))}")
            continue
        if k["lift"] not in nos:
            out.append(f"{name}: there is no lift {k['lift']}")
        for w, b in k["touches"]:
            if b not in [x.get("name") for y in walls if y.get("id") == w for x in y.get("bay", [])]:
                out.append(f"{name}: touches {w} {b}, which doesn't exist")
        if set(k.get("after", [])) - set(link_ids):
            out.append(f"{name}: comes after a link that doesn't exist")
        if k["id"] in ids or link_ids.count(k["id"]) > 1:
            out.append(f"{name}: id is used twice")
        if ("x" in k) != ("z" in k) or ("x" in k and len({t[0] for t in k["touches"]}) != 2):
            out.append(f"{name}: to be drawn it needs x, z and exactly two walls")
    return out


def _clip(face, a, b):
    def at(x, left_end):
        y = face[0][1]
        for (x0, y0), (x1, y1) in zip(face, face[1:]):
            if x1 > x0 and x0 - 1e-9 <= x <= x1 + 1e-9:
                y = y0 + (y1 - y0) * (x - x0) / (x1 - x0)
                if not left_end or x < x1 - 1e-9:
                    return y
        return y
    return [(a, at(a, True)), *[tuple(p) for p in face if a + 1e-6 < p[0] < b - 1e-6], (b, at(b, False))]


def outline_area(wall: dict, b: int) -> float:
    """Plan area of one bay from the wall's two faces."""
    a, z = wall["joints"][b], wall["joints"][b + 1]
    p = _clip(wall["face_a"], a, z) + _clip(wall["face_b"], a, z)[::-1]
    return abs(sum(x * v - u * y for (x, y), (u, v) in zip(p, p[1:] + p[:1]))) / 2


def fill_areas(d: dict) -> None:
    for w in d["walls"]:
        for i, bay in enumerate(w["bay"]):
            bay.setdefault("area", round(outline_area(w, i), 4))


def check(job: Job) -> list[str]:
    """Things a person should look at. None of them stop a build."""
    d, out = job.data, []
    form, lifts = d.get("form", {}), d["lifts"]
    for w in d["walls"]:
        for i, bay in enumerate(w["bay"]):
            drawn = outline_area(w, i)
            if abs(drawn / bay["area"] - 1) > 0.01:
                out.append(f"{w['name']} bay {bay['name']}: outline gives {drawn:.2f} m2, the job file says {bay['area']:.2f}")
        area = sum(b["area"] for b in w["bay"])
        for lift, vol in zip(lifts, w["volume_m3"]):
            diff = vol / (area * lift["height"]) - 1
            if abs(diff) > 0.08:
                out.append(f"{w['name']} Lift {lift['no']}: {vol} m3 is {abs(diff):.0%} {'above' if diff > 0 else 'below'} "
                           f"area x height ({area * lift['height']:.0f} m3). Is the outline missing something, or the volume wrong?")
        if len(w["rebar_t"]) < len(lifts):
            out.append(f"{w['name']}: no rebar weight for Lift {lifts[len(w['rebar_t'])]['no']} up, so the last one given is reused")
    for i, lift in enumerate(lifts):
        tall = lift["height"] + (max(b.get("extra_first", 0) for w in d["walls"] for b in w["bay"]) if i == 0 else 0)
        if tall > form.get("max_height", 1e9) + 1e-9:
            out.append(f"Lift {lift['no']} is up to {tall:.2f} m, over the form system's {form['max_height']} m")
        if lift["height"] < form.get("min_height", 0) - 1e-9:
            out.append(f"Lift {lift['no']} is {lift['height']} m, under the form system's {form['min_height']} m")
    if not d.get("sources"):
        out.append("no [sources]: say which drawing or table the numbers came from")
    return out
