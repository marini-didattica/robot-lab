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

- **Draw the grid** — choose 2–8 columns and rows, type a number in every cell
  (or fill/reset the cells with one click). The robot always starts in the
  top-left cell facing right.
- **Program with blocks** — click a block in the palette to add it at the
  insertion cursor, or drag blocks onto the workspace. Blocks can be reordered,
  moved in and out of loops, or deleted.
- **Move and turn** — `Avanti` moves one cell forward; `Sinistra` and `Destra`
  turn 90° in place.
- **Use memory** — `Leggi in A` / `Leggi in B` copy the number under the robot
  into a memory slot. `Calcola` assigns or updates a slot, e.g. `A = A + 1`,
  `B = A × 2`, `A = 0`.
- **Loop with a condition** — `Ripeti fino a che <condizione>` checks a
  comparison that can only involve `A`, `B` and numbers (`A = 0`, `A < B`,
  `B ≥ 5`, …). It works like Scratch's *repeat until*: if the condition is
  true the body is skipped; while it is false the nested blocks run and the
  condition is checked again.
- **Watch the robot think** — the robot's memory lives in a cloud-shaped
  thought bubble attached to its head. Values pop when they change.
- **Control execution** — run/pause, advance one step at a time, reset, and
  change the speed (0.5×, 1×, 2×, 4×). The block being executed is highlighted.
- **Start from examples** — *Da zero*, *Somma fino a zero*, *Conto alla
  rovescia*, and *Percorso a L* are ready-made grids and programs.
- **Read the guide** — the *Come si gioca* dialog summarises the rules and every
  block; the UI is in Italian, uses a single dark terminal theme, and supports
  reduced-motion preferences.
- **Open the terminal screensaver** — *Salvaschermo* in the navbar opens a
  full-screen CRT-style ASCII scene: code tokens and glyph columns rain behind
  a reactive robot face, while moving or clicking the pointer sends water
  ripples through the characters. `Esc` or *Esci* closes it; reduced-motion
  preferences show a static frame.

## Language reference

| Block | Behaviour |
| --- | --- |
| `Avanti` (forward) | Moves one cell in the current direction. If that would leave the grid, the program stops with an error and the robot stays put. |
| `Sinistra` / `Destra` (left / right) | Rotate 90° counter-clockwise / clockwise. |
| `Leggi in A` / `Leggi in B` (read_a / read_b) | Copy the current cell's number into slot `A` or `B`. |
| `Calcola` | `target = left op right`, where `target` and `left` are slots, `op` is `=`, `+`, `−`, `×`, and `right` is a number or a slot. `=` assigns, e.g. `A = 0`; arithmetic reads both operands before writing the target. |
| `Ripeti fino a che ...` (repeat_until) | Pre-test loop with a condition on `A`/`B` and numbers only. |

Initial state: robot at row 1, column 1, facing east; `A = 0`, `B = 0`. The
interpreter stops after 600 steps to catch infinite loops, and numbers are kept
as safe integers. Grid cells accept integers from −999 to 999; block operands
clamp to ±999 999.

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
