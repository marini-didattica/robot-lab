# AGENTS.md

Robot Lab is a small browser-only block-programming game: a robot moves on a
numbered grid, reads cells into memory slots `A`/`B`, performs arithmetic and
repeats blocks until a memory condition is true. Its visual language is a dark
phosphor-terminal lab matching the screensaver: near-black teal backdrop with
subtle dot grid and scanlines, `#68f5d6` mint accents, amber `#ffd27a` and
green `#82ffa6` highlights, Fira Code for UI/labels and Inter for prose. The
site intentionally ships one dark theme; there is no light theme or toggle.

## Architecture

- Astro 7 static site + Svelte 5 island (`RobotGame.svelte`, `client:load`) +
  Tailwind CSS 4.
- `src/lib/engine.ts` is the single source of truth for semantics: a pure
  generator interpreter (`runProgram`) yielding one event per action and per
  loop condition check. Keep it framework-free.
- `src/lib/blocks.ts` holds immutable block-tree operations and palette
  factories; `src/lib/presets.ts` builds deterministic example grids/programs
  (deterministic ids keep SSR and hydration markup identical). There are eight
  presets (`due-monete`, `danza`, `moneta-fondo`, `angoli`, `somma-riga`,
  `somma-perimetro`, `tutte-monete`, `somma-totale`); `DEFAULT_PRESET_ID` is
  `due-monete`, a manual preset with two coins and an empty program. `danza`
  sets `stepLimit: Infinity` so its endless loop actually keeps running until
  Pause/Reset; keep that override tied to the loaded preset. Example programs
  for coins/corners/perimeter/full-grid sums must stay dimension-independent:
  use the `whileNotBorder` (`Ripeti mentre A ≠ -1`) sentinel loops and helper
  actions in `presets.ts` instead of hard-coding forward counts. Tests cover
  multiple grid sizes (including 1-row and 8×8) and keep `somma-totale` under
  the 600-step limit for an 8×8 grid.
- `BlockWorkspace.svelte` owns the palette and recursive block editor. Insertion
  via palette clicks uses an explicit cursor (`insertTarget`); drag & drop uses
  drop gaps that are always in the layout plus each list's end zone. Do not make
  drop zones appear only during drag: it shifts the blocks and breaks aiming.
- `RobotGame.svelte` owns execution state (`idle | running | paused | done |
  error`), the grid editor, transport controls, status bar and guide dialog.
  Editing the grid/program while not running resets the robot to the start.
  Engine `Grid` only stores editable cells; the rendered board adds a one-cell
  sentinel ring (`boardCols = grid.cols + 2`, `boardRows = grid.rows + 2`).
  Robot engine coordinates range from `-1` to `rows`/`cols`, and UI positions
  shift by `+1` (`robotBoardCol/Row`). Border tiles are not inputs. Grid rows
  may be as short as 1 (`MIN_GRID_ROWS = 1`), while columns stay `MIN_GRID_COLS
  = 2` and both max out at 8.
- Coins (`Grid.stars: boolean[][]`, parallel to `cells`) are placed with the
  toolbar star toggle. In star mode the number inputs are disabled and a
  `.star-toggle` button overlays each editable cell; leaving star mode returns
  to number editing. The intro contains only the eyebrow, title and example
  pill strip (the old lead paragraph was removed), and the strip is a
  single-line horizontal scroller. Example pills must not translate vertically
  on hover: the scroller clips overflow, so animate colour/border/shadow only.
 `collectedStars` in `MachineState` holds keys from
  `starKey(row, col)`; `runProgram` seeds the starting cell's coin on run start
  and `forward` adds a coin when entering a new cell, emitting `starPicked`.
  Editing/loading/resetting clears `collectedStars`; numbers-only tools keep
  `stars` intact. The UI mirrors this with the `.star-badge` on uncollected
  coin tiles and the `collected/total` `.star-counter` in the stage header.
