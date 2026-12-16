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
  `repeat_until` condition check. Keep it framework-free.
- `src/lib/blocks.ts` holds immutable block-tree operations and palette
  factories; `src/lib/presets.ts` builds deterministic example grids/programs
  (deterministic ids keep SSR and hydration markup identical).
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
  shift by `+1` (`robotBoardCol/Row`). Border tiles are not inputs.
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
- `Screensaver.svelte` is mounted by `BaseLayout` and has two modes:
  - `entry`: the full-screen overlay is server-rendered visible on every page
    load and acts as Robot Lab's entry page. A primary click/touch anywhere or
    any non-modifier key dismisses it with a CRT power-off animation and moves
    focus to `#main`. Only after hydration does the `is-ready` state reveal the
    canvas scene (a short boot line covers the pre-hydration frame).
  - `screensaver`: navbar buttons carrying `data-open-screensaver` reopen the
    same overlay; here clicks make water splashes and `Esc`/the action button
    closes it and restores focus to the trigger.
  The overlay is a fixed `role="dialog"` element, not a native `<dialog>`, so it
  can be in the SSR HTML without a flash. While open it sets `inert` on the
  other body branches (skipping the `<astro-island>` branch that contains the
  overlay itself) and locks scroll via `html.screensaver-open` plus the
  `:has(.screensaver:not([hidden]))` fallback. It owns lifecycle, focus,
  reduced-motion handling, pointer events and the HTML HUD; the canvas work
  lives in `src/lib/screensaver.ts` and uses the `RippleField` simulation in
  `src/lib/ripple.ts`. Fira Code is self-hosted in `public/fonts/`. Reduced
  motion shows a single static frame, skips the entry/exit animations and
  disables the water loop.

## Rules

- UI copy is Italian (`tu` form, clear and short); code, comments and tests are
  English.
- The screensaver must keep working offline: no remote fonts, scripts or images,
  and the robot face is drawn as text on canvas rather than loaded as an asset.
- `repeat_until` is a pre-test loop (Scratch semantics): check first, skip the
  body if already true. Conditions may only reference slots `A`/`B` and numbers.
- Keep values safe integers; the 600-step limit and moves past the `-1`
  perimeter are user-facing errors, not crashes. Crossing the editable grid's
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
