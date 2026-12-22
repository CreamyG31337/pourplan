# Job file

TOML. Metres, tonnes, m3. `x` runs along the walls, `y` across (up on the plan).

| Field | Meaning |
|---|---|
| `title`, `subtitle` | Page title and the small line above the heading |
| `kind` | `climbing` (default): forms hang off the lift below. `wall`: ordinary tied forms, set and moved by crane. `slab`: edge forms, no crane or rise rate |
| `words` | Optional: what to call things, e.g. `{ wall = "core wall", walls = "core walls", lift = "Level" }` |
| `shift_hours` | Day shift length, default 10. A night shift is the same length, 12 hours later |
| `continues_above` | true when the walls carry on above the last lift listed. Only changes the wording |
| `page` | Optional: your own HTML page instead of the general one. Start from `pourplan/web/template.html`. Put `@@SCRIPTS@@` where the engine goes; it defines `PLAN` and `PICS` |
| `[sources]` | Which drawing or table each number came from. Shown on the page |
| `[form]` | `panel` width, `filler` (narrower gaps are timber), `curved_brackets`, `max_height`, `min_height` |
| `[[lifts]]` | `no` (counting up by one), `height`, and optionally `top` elevation |
| `[defaults]` | Any starting setting, by the names below |
| `[view]` | `north_deg` (north, counter-clockwise from up), `spread` between walls in 3D, `label_shift`, `flow`, `[[view.marks]]` dashed outlines |
| `[[notes]]` | `title` and `items`, shown at the bottom of the page |

## `[[walls]]`

For a slab, each strip is one `[[walls]]` entry.

| Field | Meaning |
|---|---|
| `id`, `name` | Short id, and the name people use |
| `follows` | Ids of walls that must stand one lift higher first |
| `touches` | Ids of strips poured right against this one. The waiting time then applies across them, and alternate bays make a checkerboard |
| `joints` | x of every joint, both ends included |
| `face_a`, `face_b` | The two faces as `[x, y]` points from first joint to last. Repeat an x for a step |
| `curve_x` | `[from, to]`: hides the facet lines on a curved part |
| `volume_m3` | One per lift. Shared between bays by plan area |
| `rebar_t` | One per lift. If the list is short, the last one is reused |
| `rebar_by_bay` | `{ 2 = [..] }`: exact tonnes by bay for a lift, when the shop drawings give them |
| `bay` | One per bay: `name`, `runs` (form length on each face; for slabs, the outside edges only, and it can be left out), and optionally `area`, `ends`, `curved`, `boxouts`, `extra_first` (added height in the first lift) |

## Settings

`pourCrews` bays at once, `overtime` hours, `nights` ("none", "pour", "all"), `setsPerWall`, `riseRate` m/h, `pourRate` m3/h,
`pourSetup` h, `bayOrder` ("alt", "prog", "infillFirst"), `adjGap` days beside a neighbour, `cureDays`, `stopDays` per stop-end,
`closeDays`, `firstSetDays`, `suspDays`, `gang` panels per pick, `pickMin`, `craneHrs`, `cranes`, `bracketSpacing`, `rebarRate`
t per crew-day, `rebarCrews`, `formCrews`, `pretie` share of rebar tied while curing, `stripDays`, `zoneLag` (follow bay by bay),
`strict` (follow the pour, not the forms), `shareStarters`, `missingRebarFactor`, `edgeRate` m of slab edge form per hour.