- The app is locked to the viewport: `html`, `body` and `main` are
  `overflow: hidden` and flex-constrained. `.game-wrap` fills the remaining
  height; `.stage-canvas` is a size container so `.grid-area` can fit via
  `cqh`; the program workspace/palette scroll internally. At `max-width:
  1024px` the two cards share one grid cell and the `.panel-switch` tabs swap
  between grid and program; no page-level scrolling should be reintroduced.
  Short viewports compact the intro/footer and hide the footer under `720px`
  width or `560px` height.
- `MemoryBubble.svelte` renders the cloud-shaped memory bubble over the robot;
  the robot overlay is `.robot-anchor` positioned by percentages over the grid,
  and `ResizeObserver` supplies the cell width for edge-aligned bubbles.
- `Screensaver.svelte` is mounted by `BaseLayout` and renders one overlay that
  is server-rendered visible on every page load as Robot Lab's entry page, and
  is reopened identically by navbar buttons carrying `data-open-screensaver`.
  There is no separate entry/screensaver mode: look, labels, hints and
  interactions must stay identical in both cases (top-left `ACCESSO`,
  `INVIO / Entra` action button, “clicca o premi un tasto per entrare” hint,
  pointer cursor). A primary click/touch anywhere, any non-modifier key or the
  action button dismisses it with a CRT power-off animation and restores focus
  to the navbar trigger when reopened, otherwise to `#main`. Only after
  hydration does the `is-ready` state reveal the canvas scene (a short boot line
  covers the pre-hydration frame).
  The overlay is a fixed `role="dialog"` element, not a native `<dialog>`, so it
  can be in the SSR HTML without a flash. While open it sets `inert` on the
  other body branches (skipping the `<astro-island>` branch that contains the
  overlay itself) and locks scroll via `html.screensaver-open` plus the
  `:has(.screensaver:not([hidden]))` fallback. It owns lifecycle, focus,
  reduced-motion handling, pointer events and the HTML HUD; the canvas work
  lives in `src/lib/screensaver.ts` and uses the `RippleField` simulation in
  `src/lib/ripple.ts`. Pointer movement stirs the water; clicks do not splash,
  they dismiss the overlay. Fira Code is self-hosted in `public/fonts/`.
  Reduced motion shows a single static frame, skips the entry/exit animations
  and disables the water loop.

## Rules

- UI copy is Italian (`tu` form, clear and short); code, comments and tests are
  English.
- The screensaver must keep working offline: no remote fonts, scripts or images,
  and the robot face is drawn as text on canvas rather than loaded as an asset.
- The loop block is a pre-test **while** loop (UI label `Ripeti mentre`; its
  legacy internal type name is `repeat_until`): check the condition first,
  execute the body while it is true, and exit when it becomes false. A
  condition that is false from the start skips the body. Conditions may only
  reference slots `A`/`B` and numbers. New loops default to `A ≠ 0`; presets use
  `≠` conditions (`A ≠ 0`, `A ≠ -1`, `B ≠ 0`) to repeat until zero/the edge.
- Keep values safe integers; the 600-step limit (unless a preset overrides it)
  and moves past the `-1` perimeter are user-facing errors, not crashes. Coins
  live outside the numeric cells: they never alter `Leggi`/`Calcola` values and
  are only collected by the robot occupying their cell. Crossing the editable grid's
  edge is valid: it lands on the perimeter (`BORDER_VALUE = -1`), which
  `read_a`/`read_b` read like any other cell via `cellValueAt`.
- Blocks use four dark tinted terminal tones (move/cyan, read/amber,
  compute/violet, loop/green) with light ink so every palette item, workspace
  block and guide chip stays readable. Shared tone tokens live in
  `src/styles/variables.css` (`--tone-*`).
- The site backdrop (`.site-backdrop` in `BaseLayout.astro`) provides the
  fixed CRT glow, dot grid and scanlines. Keep it behind content (`z-index: 0`)
  and leave dialogs in the top layer.
- Run `bun test`, `bun run check` and `bun run build` after changes.
- Do not add backend calls or external assets: the game must work offline and
  keep all state in the browser.
