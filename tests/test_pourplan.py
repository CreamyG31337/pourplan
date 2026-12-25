import json
import shutil
import subprocess
from pathlib import Path

import pytest

from pourplan import check, load, outline_area
from pourplan.__main__ import main
from pourplan.page import render

HERE = Path(__file__).parent
EXAMPLES = HERE.parent / "examples"
EXAMPLE = EXAMPLES / "two_walls.toml"
ALL = sorted(EXAMPLES.glob("*.toml"))


def node():
    return shutil.which("node") or next((str(p) for p in Path.home().glob(".local/node-*/node.exe")), None)


def run(tmp, example):
    if not node():
        pytest.skip("node not installed")
    f = tmp / "job.json"
    f.write_text(json.dumps(load(example).data), "utf-8")
    r = subprocess.run([node(), str(HERE / "engine_test.js"), str(f)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


@pytest.fixture(scope="module")
def result(tmp_path_factory):
    return run(tmp_path_factory.mktemp("job"), EXAMPLE)


@pytest.mark.parametrize("example", ALL, ids=lambda p: p.stem)
def test_every_kind_of_job(tmp_path, example):
    r = run(tmp_path, example)
    assert r["problems"] == [] and r["auditCatches"] > 0 and r["svg"] == 0
    assert r["lastDay"]["done"] == r["pours"]
    assert check(load(example)) == [] or example == EXAMPLE
    s = render(load(example))
    assert "@@" not in s


def test_slab_is_a_checkerboard(tmp_path):
    r = run(tmp_path, EXAMPLES / "slab_on_grade.toml")
    assert r["q"]["stopEnds"] == 3 * 3 + 2 * 4  # joints inside each strip + joints between strips
    # alternating needs one wait; in order, each bay waits for the one before it, across strips too
    assert r["finish"]["inOrder"] > r["finish"]["base"] + 6


LINK = """
[[links]]
id = "X"
name = "Cross-beam"
lift = 2
touches = [["N", "2"], ["P", "A"]]
volume_m3 = 10
rebar_t = 1
height = 1
form_days = 2
x = [6.5, 7.5]
z = [4, 5]
"""


def with_link(tmp_path, extra="", defaults="adjGap = 3\\nliftGap = 5"):
    f = edited(tmp_path, "adjGap = 3", defaults.replace("\\n", "\n"))
    f.write_text(f.read_text("utf-8") + LINK + extra, "utf-8")
    return f


def test_links_and_waiting_between_lifts(tmp_path, result):
    r = run(tmp_path, with_link(tmp_path))
    assert r["problems"] == [] and r["svg"] == 0
    assert r["pours"] == 13 and r["lastDay"]["done"] == 13
    assert r["finish"]["base"] > result["finish"]["base"]
    assert r["q"]["volume"] == result["q"]["volume"] + 10


def test_optional_faces_only_count_when_asked(tmp_path, result):
    f = edited(tmp_path, '{ name = "1", runs = [6, 6], ends', '{ name = "1", runs = [6], optional_runs = [6], ends')
    assert run(tmp_path, f)["q"]["tot"]["brackets"] == result["q"]["tot"]["brackets"] - 5


@pytest.mark.parametrize("old,new,message", [('["P", "A"]', '["P", "Z"]', "doesn't exist"), ("lift = 2", "lift = 9", "no lift 9"), ("form_days = 2\n", "", "missing form_days")])
def test_bad_links_are_explained(tmp_path, capsys, old, new, message):
    f = with_link(tmp_path)
    f.write_text(f.read_text("utf-8").replace(LINK, LINK.replace(old, new)), "utf-8")
    assert main(["check", str(f)]) == 1 and message in capsys.readouterr().out


def test_touching_and_following_the_same_wall_is_refused(tmp_path, capsys):
    f = edited(tmp_path, 'follows = ["N"]', 'follows = ["N"]\ntouches = ["N"]')
    assert main(["check", str(f)]) == 1 and "both touch and follow" in capsys.readouterr().out


def edited(tmp_path, old, new):
    s = EXAMPLE.read_text("utf-8")
    assert old in s
    f = tmp_path / "job.toml"
    f.write_text(s.replace(old, new, 1), "utf-8")
    return f


def test_every_schedule_obeys_every_rule(result):
    assert result["problems"] == []


def test_audit_notices_a_broken_schedule(result):
    assert result["auditCatches"] > 0


def test_schedule_responds_sensibly(result):
    f = result["finish"]
    assert result["pours"] == 12
    assert f["two"] <= f["base"] and f["all"] < f["base"] and f["oneSet"] > f["base"] and f["slow"] > f["base"]


def test_order_list(result):
    # north wall: 8 runs of 6 m = 2 x 2.4 + 1.2; pier: 4 runs of 8 m = 3 x 2.4 + 0.8
    t = result["q"]["tot"]
    assert (t["std"], t["closures"], t["ends"], t["boxouts"]) == (8 * 2 + 4 * 3, 12, 4, 1)
    assert t["brackets"] == 8 * 5 + 4 * 7
    assert result["q"]["stopEnds"] == 4


def test_pictures_match_the_python_areas(result):
    for w in load(EXAMPLE).data["walls"]:
        assert result["areas"][w["id"]] == pytest.approx([outline_area(w, i) for i in range(len(w["bay"]))], abs=1e-3)
    assert result["svg"] == 0, "a drawing contains NaN or undefined"
    assert result["lastDay"]["done"] == 12


def test_area_counts_a_notch():
    pier = load(EXAMPLE).data["walls"][1]
    assert outline_area(pier, 0) == pytest.approx(16 - 0.5)
    assert outline_area(pier, 1) == pytest.approx(16)


def test_check_flags_volume_and_height(tmp_path):
    notes = check(load(edited(tmp_path, "volume_m3 = [94, 94]", "volume_m3 = [94, 130]")))
    assert any("Pier Lift 2" in n and "above" in n for n in notes)
    notes = check(load(edited(tmp_path, "max_height = 4.0", "max_height = 2.5")))
    assert any("over the form system" in n for n in notes)


@pytest.mark.parametrize("old,new,message", [
    ("joints = [4, 12, 20]", "joints = [4, 12]", "1 bays, but 2"), ('follows = ["N"]', 'follows = ["Z"]', "isn't another wall"),
    ("volume_m3 = [72, 72]", "volume_m3 = [72]", "one volume per lift"), ("no = 2\n", "no = 3\n", "count up by one"),
])
def test_bad_job_files_are_explained(tmp_path, capsys, old, new, message):
    assert main(["check", str(edited(tmp_path, old, new))]) == 1
    assert message in capsys.readouterr().out


def test_page_is_self_contained():
    s = render(load(EXAMPLE))
    assert "@@" not in s and "Example: wall and pier" in s and "font/woff2;base64" in s and "darkreader-lock" in s
    for bad in ("googleapis", "claude", "<link", 'script src='):
        assert bad not in s


def own_page(tmp_path, head=""):
    (tmp_path / "own.html").write_text(f"<!DOCTYPE html>\n<html><head>\n{head}<title>Mine</title><style>\np{{font-family:Archivo}}</style></head>"
                                       "<body>@@SCRIPTS@@</body></html>", "utf-8")
    return render(load(edited(tmp_path, 'title = "Example: wall and pier"', 'title = "x"\npage = "own.html"')))


def test_a_job_can_bring_its_own_page(tmp_path):
    s = own_page(tmp_path)
    assert "<title>Mine</title>" in s and "PourPlan.create(" in s and "font/woff2;base64" in s and "@@" not in s


def test_a_page_that_loads_from_the_internet_is_refused(tmp_path):
    with pytest.raises(ValueError, match="fonts.example.com"):
        own_page(tmp_path, '<link href="https://fonts.example.com/css?family=Lato" rel="stylesheet">')


def test_a_job_can_bring_a_3d_model(tmp_path, capsys):
    (tmp_path / "m.json").write_text('{"N-11": {"g": "</script>", "t": [], "e": []}}', "utf-8")
    (tmp_path / "own.html").write_text("<html><head>\n</head><body>@@SCRIPTS@@</body></html>", "utf-8")
    f = edited(tmp_path, 'title = "Example: wall and pier"', 'title = "x"\npage = "own.html"\nmodel = "m.json"')
    s = render(load(f))
    assert "window.MODEL=" in s and "PourViewer" in s and '"g":"</script>"' not in s
    assert main(["check", str(edited(tmp_path, 'title = "Example: wall and pier"', 'title = "x"\nmodel = "m.json"'))]) == 1
    assert "model needs page" in capsys.readouterr().out


def test_viewer_geometry():
    if not node():
        pytest.skip("node not installed")
    js = """const V=require(process.argv[1]),t=[0,0,0,200,0,0,0,100,0],l=[...V.lit(t)],x=V.extent({a:{t}});
    console.log(JSON.stringify({l,mid:x.mid,r:x.r}))"""
    r = json.loads(subprocess.run([node(), "-e", js, str(HERE.parent / "pourplan" / "web" / "viewer3d.js")], capture_output=True, text=True, check=True).stdout)
    assert r["l"] == [0, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1]  # metres, and the face looks up
    assert r["mid"] == [1, 0.5, 0] and r["r"] == pytest.approx(5**0.5 / 2)


def test_text_from_the_job_file_cannot_break_the_page(tmp_path):
    s = render(load(edited(tmp_path, 'name = "Pier"', 'name = "Pier</script><b>"')))
    assert "Pier</script>" not in s
