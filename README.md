# Structural Analysis and Design Calculator

American Concrete Institute Philippines T.I.P. QC Student Chapter · by CEM Jumawan

A static website that solves reinforced concrete, steel and foundation design problems under
NSCP 2015 (7th Edition, Volume I) for civil engineering students. Every result shows a numbered
worked solution with the code clause on every step.

Plain HTML, CSS and JavaScript modules. No build step, no framework, no CDN, no analytics. Nothing
is sent to a server. The only library is three.js (MIT), vendored in `vendor/three/` and loaded only
when a Stress or 3D view is opened.

## Inputs

A red asterisk (*) marks an input that must be given. Inputs without one may be left blank (for example h when d is
typed, or the optional checks below); a blank required number is flagged. The marks follow each field's `optional`
flag, so a new field is marked correctly by declaring it.

## Steel beams: webs under concentrated forces

The Beams module has a **Concentrated forces** mode (web local yielding, Section 510.10.2, and web crippling,
510.10.3; AISC 360-10 J10.2 and J10.3) for an end reaction or a load along the span on a bearing length lb, with the
end cases (yielding within d of the end, crippling within d/2). When the force exceeds the lesser available strength,
bearing stiffeners are required (510.10.8) and are drawn in the 3D view; their design is not included. In
**Flexure**, the optional end reaction and bearing length at the supports run the same two checks over the supports.
Expected values of the test cases come from `tools/web_concentrated_check.py`.

## Drawing views

Each module's live drawing has a Drawing / Detailing / Stress / 3D switch and a Play button:

- **Detailing** (RC beams, shear and torsion, columns, one-way slabs, isolated, wall and combined footings, pile caps,
  dowels, retaining walls) is a black and white construction detail in the style of a drawing sheet: the cross-section
  with bar marks, stirrups or ties with their hooks and crossties, cover and dimensions, and an elevation or plan
  (stirrup and tie spacing, hooks into the supports, the footing bar grid with the centre band of a rectangular
  footing, ground line and blinding). Bar counts, sizes and spacings are the calculated ones. The module's 2D drawing
  is shown under it, also in black and white. Built in `js/ui/detailing.js`.

- **Stress** colors the member in sixteen contour bands from blue (low) through green, yellow and red to magenta
  (high), with the mesh lines shown (the Mesh button hides them) and a legend (compact by default; it can be
  expanded to the full table and resized, minimized, or dragged aside). Reinforcement has its own scale. Signed
  fields (bending) use a scale centred on zero: compression blue, tension red. Where a module has more than one
  stress map (for example flexural stress, shear stress and soil pressure of a footing, or bending, Von Mises and
  shear stress of a steel beam) the legend has a selector. Stresses are elastic distributions driven by the computed
  results (the cracked section under M(x), M y / I and V Q / I t, footing moments from statics of the factored
  pressure concentrated toward the column lines, soil pressure with a 2:1 spread).
- **Iso / Top / Front / Side** set the camera; Top gives the plan view of footings and slabs.
- **Foundations** add *Solid / X-ray* (see-through concrete and ground; faces where two blocks touch are not drawn,
  so there are no internal walls or seams), *Footing* and *Ground* switches (hide the footing to see the soil under
  it, or the ground to see the footing on its own), and *Animate*: the governing failure, bending (the slab dishes
  up around the column, cracks open under the column faces and along the yield lines on the bottom), punching shear
  (the column and a 45° cone push through the slab) or one-way shear.
- **3D** shows concrete translucent so the bars show; *Show reinforcement* turns them off. Bars are drawn to
  the calculated numbers and sizes (no extra hanger bars), stirrups and ties as closed hoops with 135° hooks,
  crossties where NSCP 425.7.2.3 needs them, and spirals as a continuous helix at the calculated pitch. Steel members
  are drawn to the real cross-section of the chosen shape (W root fillets, S and C flanges with the 2 on 12 inner
  slope, angle legs, HSS corner radii, pipe), with hex bolts, washers and nuts, fillet welds, splice and gusset
  plates, and J-bolt anchor rods on a grouted base plate. Geometry helpers are in `js/ui/viz/geom.js`.
- **Play** loops a 10 second animation: the load rises to the design load and on to failure at
  design load ÷ governing D/C, with cracks appearing where the cracking load is passed, then the
  failure motion for the governing check (flexural hinge, diagonal shear, punching, buckling,
  bolt shear, overturning and so on). Movements are exaggerated.

