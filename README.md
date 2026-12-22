# pourplan

Plans the pours for walls built in bays and lifts with climbing forms. One job file in, one web page out:

- a schedule that recalculates in the browser as you change crews, overtime, night work, rise rate and sets of forms
- a plan of the walls and a 3D view that plays the job day by day
- a formwork order list
- the same page as a PDF

The page is a single file with nothing loaded from the internet, so it works on locked-down PCs.

## Use

```
python -m pourplan check job.toml
python -m pourplan build job.toml -o page.html --pdf
```

`check` compares the drawn outline with the quoted volumes and lift heights with the form system, and lists what looks odd.
Read it before trusting a schedule: a volume well above area x height usually means the drawings show something the outline
doesn't. Start from `examples/two_walls.toml`; every field is in [docs/job-file.md](docs/job-file.md).

## What it does and doesn't do

- Pours follow the neighbour waiting time, bays can wait for walls alongside to be a lift higher, and nobody works beside a
  bay being lifted. Pours don't stop part-way.
- Pour length is lift height / rise rate, or volume / pump rate if that is longer, plus setup.
- Each schedule is the best of 16 dispatch rules, not a proven best. Treat a day or two as no difference.
- Durations are planning estimates. It does not design formwork: pressure, anchors and bracket spacing are the supplier's.
- One form system per job, straight walls (faces may bend, step or curve), 7-day weeks, one crane by default.

## Layout

- `pourplan/web/engine.js`: schedule and quantities (browser and node). `audit()` re-checks a finished schedule.
- `pourplan/web/pictures.js`: the drawings. `pourplan/web/template.html`: the page.
- `pourplan/job.py`: reads and checks the job file. `pourplan/page.py`: builds the page and PDF.
- `tests/`: made-up data only. The engine tests need node and are skipped without it.

Archivo font: SIL Open Font License 1.1, see `pourplan/web/Archivo-OFL-LICENSE.txt`.
