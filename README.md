# Robot Lab

A browser-only block-programming game for the classroom: draw a grid of numbers,
program a small robot with snap-together blocks, and watch its two memory slots
(`A` and `B`) change inside a thought bubble above its head.

Built with [Astro](https://astro.build) + Svelte 5 islands + Tailwind CSS 4.
The whole site wears the same dark phosphor-terminal look as its screensaver:
Fira Code UI labels, mint and amber accents, CRT scanlines and tinted block
tones. Everything runs locally in the browser: there is no backend and no data
leaves the machine.

## What you can do

- **Draw the grid** — choose 2–8 columns and **1–8 rows** (one-row boards are
  supported), type a number in every cell, or fill/reset the numbers with one
  click. The editable grid is always surrounded by a non-editable ring of `-1`
  cells marking the edge of the board. The robot starts in the top-left
  editable cell facing right.
- **Place coins (stars)** — the star button in the grid toolbar toggles coin
  placement mode: click or tap cells to add/remove star-shaped coins. A counter
  next to the *Griglia* title shows `collected/total`.
- **Pick up coins** — when the robot starts on a coin or moves onto a cell with
  one, it collects it automatically and the coin disappears. Moving over the
  same cell again does not count twice.
- **Program with blocks** — click a block in the palette to add it at the
  insertion cursor, or drag blocks onto the workspace. Blocks can be reordered,
  moved in and out of loops, or deleted.
- **Move and turn** — `Avanti` moves one cell forward and picks up any coin on
  the destination cell; `Sinistra` and `Destra` turn 90° in place.
- **Use memory** — `Leggi in A` / `Leggi in B` copy the number under the robot
  into a memory slot. `Calcola` assigns or updates a slot, e.g. `A = A + 1`,
  `B = A × 2`, `A = 0`.
- **Loop with a condition** — `Ripeti mentre <condizione>` is a pre-test
  *while* loop on a comparison that can only involve `A`, `B` and numbers
  (`A ≠ 0`, `A < B`, `B ≥ 5`, …): while the condition is true the nested blocks
  run and the condition is checked again; when it becomes false the loop exits
  (and a condition that is false from the start skips the body).
- **Watch the robot think** — the robot's memory lives in a cloud-shaped
  thought bubble attached to its head. Values pop when they change.
- **Control execution** — run/pause, advance one step at a time, reset, and
  change the speed (0.5×, 1×, 2×, 4×). The block being executed is highlighted.
- **Start from examples** — eight ready-made activities:
  1. *Raccogli 2 monete* — manual start: the grid has two coins and no program.
  2. *Fai ballare il robot* — two steps to the centre, then an endless loop of
     360° spins, a forward step, a 180° turn, a forward step, another 360°, a
     forward step, a 180° turn and a forward step; pause or reset to stop it.
  3. *Moneta in fondo* — a border-sentinel loop walks forward until it reads
     the `-1` edge and collects the far coin; works at any row width.
  4. *Monete negli angoli* — border-sentinel loops reach all four corners;
     works at any grid size, including a single row.
  5. *Somma in riga* — sum a straight row until the `-1` border; works at any
     row width.
  6. *Somma sul perimetro* — sum only the outer cells using `-1` border loops;
     works at any grid size, including a single row.
  7. *Tutte le monete* — visit every column using `-1` border loops and collect
     all coins; works at any grid size.
  8. *Somma totale* — visit every column using `-1` border loops and sum all
     values; works at any grid size.
- **Read the guide** — the *Come si gioca* dialog summarises the rules and every
  block; the UI is in Italian, uses a single dark terminal theme, and supports
  reduced-motion preferences.
- **Enter through the terminal entry page** — every visit opens on the
  full-screen CRT-style ASCII scene: code tokens and glyph columns rain behind
  a reactive robot face, while moving the pointer sends water ripples through
  the characters. Click or tap anywhere, press any key, or use the *INVIO
  Entra* button to reveal Robot Lab. The navbar's *Salvaschermo* button reopens
  exactly the same screen later; the same gesture returns to the game.
  Reduced-motion preferences show a static frame.

## Language reference

| Block | Behaviour |
| --- | --- |
| `Avanti` (forward) | Moves one cell in the current direction and collects a coin on the destination cell. Stepping out of the editable grid lands on the `-1` perimeter; trying to leave the perimeter stops the program with an error and the robot stays put. |
| `Sinistra` / `Destra` (left / right) | Rotate 90° counter-clockwise / clockwise. |
| `Leggi in A` / `Leggi in B` (read_a / read_b) | Copy the current cell's number into slot `A` or `B`; on the perimeter this reads `-1`. |
| `Calcola` | `target = left op right`, where `target` and `left` are slots, `op` is `=`, `+`, `−`, `×`, and `right` is a number or a slot. `=` assigns, e.g. `A = 0`; arithmetic reads both operands before writing the target. |
| `Ripeti mentre ...` (`repeat_until` in code) | Pre-test while loop: runs the body while the condition on `A`/`B` and numbers is true and exits as soon as it is false. |

The start cell also counts for coin collection: if it holds a coin, it is
picked up as soon as the program starts. `Grid` carries two parallel matrices,
`cells` (numbers) and `stars` (`boolean`, coins); the runtime state tracks
`collectedStars` by `"row,col"` key.

Initial state: robot at the top-left editable cell (row 0, column 0 in engine
coordinates), facing east; `A = 0`, `B = 0`. The visible board is
`(cols + 2) × (rows + 2)`: robot coordinates run from `-1` to `rows` / `cols`,
and any coordinate on `-1` or on `rows` / `cols` is a non-editable perimeter cell
whose value is `-1`. A loop such as `Leggi in A` → `Ripeti mentre A ≠ -1` →
(`Avanti`, `Leggi in A`) therefore stops on the edge. The interpreter stops
after 600 steps to catch infinite loops (the *Fai ballare il robot* preset
intentionally raises this limit to infinity so the dance continues until paused
or reset), and numbers are kept as safe integers.
Editable grid cells accept integers from −999 to 999; block operands clamp to
±999 999.

The interface is a single fixed-viewport workspace: the page itself never
scrolls, blocks and palette scroll inside their panels, and narrower screens use
the *Griglia* / *Programma* panel switch instead of stacking cards.

## Development

```sh
bun install
bun run dev      # http://localhost:4321
bun test         # engine + block-tree tests (bun:test)
bun run check    # astro check (TypeScript + Svelte diagnostics)
bun run build    # static output in dist/
bun run preview  # serve the production build
```

The Astro dev server can also be run in background mode with `astro dev --background`
(manage it with `astro dev status`, `astro dev logs`, `astro dev stop`).

## Project layout

```text
src/
  lib/
    engine.ts       pure generator-based interpreter, grid/memory helpers
    engine.test.ts
    blocks.ts       immutable block-tree operations (insert, move, update, …)
    blocks.test.ts
    presets.ts      example grids + programs
    ripple.ts       water-field wave simulation for the screensaver
    ripple.test.ts
    screensaver.ts  canvas scene: ASCII rain, tokens and robot art
  components/
    RobotGame.svelte       game state, grid editor, transport controls, guide
    BlockWorkspace.svelte  palette, recursive block editor, drag & drop
    MemoryBubble.svelte    cloud thought bubble with slots A and B
    RobotSprite.svelte     top-down SVG robot
    Screensaver.svelte     full-screen terminal screensaver dialog and HUD
    Navbar.astro           terminal header, guide and screensaver buttons
  layouts/BaseLayout.astro
  pages/index.astro
  styles/                  terminal-lab tokens, backdrop, CRT utilities
public/
  favicon.svg, fonts/, _headers
```

The interpreter yields one event per action *and* per loop-condition check. That
is what makes single-stepping, pausing, block highlighting and the final summary
possible without a separate simulation model.

## Deployment

The static build is intended for Cloudflare Pages, matching the other
`marini-didattica` sites:

- project: `marini-didattica-robot-lab`
- custom domain: <https://robot-lab.didattica.mattia-marini.com/>
- workflow: `.github/workflows/deploy.yml` (push to `main` or manual dispatch)

Create the Pages project once and add `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` to the repository secrets before pushing. Connect the
custom domain (and its DNS record) in Cloudflare once the first deployment is
live; until then the `*.pages.dev` hostname works.

The Inter variable font in `public/fonts/` is distributed under the SIL Open
Font License (`public/fonts/OFL.txt`). Fira Code, used by the terminal
screensaver and its navbar button, is distributed under the SIL Open Font
License (`public/fonts/FiraCode-OFL.txt`).