The views are illustrative, not a finite element analysis. Models are built in `js/ui/viz/models.js`
(pure, testable in node) and drawn by `js/ui/viz/viz3d.js`.

## Run the site

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open http://127.0.0.1:8000/ . Any static file server works. The site is served from the
repository root (GitHub Pages: branch `main`, root folder; the empty `.nojekyll` file is required).

## Run the tests

```bash
node tests/run.mjs
```

Runs every case in `tests/cases/*.json` against the calculation files and exits non-zero on a
failure. Tolerance is 0.2% on each expected number. Add a module name to run one suite, for
example `node tests/run.mjs beam-flexure`.

Browser smoke test (needs Playwright, a development tool only):

```bash
node tests/smoke.mjs
```

It starts its own static server, loads every preset of every built module in SI and English units
and in light and dark themes, and checks the page text, the verdict and the layout widths.

Drawing views: `node tests/viz.mjs` checks every preset's 3D model in node (finite stresses and
movements). `node tests/viz-browser.mjs [module] [--shots]` opens the Stress, 3D and Play views of
every module in a browser and checks that they draw without console errors (`--shots` saves
screenshots to `tests/shots/`).

Detailing export and print menu: `node tests/export-browser.mjs [module]` exports the detailing of every
detailing module and mode as PDF and DXF into `tests/shots/exports/` and checks the print menu (Diagram, 3D,
Stress, Detailing). `python3 -I tools/check_exports.py tests/shots/exports` then opens each DXF in ezdxf
(audit) and each PDF in pypdf (`pip install ezdxf pypdf`). The exports are written by `js/ui/export.js`
without any library: a vector A4 PDF and an AutoCAD R12 DXF on layers, framed with "ACIP T.I.P. QC SC"
round the border. DWG is not written (closed format); open the DXF in AutoCAD and use Save As.

Edition layer: `node tests/edition.mjs` (also run by `node tests/run.mjs`) checks that NSCP 2025 has every
value path of NSCP 2015 and that an override changes only what it should.

Independent Python checks of the expected answers are in `tools/`.

## Layout

```
index.html              shell: top bar, sidebar, main outlet, footer
css/                    tokens.css (variables), app.css (components), print.css (A4 report)
js/app.js               boot, router, global state, theme
js/core/                registry, units, format, steps, storage, report, shapes
js/ui/                  UI kit: fields, tabs, step bar, verdict, check rows, solution, drawing kit, workspace
js/codes/               nscp2015.js (edition data), theory.js (textbook data), index.js (edition registry)
js/modules/<group>/     x.calc.js (pure formulas) and x.ui.js (module definition and drawing)
js/modules/rc/          rcSection.js (interaction engine), devLength.js (development and splices), common.js
js/modules/steel/       groupElastic.js (elastic bolt and weld groups), common.js, fields.js
js/modules/found/       common.js (net pressure, two-way shear, footing steel)
js/modules/matrix/      direct stiffness engine and the Matrix Analysis calculators (see below)
presets/                examples and test cases per module
data/                   steel-shapes.csv and the generated steel-shapes.json
js/ui/viz/              models.js (3D, stress and animation models) and viz3d.js (three.js viewer)
tests/                  run.mjs, smoke.mjs, viz.mjs, viz-browser.mjs, export-browser.mjs, cases/*.json
vendor/fonts/           IBM Plex Sans and IBM Plex Mono (SIL Open Font License)
vendor/three/           three.js 0.160.1 module build and OrbitControls (MIT)
```

## Rules the code follows

- Formulas live in `*.calc.js` files: no DOM access, no globals, no rounding.
- No code factor, limit or clause number is written in a calc file. They are read from the edition
  object in `js/codes/nscp2015.js`.
- Internal math is SI. Values that cross the calc boundary use the displayed SI unit of their
  quantity (mm, mm², MPa, kN, kN·m, kPa, kN/m, m); English units are converted at the input and
  output boundary only.
- Every `solve(input, ctx)` returns the same result shape (Section 4.2 of the hand-off). The UI,
  the printed report and the copied text are all built from that one object.

## Add a module

