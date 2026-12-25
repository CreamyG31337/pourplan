# pourplan

Plans the pours for concrete built in bays. One job file in, one web page out:

- a schedule that recalculates in the browser as you change crews, overtime, night work, rise rate and sets of forms
- a plan and a 3D view that plays the job day by day
- a formwork and concrete order list
- the same page as a PDF

The page is a single file with nothing loaded from the internet, so it works on locked-down PCs.

## What it's for

| `kind` | Jobs | Example |
|---|---|---|
| `climbing` | Tall walls whose forms hang off the lift below: dams, lock walls, tall abutments, large tanks, building cores | `examples/two_walls.toml` |
| `wall` | Ordinary tied forms moved by crane: retaining walls, basements, abutments, tanks | `examples/retaining_wall.toml` |
| `slab` | Strips or checkerboards with edge forms: floors, mats, tank bases, paving | `examples/slab_on_grade.toml` |

It isn't a fit for work that isn't split into bays along a line or a grid: suspended slabs with shoring, slipforming, or
curved tanks (unroll those into a straight wall and the pictures will be straight too).

## Use

```
python -m pourplan check job.toml
python -m pourplan build job.toml -o page.html --pdf
```

`check` compares the drawn outline with the quoted volumes and lift heights with the form system, and lists what looks odd.
Read it before trusting a schedule: a volume well above area x height usually means the drawings show something the outline
doesn't. Start from the closest example; every field is in [docs/job-file.md](docs/job-file.md).

## What it does and doesn't do

- Pours follow the neighbour waiting time and don't stop part-way. Walls can wait for the ones alongside to be a lift higher,
  and pieces between walls (beams, slabs, cross-walls) wait for the walls they join.
  With climbing forms, nobody works beside a bay being lifted.
- Pour length is lift height / rise rate, or volume / pump rate if that is longer, plus setup. Slabs use the pump rate only.
- Each schedule is the best of 16 dispatch rules, not a proven best. Treat a day or two as no difference.
- Durations are planning estimates. It does not design formwork: pressure, anchors and bracket spacing are the supplier's.
- One kind of job per file, straight walls (faces may bend, step or curve), 7-day weeks, one crane by default.

## Layout

- `pourplan/web/engine.js`: schedule and quantities (browser and node). `audit()` re-checks a finished schedule.
- `pourplan/web/pictures.js`: the drawings. `pourplan/web/template.html`: the page.
- `pourplan/web/viewer3d.js`: optional 3D viewer for solids a job supplies: turn, zoom, see-through or pulled-apart walls, point at a pour.
- `pourplan/job.py`: reads and checks the job file. `pourplan/page.py`: builds the page and PDF.
- `tests/`: made-up data only. The engine tests need node and are skipped without it.

Archivo font: SIL Open Font License 1.1, see `pourplan/web/Archivo-OFL-LICENSE.txt`.
