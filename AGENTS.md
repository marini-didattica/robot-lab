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
- `MemoryBubble.svelte` renders the cloud-shaped memory bubble over the robot;
  the robot overlay is `.robot-anchor` positioned by percentages over the grid,
  and `ResizeObserver` supplies the cell width for edge-aligned bubbles.
- `Screensaver.svelte` is a native modal `<dialog>` mounted by `BaseLayout` and
  opened by navbar buttons carrying `data-open-screensaver`. It owns lifecycle,
  focus, reduced-motion handling, pointer events and the HTML HUD; the canvas
  work lives in `src/lib/screensaver.ts` and uses the `RippleField` simulation
  in `src/lib/ripple.ts`. Fira Code is self-hosted in `public/fonts/`.
  Reduced motion shows a single static frame and disables the water loop.

## Rules

- UI copy is Italian (`tu` form, clear and short); code, comments and tests are
  English.
- The screensaver must keep working offline: no remote fonts, scripts or images,
  and the robot face is drawn as text on canvas rather than loaded as an asset.
- `repeat_until` is a pre-test loop (Scratch semantics): check first, skip the
  body if already true. Conditions may only reference slots `A`/`B` and numbers.
- Keep values safe integers; out-of-bounds moves and the 600-step limit are
  user-facing errors, not crashes.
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