1. Write `js/modules/<group>/<name>.calc.js` exporting `solve(input, ctx)` and `compute(input, ctx)`
   (the raw numbers the tests compare). Read every factor and clause key from `ctx.edition`.
2. Write `js/modules/<group>/<name>.ui.js` exporting the module definition: `id`, `title`,
   `methods`, `modes`, `steps`, `fields(mode, method, values, edition)`, `presets`, `solve`, `draw`.
3. Add its presets in `presets/` and its test cases in `tests/cases/`.
4. Register the loader in `js/core/registry.js` (the module row is already in the list). The smoke test
   picks up every registered module by itself.
5. Regenerate the test cases from the presets and run both suites:

```bash
node tools/sync-cases.mjs
```

```bash
node tests/run.mjs
```

```bash
node tests/smoke.mjs
```

List inputs (bar layers, bolt coordinates, weld segments) use the field type `list` with `columns`.

## Add a code edition

An edition is a data file in `js/codes/`. Build a new one from an existing edition with
`derive(base, overrides, meta)` from `js/codes/derive.js` (as `js/codes/nscp2025.js` does), register it in
`js/codes/index.js`, and set `enabled: true` when its values are complete. No calculator file changes: the
calculators read every factor, table and clause number from the edition (`node tools/audit-literals.mjs` lists the
numbers left in calculator files).

## Adding NSCP 2025

`js/codes/nscp2025.js` is in place as a draft: it is NSCP 2015 with nothing changed, it is disabled, and it can be
picked only by opening the site with `?edition-preview=1` (for example `index.html?edition-preview=1`). While it
is selected, every calculator page and printed report shows "NSCP 2025 (TBE): values to be entered. Results
repeat NSCP 2015." When the NSCP 2025 text is available:

1. Run `node tools/edition-checklist.mjs`. It writes `docs/NSCP2025_CHECKLIST.md`, one row per value and clause
   of NSCP 2015 with an empty NSCP 2025 column. Fill that column from the code.
2. Enter each changed value as an override in `nscp2025.js`, by path (`'concrete.phi.shear': 0.75`) or as nested
   objects (`steel: { compression: { phi: 0.90 } }`). Arrays are replaced whole. A few entries are functions with
   their numbers inside (for example `concrete.beta1`, `concrete.Ec`, `concrete.fr`): override the function if
   those numbers change.
3. Change clause numbers in `clauses`, per clause key: `'clauses.steel.comp.Fcr': { nscp: '505.3' }`.
4. For a provision that is new in NSCP 2025, add a new key to both editions (NSCP 2015 gets `null` or its old
   value) and read it in the calculator.
5. Run `node tests/edition.mjs` (parity of the two editions and the override test; also part of
   `node tests/run.mjs`), then the full test suite.
6. Set `enabled: true` and `status: 'final'` in `nscp2025.js` and drop "draft" from its label.

## Matrix Analysis

The group **Matrix Analysis** (Truss, Beams, Frames, Bars (axial)) solves plane trusses, beams, plane
frames and axially loaded bars by the direct stiffness method (Kassimali, *Matrix Analysis of Structures*,
SI 3rd ed.). One engine in `js/modules/matrix/` serves every calculator:

```
linalg.js       dense matrices: multiply, solve (partial pivoting), inverse for display, stability test
elements.js     member stiffness in local axes, transformation T, static condensation for releases
fef.js          fixed-end forces from the Hermite shape-function integrals (exact for partial loads)
dsm.js          the engine: validation, assembly by DOF name, partition, solve, reactions, end forces
stations.js     N, V, M and the exact deflected shape along each member; exact moment peaks
analysis.js     shared calc layer: vals for the tests, checks, warnings, notes, worked solution
truss.calc.js   beam.calc.js   frame.calc.js   bar.calc.js   beamSpans.js (the "By spans" input of Beams)
truss.ui.js     beam.ui.js     frame.ui.js     bar.ui.js
mxui.js         units choice, fixed-decimal results, tables, the Matrices card, report sections,
                the section helper (Fill A and I) and problem export / import as JSON
matrixTable.js  labelled matrices with the partition colours (Kpp yellow, Kps red, Ksp blue, Kss green)
modelCanvas.js  the model drawing after the Excel programs (truss tension/compression, FBD, frame with
                loads and reactions) and input on the drawing (add joints and members)
diagrams.js     the result diagrams after the Excel programs: beam elastic curve, SFD and BMD on the FBD's
                x scale; frame deflected shape, N, V, M; bar N, u and diagram values (no Stress or 3D view)
signs.js        the sign-convention figures of the Setup step
```

