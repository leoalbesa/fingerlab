# FingerLab code map

Where everything lives, and how to change it without making a mess. The user-facing description is in `README.md`.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | The whole app: markup, CSS (`<style>` at the top) and the app script (one `<script>` at the bottom, in sections). |
| `translations.js` | `I18N_DICT`: one line per English string → `[es, ca, eu, gl, de, fr]`. |
| `i18n.js` | The translation engine (translates the rendered English text on the fly), the language list and the Valencian rules (derived from Catalan). |
| `manifest.webmanifest`, `assets/` | Install-as-app data and icons. |
| `climber3d.js` | The 3D climber (ES module on three.js, loaded by `climber3d()` in `index.html` only when the Profile or the board needs it; without WebGL the 2D drawings stay). `Climber`: loads `assets/climber/climber.glb`, shapes it to your body (`shape`: height, arm span, each segment's thickness by inflating the mesh along its normals from `body3D()` ratios), your look (`look`: skin, hair, beard; clothes cut in the body shader from the rest pose: upper body none / tank top / T-shirt / long sleeve, lower body shorts / trousers with an ankle cuff, climbing shoes; `inflate` adds your thickness plus a little looseness under the clothes), and poses it on the board (`pose`: trunk frame facing the wall, two-bone IK `bend` with real segment lengths, elbows down and out, knees towards the wall but never inside it, cut feet hanging under gravity (legs together), fingers curled, palms to the wall, eyes on the hands). `showProfile` (idle animation, drag to turn), `prepareBoard`/`drawOnBoard` (rendered off screen with `drawBoard`'s own camera from `kv.view`, then copied onto the board canvas so recordings include it). |
| `assets/climber/` | `climber.glb` (body + hairstyles on one skeleton) and `idle.glb`, built by `tools/build_climber.mjs` from Quaternius' CC0 Universal Base Characters and Universal Animation Library (zips in `personal/`). |
| `assets/vendor/three/` | three.js r170 (MIT) and its glTF loader, unchanged, wired by the import map in `<head>`. |
| `tests/` | Browser tests (Playwright, Python). See **Tests**. |
| `tools/stamp_build.py` | Sets the build id before each commit. See **Releasing**. |
| `tools/build_climber.mjs` | Rebuilds `assets/climber/` (needs `npm i @gltf-transform/core @gltf-transform/functions`): slims the textures, binds the hairstyles to the body's skeleton, keeps only the idle animation. |
| `tools/kilter_library.py` | Makes your personal Kilter hold library for the 3D viewer, and with `--catalog` the searchable catalog of every climb: `python3 tools/kilter_library.py personal/export-<user>.json personal/kilter_splits.sqlite personal/kilter-library.json personal/cruxcoach-kilter-hold-types.json` (database: Hugging Face `Ken1m/KilterBoard`; hold types: CruxCoach `androidApp/src/main/assets/hold_types/kilter.json`, CC BY 4.0). |
| `personal/` | Git-ignored, never published: your Aurora export, the Kilter database and your hold library. |

Scripts load in this order: `translations.js`, `i18n.js`, then the app script. They share globals (plain scripts, no modules).

## Screens (markup in `index.html`)

`#view-train` (tests, rehab, missions) · `#view-history` · `#view-weight` · `#view-skills` (Kilter and outdoor logs) · `#view-trophies` (game, test calendar) · `#view-taping` · `#view-profile` (body, scan, your climber) · `#view-settings`. `switchView(name)` shows one.

## App script, section by section

Sections are marked `/* ================= name ================= */`, in this order:

| Section | Main functions | Notes |
| --- | --- | --- |
| helpers | `$`, `$$`, `confirmTap`, `toast`, `fmt`, `todayStr`, `dayNum`, `addDays` | Shared helpers and dates. `confirmTap` is the tap-again confirmation. |
| storage | `load`, `save`, `readProfileData`, `writeProfileData`, `bodyweightSet`, `setSessionBw` | `DB` is the active profile's data. Force traces are stored under their own keys. Until a bodyweight is entered, tests use a 70 kg placeholder and are marked `bwGuess`; they take the real bodyweight (and their % BW) as soon as it is entered. |
| profiles | `switchProfile`, `renderProfiles` | Clinic mode, up to 300 profiles. |
| move data between profiles | `initMove`, `moveSelected`, `mergeSelected` | |
| sections the user can switch on/off | `applyModules`, `MOD(k)` | Game, weight, Kilter, outdoor, taping. |
| healthy-hand reference | `healthyRef`, `healthyBestMax`, `fingerDeficit`, `lsiOf` | The healthy hand is compared by its best result of the last `REF_DAYS` (6 weeks), else its latest; the injured hand by its latest. Badges use `allTimeBestMax`. |
| test definitions | `TESTS`, `PROGRAMS`, `getParams`, `activeInjury` | `TESTS` entries carry per-test flags (`oneHand`, `hidden`). |
| single-finger isolation and wall-anchor setups | `curGrip`, `fingerDeficit`, `renderIsoNote` | The finger and wall setup are part of the grip key, so results never mix. |
| live data, Bluetooth, demo simulator, sound & wake lock | `ingest`, `connectBt`, `startDemo`, `beep` | Progressor API and Demo mode. |
| test engine | `buildPlan`, `startTest`, `enterPhase`, `nextPhase` | A test is a plan of phases (`prep`, `work`, `rest`). Both on a one-hand test runs the hands in turn (`splitBoth`), with the hand shown on the phase banner, unless the user picks Both at once (`DB.settings.bothMode = 'once'`, saved as hand B). |
| analysis | `analyse`, `finishTest` | Turns a run into a saved session; `finishTest(true, true)` is Stop & discard. |
| rehab progression and effort | `closeRep`, `computeRec`, `effortHTML`, `onEffortChange` | Each rehab program has `rirAim`/`rirUp` (reps in reserve, carácter del esfuerzo) and `loss` (force-loss limit, %). A rep whose force falls past `loss` below target lowers the load to what was held; a second time in the set ends the set (`T.skipSet`). `computeRec` uses pain, completion, two failed sessions in a row (step back) and reps in reserve. |
| training programs | `PROGRAMS.repeaters`, `TRAIN_ORDER`, `blockDone` | Healthy-hand training on the same engine as rehab. `training: true` makes pain optional and never advances into the rehab chain; after `block` sessions since the max the suggestion asks for a new max pull. |
| training load | `sessLoad`, `loadItems`, `renderLoad`, `addActivity` | Session RPE × minutes (UA). App sessions carry `rpe`/`mins`; other training lives in `DB.activities`. Weekly bars on History. |
| charts, session display, history, export / import | `drawChart`, `showSession`, `setSessionHand`, `refreshHistory`, `exportJson`, `importJson` | A saved result's hand can be corrected from the result card or History (the injured-hand flag follows). |
| train screen: test picker, injury warnings, rehab max | `renderTestPicker`, `updateWarn`, `riskyTest(h)`, `rehabMaxOn(h)` | Safeguards take the hand being tested. |
| injuries, taping | `SCHOFFL`, `fullClimbOK`, `renderTaping` | Schöffl & Schöffl 2006 timeline. |
| weight | `refreshWeight`, `initWeight` | |
| Kilter log, skill hexagon and 3D board viewer | `refreshSkills`, `importKilter` (readers `kilterFromCSV`, `kilterFromAurora`, merged by `addClimbs`), `refreshBoard`/`drawBoard` (generic hold shapes from `holdInfo`, cameras `camTo`/`orbit`, `recordTour`), `suggestStyles`, beta engine `betaSolve` → `renderBeta`, `climberPose`/`drawClimber`, `GRADES` | The import takes several files at once: BoardLib CSV, Aurora data export (JSON) and the hold library (`DB.kilterLib`, made by `tools/kilter_library.py`). Aurora has no tries per send, so tries = 1 + attempts since the previous send; climbs only tried become `project` rows graded by `gradeAt` (library, then catalog, then the nearest angle). Hold types come from CruxCoach's CC BY 4.0 labels (merged into the library by the tool; credit shown in the viewer); the user's corrections live in `DB.settings.holdFix` (placement id → type). Hold shapes are generic, never copies of the real holds. Style suggestions are marked `autoStyles` until confirmed. The beta is an A* search over hand/foot stances (a dyno the feet cannot follow cuts them loose at the catch; a foot may share a hand's hold only on a jug). `climberPose` times each move: weight shift then reach, or sink, throw, catch and swing for a dyno. Each stance gets the load on every limb from static equilibrium (`limbLoads`: centre of mass from segment masses, weighted minimum-norm forces), compared with what each hand can hold there (`handCap` = latest Tindeq max × `HOLD_CAP` for the hold type); cost = moves + hand load + the moment a limb lets go + stretch + dynamic moves + how a climber reads the problem (`nextHolds`/`reading`: hand holds grouped into rungs from start to finish, each hold passed by costs 6, matching only cheap on the finish or a jug, moving the top hand again costs a little, feet may high-step past the lower hand but stay below the top hand). The catalog (`kilter_library.py --catalog`: every climb that fits the board, ~145k, kept in IndexedDB via `IDB`, not in the profile) feeds the search box: `findClimbs`, `showCatalogClimb`, `climbData(name)` (library first, then catalog), `logShownClimb` pre-fills the Kilter form and `rememberClimb` keeps a logged climb's holds in the library. Viewed from behind, the board hides the climber; the load per limb is listed under the board (`renderLoads`). A personal board photo (`DB.boardPhoto`, file kind `fingerlab-board-photo`: image + homography board→photo) can replace the generic surface; it stays on the device. |
| outdoor climbing log | `refreshOutdoor`, `initOutdoor` | |
| push missions | `renderMissions`, `missionFor`, `EXERCISES`, `LADDER` | Daily missions and the handstand road. |
| test calendar | `testsOn`, `requiredHands`, `testDone` | `requiredHands()` alone decides which hands a test needs. |
| game layer, game: quests, player card, trophies | `gameState`, `runGame`, `celebrate`, `initGame` | XP, levels, badges, ranks, popups. All-round grade badges are generated from `GRADES` (`GRADE_BADGES`), one per full grade from 6a up. |
| profile: body, scan results and your climber | `refreshProfile`, `bodyShape`, `drawCharacter`, `drawHead`, `initProfile` | Bodyweight, height, arm span (`DB.settings.bw`, `heightCm`, `spanCm`), an optional scan (`DB.settings.scan`, segmental lean mass moves the muscle) and the look (`DB.settings.look`). The Kilter beta reads them. A section the user can switch off. |
| ambient music | `musicPlay`, `musicSync` | Original 8-bit tunes (Web Audio). |
| language picker and welcome screen | `initLangPicker`, `showWelcome` | |
| app shell: views and init | `switchView`, `init` | Wires the buttons and forms. |
| update check | `BUILD`, `checkUpdate` | Shows "New version available". |
| start-up | | Runs once on load, in this order. |

## Rules for changes

- **Fix what is already there instead of adding on top.** Extend the function or data that owns the idea; no parallel helper, no second list of the same thing, no element created on the fly when the markup or a renderer already has a place for it.
- **One place per decision**, e.g. `requiredHands()` for hands, `TESTS` flags for per-test behaviour.
- **Anything that deletes or discards asks first** through `confirmTap(btn, question, action)`: never delete on a single tap.
- **Read the surrounding code first**: it often already does what you need.
- **Put new code in the section it belongs to**, not at the end of the file. A new feature that fits no section gets its own section in the right place in the order above.
- **Never rename the storage keys** (`progressor-tracker-v1…`, `progressor-tracker-profiles`, `progressor-lang`): users would lose their data.
- **New UI text** is written in English in the code, and gets a line in `translations.js` with all six languages.

## Tests

```
pip install playwright && python3 -m playwright install chromium   # once
python3 tests/run_tests.py            # about 1–2 minutes
python3 tests/run_tests.py --update   # accept an intended visible change
```

- **Snapshots** (`tests/snapshots.json`): the text of every screen in all 8 languages, with `tests/fixture.json` data and a fixed clock. Any change shows as a diff; a refactor must leave them identical.
- **Flows**: level popup, Both hands (with and without injury, stopped half-way), Both at once and correcting a result's hand, profile, Stop & discard and delete confirmations, weight and Kilter forms, Kilter import + 3D viewer (cameras, hold correction, beta) + grade badges (synthetic files only), warm-up stop and continue. Any JavaScript error fails the run.
- `tests/make_fixture.py` rebuilds the fixture by driving the app in Demo mode (then run with `--update`).
- Add a flow to `run_tests.py` for every bug fixed or feature added.

## Releasing

1. `python3 tests/run_tests.py` passes.
2. `python3 tools/stamp_build.py` (new `BUILD`, and `?v=` on the script tags so browsers fetch the new files).
3. Commit, then Push origin in GitHub Desktop. GitHub Pages updates in 1–2 minutes, and open apps show "New version available".