- **Units.** The matrix calc files work in one consistent set of units, an exception to the site rule
  above. In SI and English modes the UI converts every input to kN and m before calling the calc and
  converts the results back for display (`mxui.js`, `toCalc`). The Setup step also offers
  **Consistent units**: numbers are used exactly as typed, for book problems given with E = A = 1 or
  EI constant. Every matrix test case runs in Consistent units.
- **Inclined rollers** are exact: the joint's axes are turned to the rolling surface (K′ = Rᵀ K R,
  Kassimali 9.4), no stiff spring.
- **Presets and tests.** `presets/matrix-truss.js`, `matrix-beam.js` and `matrix-frame.js` come from the
  owner's Excel test tabs (generated by the hand-off bundle's `tools/make_presets.py`; do not edit them
  by hand). `presets/matrix-beam-spans.js` holds the By spans tests; the same beams typed by joints are
  in `tools/spans-cases/`. `node tools/sync-cases.mjs` copies `expect` and `expectRef` into
  `tests/cases/`, and `node tests/run.mjs` compares both (an expected 0 passes within 10⁻⁶ of the
  largest value of its kind). Engine unit tests: `node tests/matrix-engine.mjs` (also run by `run.mjs`).
  The Bars tests (`presets/matrix-bar.js`) come from the closed-form hand solutions and an independent
  numpy solver: `python3 tools/bar_reference.py` (output in `tools/bar_reference_output.txt`).
- **Saving.** Inputs are kept in the browser as they are typed. The Setup step exports a problem as a JSON
  file (the input schema in the site's SI input units, or as typed in Consistent units, plus
  `{ module, mode, units, version: 1 }`) and imports it again.

## Structural Theory

The group **Structural Theory** solves determinate and indeterminate structures by the classical hand methods of
Kassimali, *Structural Analysis* (6th SI) and Hibbeler, *Structural Analysis* (8th), step by step, the way a student
writes them. Modules are built in phases (hand-off THEORY Section 12); the ones not built yet show "Planned".

```
js/modules/theory/
model.js        input normalising: joints (letters), members, supports, hinges, releases; beam-mode spans and loads
loads.js        member loads in local components, simple-beam end reactions, fixed-end forces
statics.js      Kassimali's counts, the equilibrium matrix and its rank, the mechanism, the determinate solve
crosscheck.js   the same structure through ../matrix/dsm.js (stiffness method) for the check row
draw.js         the structure drawing (lettered joints) built from the Matrix Analysis symbols
stui.js         shared tables (joints, members), the Signs card
common.js       the determinate run shared by modules 2 and 3 (stop on unstable or indeterminate, checks, shapes)
equations.js    the worked equations: reactions one unknown at a time, joints, sections
sections.js     N, V, M at any point, key points, exact extremes, zero-shear and inflection points
sdiagrams.js    shear, moment and axial diagrams (beams stacked; frames drawn on the members) and the shape
loadrows.js     the member-load table (directions in words) and its conversion to the calculation input
trussShapes.js  standard truss shapes (Pratt, Howe, Warren, K, Fink ...) for quick input
elastic.js      the group's own plane-frame stiffness solve (1/EI rule, releases, settlements, elongations) and the
                exact elastic curves (polynomials per segment) with the maximum deflection
deflmethods.js  double integration, moment-area, conjugate beam, virtual work, Castigliano: each by its own route
ddiagrams.js    Deflections drawings (M/EI diagram, elastic curve, displaced shapes)
influence.js    influence lines (unit load along the beam, the stringers of a floor system or a truss chord; exact at the
                kinks), wheel series (every axle on every kink), absolute maximum of a simple beam (exact quadratic)
idiagrams.js    influence-line panels with the Müller-Breslau shape, loading arrangements, the wheel-series step player
viz.js          3D / Stress / Play model builders, registered in js/ui/viz/models.js (diagram ribbons with a
                Show: selector; members coloured by N, V or M in the Stress view)
<module>.calc.js and <module>.ui.js
```

**Sign conventions** (Kassimali 5.1): x right and y up; joint loads FX + right, FY + up, M + counterclockwise; N
tension +; V the sum of the local +y forces on the part between end i and the section; M sagging +; displacements +
right and + up, rotations + counterclockwise; end moments of slope-deflection and moment distribution counterclockwise
on the member +.

**Determinacy and stability.** Beams and frames compare 3m + r with 3j + ec (an inclined roller counts one
reaction; a joint where all k member ends are hinged and nothing holds the rotation gives ec = k − 1); trusses compare
m + r with 2j. The rank of the equilibrium matrix (three equations per joint, unknowns the reactions and each member's
N, Mi and Mj; moment rows that involve nothing are the equations of condition and are dropped) catches geometric
instability the counts miss; a null vector of its transpose is the mechanism drawn dashed and played in 3D.

**Deflections.** The stiffness solve gives the answers; the chosen method writes its own worked solution and
reaches the same numbers by its own route (constants of integration, reference tangent and tangential deviations,
the conjugate beam solved by the statics engine, unit-load integrals), and a check row compares them. A blank E, I
or A counts as 1 and the answers are printed as coefficients of 1/EI (kN·m²/EI, kN·m³/EI; kN·m/EA for trusses).
`tests/theory-engine.mjs` runs every Deflections preset through every method of its mode.

**Influence lines and moving loads.** The lines come from the determinate solve with the unit load at each kink
(both sides of a jump), so they are exact; their areas are checked against a unit uniform load. In Play a truck built
from boxes and cylinders (axles at the spacings typed, dual wheels above 100 kN) crosses the deck; the structure
deflects under it from stiffness solves precomputed along the trip, and the influence line stands behind the
structure with a marker under each axle.

**Indeterminate structures.** The stiffness solve gives the answers; the force method (redundants chosen so the
primary structure stays stable, or typed), the three-moment equation, slope-deflection (sway unknowns from the
independent joint translations with inextensible members; shear equations by virtual work) and moment distribution
(with the sidesway correction and a step player over the distribution table) each reach them by their own route and
are checked. `tests/theory-engine.mjs` runs every preset through every method.

**Approximate analysis; cables and arches.** `approx.js` splits each member at its assumed inflection points (0.1 L
and 0.9 L of each girder for vertical loads; the middle of every member for the portal and cantilever methods), adds
the method's assumption rows to the equilibrium matrix (interior columns twice the shear of exterior ones; column
axial forces in proportion to the distance from the centroid of the column areas) and solves by least squares,
checking the residual. `cables.js` gives the cable shape y = chord − M/H through the known sag, the parabolic cable
under a uniform load, and the three-hinged arch (parabolic or circular) with N, V and M at any section and its
thrust line.

**3D views.** Members are real AISC sections drawn to scale (a W shape about L/20 deep with its web in the plane of
bending; truss bars double angles back to back on gusset plates with bolts), supports are drawn as their boundary
condition (pedestal, base plate, clevis and pin; rollers under a bearing plate; members built into a concrete block),
diagrams are translucent closed prisms standing on the members in the plane of bending (blue +, red −) with their
peak values labelled, and axial forces are sleeves (red tension, blue compression). Deformed members are cut into
120 or more segments and keep their sections square to the bent axis. Moving loads cross a bridge (girders or a
through truss with floor beams, stringers, slab, wearing surface and barriers) in a tractor-trailer or rigid truck
built from the typed axle loads and spacings; its wheels roll. The viewer gained three optional features for this:
text labels (`model.labels`), parts without outlines (`lines: false`) and emissive or roughness overrides.

**Tests.** The 77 book problems are transcribed in `tools/theory/make_cases.py` (cases in `tools/theory/cases/`).
`python3 tools/theory/theory_reference.py` solves every one independently with numpy (equilibrium matrix and a
separate stiffness solve) and must print `349 of 349 book values reproduced (0 differ).`
`tools/theory/make_presets.py` writes `presets/theory-*.js` (expect = the book-checked values, expectRef = every
other reference value, both compared at 0.2%; book = as printed, for the record). Copy into `presets/` only the files
of the modules that are built, then run `node tools/sync-cases.mjs`. `tests/theory-engine.mjs` holds the engine unit
tests (run by `tests/run.mjs`).

## Steel shapes

`data/steel-shapes.json` is generated by hand from the CSV and committed:

```bash
node tools/build-shapes.mjs data/steel-shapes.csv > data/steel-shapes.json
```

```bash
python3 tools/validate_shapes.py data/steel-shapes.csv
```

The shape list is used exactly as supplied. Nothing in the code depends on which shapes exist.

Source: the AISC Shapes Database v16.0 (August 2023, metric columns), 2,300 shapes in 14 families:
W 289, M 16, S 28, HP 22, C 32, MC 40, L 137, WT 289, MT 14, ST 28, 2L 639 (each back-to-back spacing a row),
rectangular and square HSS 525 (`HSS`), round HSS 190 (`HSSR`) and pipe 51 (`PIPE`). The CSV is rebuilt with

```bash
python3 -I tools/aisc_shapes.py SHAPE160.xlsx data/steel-shapes.csv > new.csv   # needs openpyxl
```

- The W, S, C and L rows keep the values and names of the Gillesania appendix (they agree with v16.0 within 2 %,
  rounding only); the six W shapes new in v16.0 are named by the same rule (depth in inches × 25, mass =
  ceil(lb/ft × 1.488)). HSS and pipe take the AISC values with the names of the old generator
  (`tools/hollow-shapes.mjs`, kept for reference); HSS273.1x9.3, no longer in v16.0, is kept. M, HP, MC, tees and
  double angles use the AISC metric label with a lower-case x. Column `aisc_si` holds the AISC metric label of every
  row, and the shape picker searches it too (W1100x432 and W1100x433 find the same shape).
- `bf_2tf` holds bf/2tf for I-shapes and tees, b/t for channels, angles and HSS walls, D/t for round HSS and pipe;
  `h_tw` holds h/tw for I-shapes and channels, h/t for HSS walls, D/t for round sections and d/tw (stem) for tees.
  `t` is the design wall of HSS and pipe (0.93 × nominal).
- Double angles: `d` is the connected (back-to-back) leg, `b` the outstanding leg, `x` the centroid of one angle
  from the back of the connected leg (x̄ for shear lag, Case 2), `gap` the spacing in mm, `legs` LLBB, SLBB or EQ.
  `ry` is for that spacing. Tees: `y` is the flange face to the centroid (x̄ for Case 2, flange connected).
- `ro` and `H` (flexural-torsional buckling constants) are stored for every shape that has them. Double angles also
  carry `J` (twice one angle's), `ri` (rz of one angle) and `rib` (r of one angle about its axis parallel to the
  connected leg) for Sec. 505.6; single angles carry `Iw` and `Sw` (major principal axis, least Sw of the three points).
- `python3 tools/validate_shapes.py` skips five rows whose published values do not satisfy its relations
  (large pipes and M4X3.2, see the list in the file).

Use in the modules:
- Tension members take every family. Beam-columns and base plates take the I-shapes W, M, S and HP.
- Compression: I-shapes, HSS and pipe by Sec. 505.3; channels, tees and double angles also by flexural-torsional
  buckling (Sec. 505.4, with the built-up modification of Sec. 505.6 for double angles: snug-tight or welded
  connectors and the a/ri ≤ 0.75 KL/r check); single angles by the effective slenderness of Sec. 505.5 (leg ratio
  up to 1.7). Sections with slender elements stop (Sec. 505.7 is not built).
- Beams: channels by Sec. 506.2 with c = (ho/2)√(Iy/Cw); tees and double angles by Sec. 506.9 (stem in tension or in
  compression; flange local buckling for tees); equal-leg single angles by Sec. 506.10 (geometric axis with no
  restraint, restraint at the point of maximum moment, continuous restraint, or major principal axis; toe in
  compression or tension). Eq. 506.10-4b is used with the square on Lt/b² as in AISC 360-05 F10-4b (NSCP 2015
  prints it without). Shear covers I-shapes, channels and single angles (Sec. 507.4, kv = 1.2). Not covered:
  unequal-leg angles in flexure (βw is not in the table), shear of tees and double angles, and local buckling of
  the outstanding legs of double angles in flexure (not in Sec. 506.9 of NSCP 2015).
- `tools/design_checks.py` re-implements all of these from the code text and checks tests ST-C5 to ST-C11,
  ST-B7 to ST-B15 and the design searches ST-CD4, ST-CD5 and ST-BD4.

## Disclaimer

For study and preliminary design. Verify results against the governing code.
