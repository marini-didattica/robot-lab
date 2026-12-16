<script lang="ts">
  import {
    CircleHelp,
    Dices,
    Eraser,
    Minus,
    Pause,
    Play,
    Plus,
    RotateCcw,
    Sparkles,
    Star,
    StepForward,
    X,
  } from '@lucide/svelte';
  import { onDestroy, onMount } from 'svelte';
  import BlockWorkspace from '@/components/BlockWorkspace.svelte';
  import MemoryBubble from '@/components/MemoryBubble.svelte';
  import RobotSprite from '@/components/RobotSprite.svelte';
  import { cloneBlocks } from '@/lib/blocks';
  import {
    BORDER_VALUE,
    cloneGrid,
    countStars,
    createInitialState,
    formatNumber,
    MAX_GRID_SIZE,
    MIN_GRID_COLS,
    MIN_GRID_ROWS,
    resizeGrid,
    runProgram,
    starKey,
    type Block,
    type ExecutionEvent,
    type Grid,
    type Memory,
    type RobotState,
  } from '@/lib/engine';
  import { DEFAULT_PRESET_ID, getPreset, PRESETS, type Preset } from '@/lib/presets';

  type Phase = 'idle' | 'running' | 'paused' | 'done' | 'error';
  type StatusKind = 'neutral' | 'running' | 'paused' | 'success' | 'error';

  const SPEED_OPTIONS = [
    { value: 0.5, label: '0,5×', ms: 920 },
    { value: 1, label: '1×', ms: 520 },
    { value: 2, label: '2×', ms: 280 },
    { value: 4, label: '4×', ms: 120 },
  ] as const;

  const initialPreset = getPreset(DEFAULT_PRESET_ID);
  const initialData = initialPreset.build();

  let grid = $state<Grid>(initialData.grid);
  let blocks = $state<Block[]>(initialData.program);
  let presetId = $state<string>(DEFAULT_PRESET_ID);
  let workspaceRevision = $state(0);

  let phase = $state<Phase>('idle');
  let robot = $state<RobotState>({ ...createInitialState().robot });
  // The sprite faces up; 90deg makes it face east at the start.
  let rotation = $state(90);
  let memory = $state<Memory>({ ...createInitialState().memory });
  let pulseA = $state(0);
  let pulseB = $state(0);
  let activeBlockId = $state<string | null>(null);
  let activeStatus = $state<'running' | 'error' | 'done' | 'idle'>('idle');
  let bumping = $state(false);
  let speed = $state<number>(1);
  let activePanel = $state<'grid' | 'program'>('grid');
  let collectedStars = $state<string[]>([]);
  let starMode = $state(false);
  let presetStepLimit = $state<number | undefined>(initialPreset.stepLimit);
  let status = $state<{ text: string; kind: StatusKind }>({
    text: presetStatusText(initialPreset),
    kind: 'neutral',
  });

  let gridEl = $state<HTMLDivElement | undefined>();
  let guideDialog = $state<HTMLDialogElement | undefined>();
  let cellWidth = $state(76);

  let timer: ReturnType<typeof setTimeout> | null = null;
  let bumpTimer: ReturnType<typeof setTimeout> | null = null;
  let iterator: Generator<ExecutionEvent, void, void> | null = null;

  // The visible board always has a one-cell sentinel ring around the editable grid.
  const boardCols = $derived(grid.cols + 2);
  const boardRows = $derived(grid.rows + 2);
  const boardColList = $derived(Array.from({ length: boardCols }, (_, index) => index));
  const boardRowList = $derived(Array.from({ length: boardRows }, (_, index) => index));
  const robotBoardCol = $derived(robot.col + 1);
  const robotBoardRow = $derived(robot.row + 1);
  const totalStars = $derived(countStars(grid));
  const collectedStarCount = $derived(collectedStars.length);

  const isBusy = $derived(phase === 'running' || phase === 'paused');
  const stepMs = $derived(SPEED_OPTIONS.find((option) => option.value === speed)?.ms ?? 520);
  const bubbleAlign = $derived<'left' | 'center' | 'right'>(
    robotBoardCol === 0 ? 'left' : robotBoardCol === boardCols - 1 ? 'right' : 'center',
  );
  const bubbleGap = $derived(Math.max(12, 26 - cellWidth * 0.08));
  const robotLeft = $derived(((robotBoardCol + 0.5) / boardCols) * 100);
  const robotTop = $derived(((robotBoardRow + 0.5) / boardRows) * 100);
  const primaryLabel = $derived(
    phase === 'running' ? 'Pausa' : phase === 'paused' ? 'Riprendi' : 'Esegui',
  );

  function presetStatusText(preset: Preset): string {
    const base = `Esempio «${preset.label}»: ${preset.description.charAt(0).toLowerCase()}${preset.description.slice(1)}`;
    return preset.manual ? `${base} Programma vuoto: componilo tu con i blocchi.` : base;
  }

  /* ------------------------------------------------------------ lifecycle */

  $effect(() => {
    const element = gridEl;
    const cols = boardCols;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      if (width > 0) cellWidth = width / cols;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  });

  onMount(() => {
    const openFromHeader = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('[data-open-guide]')) {
        event.preventDefault();
        openGuide();
      }
    };
    document.addEventListener('click', openFromHeader);
    return () => document.removeEventListener('click', openFromHeader);
  });

  onDestroy(() => {
    clearTimer();
    if (bumpTimer) clearTimeout(bumpTimer);
  });

  /* -------------------------------------------------------------- helpers */

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function clearBump() {
    if (bumpTimer !== null) {
      clearTimeout(bumpTimer);
      bumpTimer = null;
    }
    bumping = false;
  }

  function resetToIdle(message = 'Robot pronto: premi Esegui per iniziare.') {
    clearTimer();
    clearBump();
    iterator = null;
    const initial = createInitialState();
    phase = 'idle';
    robot = { ...initial.robot };
    rotation = 90;
    memory = { ...initial.memory };
    collectedStars = [];
    pulseA = 0;
    pulseB = 0;
    activeBlockId = null;
    activeStatus = 'idle';
    status = { text: message, kind: 'neutral' };
  }

  function applyEvent(event: ExecutionEvent) {
    const previousDir = robot.dir;
    robot = { ...event.state.robot };
    if (event.state.robot.dir !== previousDir) {
      const step = (event.state.robot.dir - previousDir + 4) % 4;
      rotation += step === 1 ? 90 : -90;
    }
    memory = { ...event.state.memory };
    collectedStars = [...event.state.collectedStars];
    if (event.memoryPulse === 'A') pulseA += 1;
    if (event.memoryPulse === 'B') pulseB += 1;
    activeBlockId = event.blockId;
    activeStatus = event.status === 'error' ? 'error' : event.status === 'done' ? 'done' : 'running';

    if (event.status === 'done') {
      phase = 'done';
      activeBlockId = null;
      status = { text: event.message, kind: 'success' };
    } else if (event.status === 'error') {
      phase = 'error';
      status = { text: event.message, kind: 'error' };
      if (event.errorReason === 'out_of_bounds') triggerBump();
    } else {
      status = { text: event.message, kind: 'running' };
    }
  }

  function triggerBump() {
    clearBump();
    bumping = true;
    bumpTimer = setTimeout(() => {
      bumping = false;
      bumpTimer = null;
    }, 480);
  }

  function beginRun(): boolean {
    if (blocks.length === 0) {
      status = {
        text: 'Il programma è vuoto: aggiungi qualche blocco dalla tavolozza e riprova.',
        kind: 'error',
      };
      return false;
    }
    clearBump();
    const initial = createInitialState();
    robot = { ...initial.robot };
    rotation = 90;
    memory = { ...initial.memory };
    collectedStars = [];
    starMode = false;
    pulseA = 0;
    pulseB = 0;
    activeBlockId = null;
    activeStatus = 'idle';
    iterator = runProgram(
      cloneBlocks(blocks),
      cloneGrid(grid),
      presetStepLimit === undefined ? {} : { stepLimit: presetStepLimit },
    );
    return true;
  }

  /** Advances the interpreter by one event. Returns true while still running. */
  function advance(): boolean {
    if (!iterator) return false;
    const result = iterator.next();
    if (result.done) {
      iterator = null;
      return false;
    }
    applyEvent(result.value);
    return result.value.status === 'running';
  }

  function scheduleNext() {
    clearTimer();
    if (phase !== 'running') return;
    timer = setTimeout(() => {
      timer = null;
      if (phase !== 'running') return;
      const ongoing = advance();
      if (ongoing) scheduleNext();
    }, stepMs);
  }

  function startAuto() {
    clearTimer();
    if (!beginRun()) return;
    phase = 'running';
    const ongoing = advance();
    if (ongoing) scheduleNext();
  }

  function pause() {
    if (phase !== 'running') return;
    clearTimer();
    phase = 'paused';
    if (status.kind === 'running') status = { text: status.text, kind: 'paused' };
  }

  function resume() {
    if (phase !== 'paused') return;
    phase = 'running';
    if (status.kind === 'paused') status = { text: status.text, kind: 'running' };
    scheduleNext();
  }

  function togglePrimary() {
    if (phase === 'running') pause();
    else if (phase === 'paused') resume();
    else startAuto();
  }

  function stepOnce() {
    if (phase === 'running') return;
    clearTimer();
    if (!iterator || phase === 'idle' || phase === 'done' || phase === 'error') {
      if (!beginRun()) return;
    }
    phase = 'paused';
    advance();
    if (phase === 'paused' && status.kind === 'running') {
      status = { text: status.text, kind: 'paused' };
    }
  }

  function setSpeed(value: number) {
    speed = value;
    if (phase === 'running' && timer !== null) scheduleNext();
  }

  /* ---------------------------------------------------------------- grid */

  /** Grid cells hold small, readable integers; block operands are wider. */
  function clampCellNumber(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(-999, Math.min(999, Math.trunc(value)));
  }

  function markGridEdited(message: string) {
    if (phase !== 'idle') {
      resetToIdle(message);
    } else {
      status = { text: message, kind: 'neutral' };
    }
  }

  function handleCellInput(
    event: Event & { currentTarget: HTMLInputElement },
    row: number,
    col: number,
  ) {
    if (isBusy) return;
    const raw = event.currentTarget.value.trim();
    if (!/^-?\d+$/.test(raw)) return;
    const value = clampCellNumber(Number(raw));
    if (grid.cells[row][col] === value) return;
    grid.cells[row][col] = value;
    markGridEdited('Griglia modificata: il robot è pronto a ripartire.');
  }

  function handleCellBlur(
    event: Event & { currentTarget: HTMLInputElement },
    value: number,
  ) {
    event.currentTarget.value = String(value);
  }

  function handleCellKeydown(
    event: KeyboardEvent & { currentTarget: HTMLInputElement },
    row: number,
    col: number,
  ) {
    if (event.key === 'Enter') {
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      if (isBusy) return;
      const delta = event.key === 'ArrowUp' ? 1 : -1;
      const next = clampCellNumber(grid.cells[row][col] + delta);
      grid.cells[row][col] = next;
      event.currentTarget.value = String(next);
      markGridEdited('Griglia modificata: il robot è pronto a ripartire.');
    }
  }

  function changeCols(delta: number) {
    if (isBusy) return;
    const cols = Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_COLS, grid.cols + delta));
    if (cols === grid.cols) return;
    grid = resizeGrid(grid, cols, grid.rows);
    markGridEdited(`Griglia ridimensionata: ${cols} colonne × ${grid.rows} righe.`);
  }

  function changeRows(delta: number) {
    if (isBusy) return;
    const rows = Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_ROWS, grid.rows + delta));
    if (rows === grid.rows) return;
    grid = resizeGrid(grid, grid.cols, rows);
    markGridEdited(`Griglia ridimensionata: ${grid.cols} colonne × ${rows} righe.`);
  }

  function clearNumbers() {
    if (isBusy) return;
    collectedStars = [];
    grid = {
      cols: grid.cols,
      rows: grid.rows,
      cells: Array.from({ length: grid.rows }, () => Array.from({ length: grid.cols }, () => 0)),
      stars: grid.stars.map((row) => [...row]),
    };
    markGridEdited('Tutte le celle valgono 0: ora puoi scrivere i tuoi numeri.');
  }

  function fillRandom() {
    if (isBusy) return;
    collectedStars = [];
    grid = {
      cols: grid.cols,
      rows: grid.rows,
      cells: Array.from({ length: grid.rows }, () =>
        Array.from({ length: grid.cols }, () => Math.floor(Math.random() * 10)),
      ),
      stars: grid.stars.map((row) => [...row]),
    };
    markGridEdited('Numeri casuali da 0 a 9 generati nella griglia.');
  }

  /* ----------------------------------------------------------------- coins */

  function toggleStarMode() {
    if (isBusy) return;

    starMode = !starMode;
    const message = starMode
      ? 'Modalità monete: clicca una cella per posizionare o togliere una moneta.'
      : 'Modalità monete chiusa: puoi di nuovo scrivere i numeri.';

    if (phase !== 'idle') resetToIdle();
    collectedStars = [];
    status = { text: message, kind: 'neutral' };
  }

  function toggleStar(row: number, col: number) {
    if (isBusy) return;

    const next = !grid.stars[row][col];
    grid.stars[row][col] = next;
    collectedStars = [];
    markGridEdited(
      next
        ? `Moneta posizionata in riga ${row + 1}, colonna ${col + 1}.`
        : `Moneta tolta da riga ${row + 1}, colonna ${col + 1}.`,
    );
  }

  /* -------------------------------------------------------------- program */

  function handleProgramUpdate(next: Block[]) {
    if (isBusy) return;
    blocks = next;
    if (phase !== 'idle') {
      resetToIdle('Programma modificato: il robot è tornato alla posizione iniziale.');
    } else {
      status = { text: 'Programma aggiornato: premi Esegui per vedere il risultato.', kind: 'neutral' };
    }
  }

  function loadPreset(id: string) {
    const preset = getPreset(id);
    const data = preset.build();
    presetId = preset.id;
    presetStepLimit = preset.stepLimit;
    starMode = false;
    grid = data.grid;
    blocks = data.program;
    workspaceRevision += 1;
    resetToIdle(presetStatusText(preset));
  }

  /* ---------------------------------------------------------------- guide */

  function openGuide() {
    if (guideDialog && !guideDialog.open) guideDialog.showModal();
  }

  function closeGuide() {
    guideDialog?.close();
  }

  function handleDialogClick(event: MouseEvent) {
    if (event.target === guideDialog) guideDialog?.close();
  }
</script>

<div class="game-wrap">
  <header class="intro">
    <div class="intro-copy">
      <p class="eyebrow"><span class="eyebrow-dot" aria-hidden="true"></span> Programmazione a blocchi</p>
      <h1><span>Robot Lab</span><span class="title-cursor" aria-hidden="true"></span></h1>
      <p class="lead">
        Disegna una griglia di numeri, programma il robot con i blocchi e guarda la sua memoria nella
        nuvoletta sopra la testa.
      </p>
    </div>

    <div class="intro-tools">
      <div class="presets" role="group" aria-label="Carica un esempio">
        <span class="presets-label"><Sparkles size={14} aria-hidden="true" /> Esempi</span>
        <div class="preset-pills">
          {#each PRESETS as preset (preset.id)}
            <button
              type="button"
              class="preset-pill"
              class:is-active={presetId === preset.id}
              title={preset.description}
              aria-pressed={presetId === preset.id}
              onclick={() => loadPreset(preset.id)}
            >
              {preset.label}
            </button>
          {/each}
        </div>
      </div>
      <button type="button" class="intro-guide" data-open-guide>
        <CircleHelp size={15} strokeWidth={2.2} aria-hidden="true" />
        <span class="intro-guide-label">Come si gioca</span>
      </button>
    </div>
  </header>

  <div class="panel-switch" role="group" aria-label="Sezione di lavoro">
    <button
      type="button"
      class="panel-tab"
      class:is-active={activePanel === 'grid'}
      aria-pressed={activePanel === 'grid'}
      onclick={() => (activePanel = 'grid')}
    >
      <span class="panel-tab-index" aria-hidden="true">01</span>
      Griglia
    </button>
    <button
      type="button"
      class="panel-tab"
      class:is-active={activePanel === 'program'}
      aria-pressed={activePanel === 'program'}
      onclick={() => (activePanel = 'program')}
    >
      <span class="panel-tab-index" aria-hidden="true">02</span>
      Programma
    </button>
  </div>

  <div class="game-layout" class:show-grid={activePanel === 'grid'} class:show-program={activePanel === 'program'}>
    <!-- ------------------------------------------------------- stage card -->
    <section class="stage-card card" style={`--step-ms:${stepMs}ms`} aria-label="Griglia e robot">
      <header class="stage-header">
        <div class="stage-title-group">
          <span class="stage-title-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="3"></rect>
              <path d="M3 9h18M3 15h18M9 3v18M15 3v18"></path>
            </svg>
          </span>
          <h2 class="stage-title">Griglia</h2>
          {#if totalStars > 0}
            <span
              class="star-counter"
              class:is-complete={collectedStarCount === totalStars}
              title={`Monete raccolte: ${collectedStarCount} di ${totalStars}`}
              aria-label={`Monete raccolte: ${collectedStarCount} di ${totalStars}`}
            >
              <Star size={12} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
              {collectedStarCount}/{totalStars}
            </span>
          {/if}
        </div>

        <div class="grid-tools">
          <div class="dim-control" role="group" aria-label="Numero di colonne">
            <span class="dim-label">
              <span class="dim-long">Colonne</span>
              <span class="dim-short" aria-hidden="true">Col.</span>
            </span>
            <button
              type="button"
              class="dim-btn"
              aria-label="Diminuisci colonne"
              disabled={isBusy || grid.cols <= MIN_GRID_COLS}
              onclick={() => changeCols(-1)}
            >
              <Minus size={13} strokeWidth={2.8} />
            </button>
            <span class="dim-value" data-testid="cols-value">{grid.cols}</span>
            <button
              type="button"
              class="dim-btn"
              aria-label="Aumenta colonne"
              disabled={isBusy || grid.cols >= MAX_GRID_SIZE}
              onclick={() => changeCols(1)}
            >
              <Plus size={13} strokeWidth={2.8} />
            </button>
          </div>

          <div class="dim-control" role="group" aria-label="Numero di righe">
            <span class="dim-label">Righe</span>
            <button
              type="button"
              class="dim-btn"
              aria-label="Diminuisci righe"
              disabled={isBusy || grid.rows <= MIN_GRID_ROWS}
              onclick={() => changeRows(-1)}
            >
              <Minus size={13} strokeWidth={2.8} />
            </button>
            <span class="dim-value" data-testid="rows-value">{grid.rows}</span>
            <button
              type="button"
              class="dim-btn"
              aria-label="Aumenta righe"
              disabled={isBusy || grid.rows >= MAX_GRID_SIZE}
              onclick={() => changeRows(1)}
            >
              <Plus size={13} strokeWidth={2.8} />
            </button>
          </div>

          <div class="grid-icon-tools">
            <button
              type="button"
              class="tool-icon-btn star-tool"
              class:is-active={starMode}
              title={starMode ? 'Chiudi la modalità monete' : 'Posiziona o togli monete'}
              aria-label={starMode ? 'Chiudi la modalità monete' : 'Posiziona o togli monete'}
              aria-pressed={starMode}
              disabled={isBusy}
              onclick={toggleStarMode}
            >
              <Star size={16} strokeWidth={2.2} fill={starMode ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              class="tool-icon-btn"
              title="Riempimento casuale con numeri da 0 a 9"
              aria-label="Riempimento casuale con numeri da 0 a 9"
              disabled={isBusy}
              onclick={fillRandom}
            >
              <Dices size={16} strokeWidth={2.3} />
            </button>
            <button
              type="button"
              class="tool-icon-btn"
              title="Azzera tutti i numeri della griglia"
              aria-label="Azzera tutti i numeri della griglia"
              disabled={isBusy}
              onclick={clearNumbers}
            >
              <Eraser size={16} strokeWidth={2.3} />
            </button>
          </div>
        </div>
      </header>

      <div class="stage-canvas" data-testid="robot-stage">
        <div
          class="grid-area"
          style={`--cols:${boardCols}; --rows:${boardRows}; --cell-w:${cellWidth}px; --bubble-gap:${bubbleGap}px;`}
        >
          <div
            class="grid"
            class:is-star-mode={starMode}
            bind:this={gridEl}
            role="group"
            aria-label={`Griglia di ${grid.cols} colonne e ${grid.rows} righe, circondata dal bordo ${formatNumber(BORDER_VALUE)}`}
            style={`--cols:${boardCols}; --rows:${boardRows};`}
          >
            {#each boardRowList as boardRow (boardRow)}
              {#each boardColList as boardCol (boardCol)}
                {@const isBorder =
                  boardRow === 0 ||
                  boardCol === 0 ||
                  boardRow === boardRows - 1 ||
                  boardCol === boardCols - 1}
                {@const r = boardRow - 1}
                {@const c = boardCol - 1}
                {#if isBorder}
                  <div
                    class="grid-cell"
                    class:is-robot-cell={robotBoardRow === boardRow && robotBoardCol === boardCol}
                  >
                    <div
                      class="tile tile-border"
                      class:has-robot={robotBoardRow === boardRow && robotBoardCol === boardCol}
                      aria-hidden="true"
                    >
                      <span class="border-value">{formatNumber(BORDER_VALUE)}</span>
                    </div>
                  </div>
                {:else}
                  {@const hasStar = grid.stars[r][c] === true}
                  {@const starCollected = collectedStars.includes(starKey(r, c))}
                  <div
                    class="grid-cell"
                    class:is-robot-cell={robotBoardRow === boardRow && robotBoardCol === boardCol}
                  >
                    <label
                      class="tile"
                      class:has-robot={robotBoardRow === boardRow && robotBoardCol === boardCol}
                      class:has-star={hasStar && !starCollected}
                      class:number-wide={String(grid.cells[r][c]).length >= 4}
                    >
                      <input
                        class="cell-input"
                        type="text"
                        inputmode="numeric"
                        autocomplete="off"
                        spellcheck="false"
                        name={`cell-${r + 1}-${c + 1}`}
                        value={grid.cells[r][c]}
                        disabled={isBusy || starMode}
                        aria-label={`Cella riga ${r + 1}, colonna ${c + 1}`}
                        onfocus={(event) => event.currentTarget.select()}
                        oninput={(event) => handleCellInput(event, r, c)}
                        onblur={(event) => handleCellBlur(event, grid.cells[r][c])}
                        onkeydown={(event) => handleCellKeydown(event, r, c)}
                      />
                      {#if hasStar && !starCollected}
                        <span class="star-badge" aria-hidden="true">
                          <Star size={13} strokeWidth={2.1} fill="currentColor" />
                        </span>
                      {/if}
                    </label>
                    {#if starMode}
                      <button
                        type="button"
                        class="star-toggle"
                        class:is-on={hasStar}
                        aria-pressed={hasStar}
                        aria-label={hasStar
                          ? `Togli la moneta dalla cella riga ${r + 1}, colonna ${c + 1}`
                          : `Metti una moneta nella cella riga ${r + 1}, colonna ${c + 1}`}
                        title={hasStar ? 'Togli la moneta' : 'Metti una moneta'}
                        onclick={() => toggleStar(r, c)}
                      >
                        <Star size={20} strokeWidth={2.2} fill={hasStar ? 'currentColor' : 'none'} aria-hidden="true" />
                      </button>
                    {/if}
                  </div>
                {/if}
              {/each}
            {/each}
          </div>

          <div
            class="robot-anchor"
            class:is-bumping={bumping}
            data-testid="robot-anchor"
            style={`left:${robotLeft}%; top:${robotTop}%; width:${100 / boardCols}%; height:${100 / boardRows}%;`}
            aria-hidden="true"
          >
            <MemoryBubble
              A={memory.A}
              B={memory.B}
              {pulseA}
              {pulseB}
              align={bubbleAlign}
              tailOffset={cellWidth / 2}
            />
            <div class="robot-rotor" style={`transform: rotate(${rotation}deg)`}>
              <div class="robot-bounce">
                <RobotSprite />
              </div>
            </div>
          </div>
        </div>
      </div>

      <footer class="stage-footer">
        <div
          class="status-bar kind-{status.kind}"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="status-bar"
        >
          <span class="status-dot" aria-hidden="true"></span>
          <p class="status-text">{status.text}</p>
        </div>

        <div class="transport">
          <div class="transport-buttons">
            <button
              type="button"
              class="btn btn-primary"
              onclick={togglePrimary}
              data-testid="run-button"
            >
              {#if phase === 'running'}
                <Pause size={16} fill="currentColor" strokeWidth={2.2} />
              {:else}
                <Play size={16} fill="currentColor" strokeWidth={2.2} />
              {/if}
              {primaryLabel}
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              onclick={stepOnce}
              disabled={phase === 'running'}
              title="Esegui un solo passo"
              data-testid="step-button"
            >
              <StepForward size={16} strokeWidth={2.3} />
              Passo
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              onclick={() => resetToIdle()}
              disabled={phase === 'idle'}
              title="Riporta il robot alla posizione iniziale"
              data-testid="reset-button"
            >
              <RotateCcw size={15} strokeWidth={2.3} />
              Azzera
            </button>
          </div>

          <div class="speed-control" role="group" aria-label="Velocità di esecuzione">
            <span class="speed-label" aria-hidden="true">Velocità</span>
            <div class="speed-pills">
              {#each SPEED_OPTIONS as option (option.value)}
                <button
                  type="button"
                  class="speed-btn"
                  class:is-active={speed === option.value}
                  aria-pressed={speed === option.value}
                  aria-label={`Velocità ${option.label}`}
                  onclick={() => setSpeed(option.value)}
                >
                  {option.label}
                </button>
              {/each}
            </div>
          </div>
        </div>
      </footer>
    </section>

    <!-- ----------------------------------------------------- program card -->
    <BlockWorkspace
      {blocks}
      disabled={isBusy}
      {activeBlockId}
      {activeStatus}
      revision={workspaceRevision}
      onupdate={handleProgramUpdate}
    />
  </div>

  <!-- -------------------------------------------------------------- guide -->
  <dialog
    bind:this={guideDialog}
    class="guide-dialog"
    aria-labelledby="guide-title"
    onclick={handleDialogClick}
  >
    <div class="guide-inner">
      <header class="guide-head">
        <div class="guide-heading">
          <span class="guide-icon" aria-hidden="true"><CircleHelp size={20} /></span>
          <div>
            <h2 id="guide-title">Come si gioca</h2>
            <p>Il robot esegue esattamente i blocchi che componi.</p>
          </div>
        </div>
        <button type="button" class="guide-close" aria-label="Chiudi la guida" onclick={closeGuide}>
          <X size={18} />
        </button>
      </header>

      <div class="guide-scroll">
        <section class="guide-section" aria-labelledby="guide-steps-title">
          <h3 id="guide-steps-title">In tre passi</h3>
          <ol class="guide-steps">
            <li>
              <span class="step-num">1</span>
              <div>
                <strong>Disegna la griglia.</strong> Scegli da 2 a 8 colonne e da 1 a 8 righe e scrivi
                un numero in ogni cella. Il robot parte dalla cella in alto a sinistra e guarda verso
                destra. Intorno al bordo c’è sempre una cornice di celle <code>−1</code>. Con il
                pulsante stella puoi posizionare o togliere <strong>monete</strong>: quando il robot
                passa su una cella con una moneta, la raccoglie (compresa quella di partenza).
              </div>
            </li>
            <li>
              <span class="step-num">2</span>
              <div>
                <strong>Componi il programma.</strong> Clicca o trascina i blocchi dalla tavolozza
                nell’area del programma. Puoi trascinare i blocchi per riordinarli, spostarli dentro
                un ciclo o eliminarli con il cestino.
              </div>
            </li>
            <li>
              <span class="step-num">3</span>
              <div>
                <strong>Esegui e osserva.</strong> <em>Esegui</em> fa partire il robot, <em>Pausa</em>
                lo ferma, <em>Passo</em> esegue un blocco alla volta e <em>Azzera</em> lo riporta alla
                posizione iniziale. La nuvoletta sopra la testa mostra sempre i valori di A e B.
              </div>
            </li>
          </ol>
        </section>

        <section class="guide-section" aria-labelledby="guide-blocks-title">
          <h3 id="guide-blocks-title">I blocchi</h3>
          <ul class="guide-blocks">
            <li>
              <span class="guide-chip tone-move">Avanti</span>
              <span>Avanza di una cella nella direzione in cui guarda; se entra in una cella con una moneta, la raccoglie. Sul bordo della griglia trova <code>−1</code>; se prova a uscire anche dal bordo, il programma si ferma e te lo segnala.</span>
            </li>
            <li>
              <span class="guide-chip tone-move">Sinistra · Destra</span>
              <span>Ruota di 90° sul posto, senza spostarsi dalla cella.</span>
            </li>
            <li>
              <span class="guide-chip tone-read">Leggi in A · B</span>
              <span>Copia il numero scritto nella cella sotto il robot nello slot A oppure B. Sul bordo legge <code>−1</code>.</span>
            </li>
            <li>
              <span class="guide-chip tone-compute">Calcola</span>
              <span>Modifica uno slot con un’operazione: per esempio <code>A = A + 1</code>, <code>B = B − 1</code>, <code>A = A × 2</code> oppure <code>A = 0</code>. Puoi usare un numero o l’altro slot.</span>
            </li>
            <li>
              <span class="guide-chip tone-loop">Ripeti mentre</span>
              <span>Controlla la condizione: se è <strong>vera</strong> esegue i blocchi interni e ricontrolla; se è <strong>falsa</strong> esce dal ciclo e prosegue. La condizione può usare solo A, B e numeri, per esempio <code>A ≠ 0</code>, <code>A &lt; B</code>, <code>B ≥ 5</code>.</span>
            </li>
          </ul>
        </section>

        <section class="guide-callout" aria-label="Da ricordare">
          <strong>Da ricordare</strong>
          <p>
            All’inizio la memoria vale <code>A = 0</code> e <code>B = 0</code>. Il ciclo
            <em>Ripeti mentre</em> controlla la condizione <strong>prima</strong> del corpo: se è
            falsa lo salta, se è vera esegue i blocchi e ricontrolla. Per camminare fino al bordo
            scrivi <code>Leggi in A</code>, poi <em>Ripeti mentre A ≠ −1</em> con dentro
            <code>Avanti</code> e <code>Leggi in A</code>. Le monete si raccolgono passando sulle
            celle (compresa quella di partenza). Di solito un programma che supera 600 passi viene
            interrotto per evitare cicli infiniti; l’esempio <em>Fai ballare il robot</em> è
            l’eccezione e continua finché non premi <em>Pausa</em> o <em>Azzera</em>.
          </p>
        </section>
      </div>

      <footer class="guide-foot">
        <button type="button" class="btn btn-primary" onclick={closeGuide}>
          <Play size={15} fill="currentColor" />
          Ho capito, si gioca!
        </button>
      </footer>
    </div>
  </dialog>
</div>

<style>
  .game-wrap {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 90rem;
    height: 100%;
    min-height: 0;
    margin: 0 auto;
    padding: clamp(0.7rem, 1.6vh, 1.05rem) 1rem clamp(0.6rem, 1.3vh, 0.85rem);
  }

  /* ---------------------------------------------------------------- intro */

  .intro {
    display: flex;
    flex: none;
    flex-wrap: nowrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.65rem 1.1rem;
    margin-bottom: clamp(0.5rem, 1.1vh, 0.85rem);
  }

  .intro-copy {
    flex: 1 1 16rem;
    min-width: min(100%, 15rem);
    max-width: 46rem;
  }

  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--color-accent);
    font-family: var(--font-code);
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  .eyebrow-dot {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 50%;
    background: var(--color-success);
    box-shadow: 0 0 10px color-mix(in oklch, var(--color-success) 75%, transparent);
    animation: led-pulse 2.6s ease-in-out infinite;
  }

  @keyframes led-pulse {
    0%,
    100% {
      opacity: 1;
      box-shadow: 0 0 10px color-mix(in oklch, var(--color-success) 75%, transparent);
    }
    50% {
      opacity: 0.5;
      box-shadow: 0 0 4px color-mix(in oklch, var(--color-success) 45%, transparent);
    }
  }

  .intro h1 {
    display: flex;
    align-items: baseline;
    gap: 0.1em;
    margin-top: 0.28rem;
    color: #edfffa;
    font-family: var(--font-code);
    font-size: clamp(1.95rem, 3.3vw, 2.55rem);
    font-weight: 700;
    line-height: 1.05;
    letter-spacing: -0.025em;
    text-shadow:
      0 0 24px rgb(104 245 214 / 0.28),
      0 0 64px rgb(64 214 186 / 0.16);
  }

  .title-cursor {
    display: inline-block;
    width: 0.1em;
    height: 0.76em;
    background: var(--color-warning);
    box-shadow: 0 0 16px rgb(255 205 113 / 0.55);
    animation: title-blink 1.1s steps(1, end) infinite;
  }

  @keyframes title-blink {
    0%,
    54% {
      opacity: 1;
    }
    55%,
    100% {
      opacity: 0;
    }
  }

  .lead {
    margin-top: 0.45rem;
    max-width: 62ch;
    color: var(--color-text-secondary);
    font-size: 0.94rem;
    line-height: 1.6;
  }

  .intro-tools {
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: nowrap;
    gap: 0.55rem 0.75rem;
    min-width: 0;
    max-width: 100%;
  }

  .presets {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 0.4rem;
    min-width: 0;
    max-width: 100%;
  }

  .presets-label {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--color-warning);
    font-family: var(--font-code);
    font-size: 0.66rem;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .preset-pills {
    display: flex;
    flex-wrap: nowrap;
    gap: 0.3rem;
    min-width: 0;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: none;
  }

  .preset-pills::-webkit-scrollbar {
    display: none;
  }

  .preset-pill,
  .intro-guide {
    flex: none;
    padding: 0.37rem 0.54rem;
    border: 1px solid var(--color-border);
    border-radius: 0.5rem;
    background: color-mix(in oklch, var(--color-surface-solid) 82%, transparent);
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.035);
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast),
      box-shadow var(--transition-fast),
      transform var(--transition-fast);
  }

  .preset-pill:hover,
  .intro-guide:hover {
    border-color: color-mix(in oklch, var(--color-accent) 46%, var(--color-border));
    background: color-mix(in oklch, var(--color-accent-soft) 45%, transparent);
    color: var(--color-text);
    transform: translateY(-1px);
  }

  .preset-pill.is-active {
    border-color: color-mix(in oklch, var(--color-accent) 70%, transparent);
    background: color-mix(in oklch, var(--color-accent-soft) 88%, transparent);
    color: var(--color-accent);
    box-shadow:
      0 0 0 1px color-mix(in oklch, var(--color-accent) 16%, transparent),
      0 0 22px -8px color-mix(in oklch, var(--color-accent) 65%, transparent);
  }

  .intro-guide {
    display: none;
    align-items: center;
    gap: 0.38rem;
  }

  /* ------------------------------------------------------------ panel switch */

  .panel-switch {
    display: none;
    flex: none;
    gap: 0.25rem;
    padding: 0.2rem;
    border: 1px solid var(--color-border);
    border-radius: 0.56rem;
    background: color-mix(in oklch, var(--color-bg-secondary) 72%, transparent);
  }

  .panel-tab {
    display: inline-flex;
    flex: 1 1 0;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    min-height: 2.15rem;
    padding: 0.4rem 0.6rem;
    border: 1px solid transparent;
    border-radius: 0.4rem;
    background: transparent;
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast),
      box-shadow var(--transition-fast);
  }

  .panel-tab:hover {
    color: var(--color-text);
  }

  .panel-tab.is-active {
    border-color: color-mix(in oklch, var(--color-accent) 36%, transparent);
    background: var(--color-accent-soft);
    color: var(--color-accent);
    box-shadow: inset 0 0 18px rgb(104 245 214 / 0.08);
  }

  .panel-tab-index {
    color: color-mix(in oklch, var(--color-text-secondary) 62%, transparent);
    font-size: 0.62rem;
    font-weight: 500;
  }

  .panel-tab.is-active .panel-tab-index {
    color: color-mix(in oklch, var(--color-accent) 72%, transparent);
  }

  /* ------------------------------------------------------------ game layout */

  .game-layout {
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: minmax(0, 0.96fr) minmax(0, 1.16fr);
    grid-template-rows: minmax(0, 1fr);
    align-items: stretch;
    gap: 1.15rem;
    min-height: 0;
  }

  .card {
    position: relative;
    border: 1px solid var(--color-border);
    border-radius: var(--card-radius);
    background: linear-gradient(
      180deg,
      color-mix(in oklch, var(--color-surface-solid) 92%, #0b302a) 0%,
      var(--color-surface-solid) 100%
    );
    box-shadow:
      var(--shadow-lg),
      inset 0 1px 0 rgb(255 255 255 / 0.04);
  }

  /* ------------------------------------------------------------ stage card */

  .stage-card {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .stage-header {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    min-height: 3.75rem;
    padding: 0.6rem 0.85rem 0.6rem 1rem;
    border-bottom: 1px solid var(--color-border);
    background: color-mix(in oklch, var(--color-bg-secondary) 26%, transparent);
  }

  .stage-title-group {
    display: flex;
    align-items: center;
    gap: 0.55rem;
  }

  .stage-title-icon {
    display: inline-grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid color-mix(in oklch, var(--color-accent) 28%, transparent);
    border-radius: 0.52rem;
    background: var(--color-accent-soft);
    color: var(--color-accent);
    box-shadow: inset 0 0 14px rgb(104 245 214 / 0.1);
  }

  .stage-title-icon svg {
    width: 1.1rem;
    height: 1.1rem;
  }

  .stage-title {
    color: var(--color-text);
    font-family: var(--font-code);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .star-counter {
    display: inline-flex;
    align-items: center;
    gap: 0.26rem;
    padding: 0.18rem 0.42rem;
    border: 1px solid color-mix(in oklch, var(--color-warning) 36%, transparent);
    border-radius: 0.4rem;
    background: var(--color-warning-soft);
    color: var(--color-warning);
    font-family: var(--font-code);
    font-size: 0.64rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    white-space: nowrap;
  }

  .star-counter.is-complete {
    border-color: color-mix(in oklch, var(--color-success) 40%, transparent);
    background: var(--color-success-soft);
    color: var(--color-success);
  }

  .grid-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.4rem 0.55rem;
    margin-left: auto;
  }

  .dim-control {
    display: inline-flex;
    align-items: center;
    gap: 0.22rem;
    padding: 0.16rem 0.2rem 0.16rem 0.5rem;
    border: 1px solid var(--color-border);
    border-radius: 0.5rem;
    background: color-mix(in oklch, var(--color-bg-secondary) 78%, transparent);
  }

  .dim-label {
    margin-right: 0.14rem;
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.62rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .dim-short {
    display: none;
  }

  .dim-btn {
    display: inline-grid;
    place-items: center;
    width: 1.45rem;
    height: 1.45rem;
    padding: 0;
    border: 1px solid color-mix(in oklch, var(--color-border) 100%, transparent);
    border-radius: 0.36rem;
    background: var(--color-surface-muted);
    color: var(--color-text);
    box-shadow: none;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast),
      opacity var(--transition-fast);
  }

  .dim-btn:hover:not(:disabled) {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }

  .dim-btn:disabled {
    opacity: 0.32;
  }

  .dim-value {
    min-width: 1.15rem;
    color: var(--color-accent);
    font-family: var(--font-code);
    font-size: 0.76rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .grid-icon-tools {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .tool-icon-btn {
    display: inline-grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: 0.42rem;
    background: color-mix(in oklch, var(--color-surface-muted) 62%, transparent);
    color: var(--color-text-secondary);
    transition:
      background-color var(--transition-fast),
      color var(--transition-fast),
      border-color var(--transition-fast),
      box-shadow var(--transition-fast);
  }

  .tool-icon-btn:hover:not(:disabled) {
    border-color: color-mix(in oklch, var(--color-accent) 50%, transparent);
    background: var(--color-accent-soft);
    color: var(--color-accent);
    box-shadow: 0 0 18px -8px rgb(104 245 214 / 0.55);
  }

  .tool-icon-btn:disabled {
    opacity: 0.4;
  }

  .tool-icon-btn.star-tool.is-active {
    border-color: color-mix(in oklch, var(--color-warning) 62%, transparent);
    background: var(--color-warning-soft);
    color: var(--color-warning);
    box-shadow:
      0 0 20px -8px color-mix(in oklch, var(--color-warning) 65%, transparent),
      inset 0 0 12px color-mix(in oklch, var(--color-warning) 12%, transparent);
  }

  .stage-canvas {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1 1 auto;
    min-height: 0;
    container-type: size;
    padding: clamp(4.6rem, 9vh, 4.9rem) 1rem 0.85rem;
    background:
      repeating-linear-gradient(180deg, rgb(0 0 0 / 0.13) 0 1px, transparent 1px 4px),
      radial-gradient(ellipse 84% 68% at 50% 44%, var(--stage-glow), transparent 72%),
      radial-gradient(circle at 1px 1px, var(--stage-dot) 1.1px, transparent 0) 0 0 / 22px 22px,
      linear-gradient(180deg, #031615 0%, var(--stage-bg) 58%, #041a18 100%);
    border-bottom: 1px solid var(--color-border);
  }

  .grid-area {
    position: relative;
    width: min(100%, calc(var(--cols) * 84px));
    width: min(100%, calc(var(--cols) * 84px), calc(100cqh * var(--cols) / var(--rows)));
    margin: 0 auto;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
    grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
    width: 100%;
    aspect-ratio: var(--cols) / var(--rows);
    user-select: none;
  }

  .grid-cell {
    position: relative;
    min-width: 0;
    min-height: 0;
    padding: 3px;
  }

  .tile {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    border: 1.5px solid var(--tile-border);
    border-radius: clamp(0.45rem, calc(var(--cell-w) * 0.14), 0.78rem);
    background: var(--tile-bg);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.035),
      0 3px 0 #020d0c;
    cursor: text;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      box-shadow var(--transition-fast),
      transform var(--transition-fast);
  }

  .tile:hover {
    border-color: color-mix(in oklch, var(--color-accent) 55%, var(--tile-border));
    background: color-mix(in oklch, var(--tile-bg) 90%, var(--color-accent));
  }

  .tile:focus-within {
    border-color: var(--color-accent);
    background: color-mix(in oklch, var(--tile-bg) 90%, var(--color-accent));
    box-shadow:
      0 0 0 3px color-mix(in oklch, var(--color-accent) 20%, transparent),
      0 0 22px -6px color-mix(in oklch, var(--color-accent) 55%, transparent),
      0 3px 0 #020d0c;
  }

  .tile.has-robot {
    border-color: var(--tile-robot-border);
    background: var(--tile-robot-bg);
    box-shadow:
      0 0 0 2px color-mix(in oklch, var(--tile-robot-border) 24%, transparent),
      0 0 26px -6px color-mix(in oklch, var(--tile-robot-border) 55%, transparent),
      0 3px 0 #020d0c;
  }

  .tile.has-star {
    border-color: color-mix(in oklch, var(--color-warning) 42%, var(--tile-border));
  }

  .star-badge {
    position: absolute;
    top: 0.24rem;
    right: 0.26rem;
    z-index: 1;
    display: inline-flex;
    color: var(--color-warning);
    filter: drop-shadow(0 0 6px color-mix(in oklch, var(--color-warning) 62%, transparent));
    pointer-events: none;
  }

  .star-badge svg {
    width: clamp(0.72rem, calc(var(--cell-w) * 0.25), 1.02rem);
    height: auto;
  }

  .grid.is-star-mode .cell-input {
    opacity: 0.22;
  }

  .grid.is-star-mode .star-badge {
    display: none;
  }

  .star-toggle {
    position: absolute;
    inset: 3px;
    z-index: 4;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: clamp(0.45rem, calc(var(--cell-w) * 0.14), 0.78rem);
    background: color-mix(in oklch, #020908 24%, transparent);
    color: color-mix(in oklch, var(--color-warning) 52%, transparent);
    cursor: pointer;
    transition:
      background-color var(--transition-fast),
      color var(--transition-fast),
      box-shadow var(--transition-fast),
      transform var(--transition-fast);
  }

  .star-toggle svg {
    width: clamp(0.95rem, calc(var(--cell-w) * 0.4), 1.5rem);
    height: auto;
    opacity: 0.58;
    transition:
      opacity var(--transition-fast),
      transform var(--transition-fast);
  }

  .star-toggle:hover,
  .star-toggle:focus-visible {
    background: color-mix(in oklch, var(--color-warning) 12%, transparent);
    color: var(--color-warning);
    box-shadow: inset 0 0 0 1.5px color-mix(in oklch, var(--color-warning) 62%, transparent);
    outline: none;
  }

  .star-toggle:hover svg,
  .star-toggle:focus-visible svg,
  .star-toggle.is-on svg {
    opacity: 1;
  }

  .star-toggle:hover svg {
    transform: scale(1.08);
  }

  .star-toggle.is-on {
    background: color-mix(in oklch, var(--color-warning) 10%, transparent);
    color: var(--color-warning);
    box-shadow: inset 0 1.5px 0 rgb(255 255 255 / 0.06);
  }

  .star-toggle.is-on svg {
    filter: drop-shadow(0 0 7px color-mix(in oklch, var(--color-warning) 68%, transparent));
  }

  .tile-border {
    border-style: dashed;
    border-color: color-mix(in oklch, var(--color-warning) 26%, var(--tile-border));
    background: color-mix(in oklch, var(--tile-bg) 72%, #010908);
    box-shadow: none;
    cursor: default;
  }

  .tile-border:hover {
    border-color: color-mix(in oklch, var(--color-warning) 34%, var(--tile-border));
    background: color-mix(in oklch, var(--tile-bg) 72%, #010908);
  }

  .tile-border.has-robot {
    border-style: solid;
    border-color: var(--color-warning);
    background: color-mix(in oklch, var(--tile-bg) 74%, var(--color-warning));
    box-shadow:
      0 0 0 2px color-mix(in oklch, var(--color-warning) 20%, transparent),
      0 0 24px -6px color-mix(in oklch, var(--color-warning) 62%, transparent),
      0 3px 0 #020d0c;
  }

  .border-value {
    color: color-mix(in oklch, var(--color-warning) 58%, #48736b);
    font-family: var(--font-code);
    font-size: clamp(0.68rem, calc(var(--cell-w) * 0.27), 1.1rem);
    font-weight: 500;
    line-height: 1;
    opacity: 0.8;
    user-select: none;
  }

  .tile-border.has-robot .border-value {
    color: var(--color-warning);
    opacity: 1;
  }

  .cell-input {
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: inherit;
    outline: none;
    background: transparent;
    color: #e8fff9;
    font-family: var(--font-code);
    font-size: clamp(0.9rem, calc(var(--cell-w) * 0.36), 1.52rem);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.03em;
    line-height: 1;
    text-align: center;
  }

  .cell-input:focus-visible {
    outline: none;
  }

  .cell-input:disabled {
    color: var(--color-text);
    -webkit-text-fill-color: var(--color-text);
    opacity: 1;
    cursor: default;
  }

  .tile.number-wide .cell-input {
    font-size: clamp(0.62rem, calc(var(--cell-w) * 0.27), 1.18rem);
    letter-spacing: -0.04em;
  }

  .tile.has-robot .cell-input {
    position: absolute;
    top: 0.2rem;
    left: 0.32rem;
    width: 44%;
    height: 1.12rem;
    padding: 0 0.16rem;
    border-radius: 0.3rem;
    background: color-mix(in oklch, #020d0c 74%, transparent);
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: clamp(0.52rem, calc(var(--cell-w) * 0.15), 0.7rem);
    font-weight: 600;
    line-height: 1.12rem;
    text-align: left;
  }

  .robot-anchor {
    position: absolute;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    transform: translate(-50%, -50%);
    pointer-events: none;
    transition:
      left var(--step-ms) cubic-bezier(0.3, 0.8, 0.35, 1),
      top var(--step-ms) cubic-bezier(0.3, 0.8, 0.35, 1);
    will-change: left, top;
  }

  .robot-rotor {
    display: grid;
    place-items: center;
    width: 84%;
    height: 84%;
    transition: transform var(--step-ms) cubic-bezier(0.34, 1.4, 0.64, 1);
    filter:
      drop-shadow(0 0 9px rgb(104 245 214 / 0.32))
      drop-shadow(0 5px 5px rgb(0 0 0 / 0.5));
  }

  .robot-bounce {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
  }

  .robot-anchor.is-bumping .robot-bounce {
    animation: bump-shake 0.46s ease-in-out;
  }

  @keyframes bump-shake {
    0%,
    100% {
      transform: translateX(0);
    }
    20% {
      transform: translateX(-13%) rotate(-4deg);
    }
    45% {
      transform: translateX(11%) rotate(3deg);
    }
    70% {
      transform: translateX(-6%) rotate(-2deg);
    }
    85% {
      transform: translateX(4%) rotate(1deg);
    }
  }

  /* ---------------------------------------------------------- stage footer */

  .stage-footer {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 0.55rem;
    padding: 0.65rem 0.85rem 0.75rem;
    background: color-mix(in oklch, var(--color-bg-secondary) 40%, var(--color-surface-solid));
  }

  .status-bar {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    min-height: 2.9rem;
    padding: 0.55rem 0.72rem;
    border: 1px solid var(--color-border);
    border-radius: 0.62rem;
    background: color-mix(in oklch, #031210 82%, var(--color-surface-solid));
    color: var(--color-text);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.025);
    font-family: var(--font-code);
    transition:
      background-color var(--transition-base),
      border-color var(--transition-base),
      color var(--transition-base);
  }

  .status-dot {
    width: 0.48rem;
    height: 0.48rem;
    margin-top: 0.34rem;
    flex: none;
    border-radius: 50%;
    background: var(--color-text-secondary);
    box-shadow: 0 0 8px color-mix(in oklch, var(--color-text-secondary) 45%, transparent);
  }

  .status-text {
    font-size: 0.73rem;
    font-weight: 500;
    line-height: 1.55;
    letter-spacing: 0.005em;
  }

  .status-bar.kind-running {
    border-color: color-mix(in oklch, var(--color-accent) 34%, transparent);
    background: color-mix(in oklch, var(--color-accent-soft) 74%, #031210);
  }

  .status-bar.kind-running .status-dot {
    background: var(--color-accent);
    box-shadow: 0 0 10px color-mix(in oklch, var(--color-accent) 70%, transparent);
    animation: status-ping 1s ease-in-out infinite;
  }

  .status-bar.kind-paused {
    border-color: color-mix(in oklch, var(--color-warning) 38%, transparent);
    background: var(--color-warning-soft);
  }

  .status-bar.kind-paused .status-dot {
    background: var(--color-warning);
    box-shadow: 0 0 10px color-mix(in oklch, var(--color-warning) 65%, transparent);
  }

  .status-bar.kind-success {
    border-color: color-mix(in oklch, var(--color-success) 36%, transparent);
    background: var(--color-success-soft);
  }

  .status-bar.kind-success .status-dot {
    background: var(--color-success);
    box-shadow: 0 0 10px color-mix(in oklch, var(--color-success) 65%, transparent);
  }

  .status-bar.kind-error {
    border-color: color-mix(in oklch, var(--color-error) 40%, transparent);
    background: var(--color-error-soft);
  }

  .status-bar.kind-error .status-dot {
    background: var(--color-error);
    box-shadow: 0 0 10px color-mix(in oklch, var(--color-error) 65%, transparent);
  }

  @keyframes status-ping {
    0%,
    100% {
      box-shadow: 0 0 0 0 color-mix(in oklch, var(--color-accent) 45%, transparent);
    }
    50% {
      box-shadow: 0 0 0 4px transparent;
    }
  }

  .transport {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem 0.7rem;
  }

  .transport-buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    min-height: 2.4rem;
    padding: 0.45rem 0.85rem;
    border: 1px solid transparent;
    border-radius: var(--button-radius);
    font-family: var(--font-code);
    font-size: 0.74rem;
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: 0.01em;
    white-space: nowrap;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast),
      transform var(--transition-fast),
      box-shadow var(--transition-fast);
  }

  .btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn-primary {
    min-width: 6.6rem;
    border-color: color-mix(in oklch, var(--color-accent) 72%, transparent);
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    box-shadow:
      0 0 26px -8px rgb(104 245 214 / 0.62),
      0 2px 0 #03352e;
  }

  .btn-primary:hover:not(:disabled) {
    background: var(--color-accent-hover);
    box-shadow:
      0 0 32px -6px rgb(104 245 214 / 0.62),
      0 2px 0 #03352e;
  }

  .btn-secondary {
    border-color: var(--color-border);
    background: color-mix(in oklch, var(--color-surface-muted) 68%, transparent);
    color: var(--color-text);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.04);
  }

  .btn-secondary:hover:not(:disabled) {
    border-color: color-mix(in oklch, var(--color-accent) 46%, var(--color-border));
    background: var(--color-accent-soft);
    color: var(--color-accent);
  }

  .btn-ghost {
    border-color: transparent;
    background: transparent;
    color: var(--color-text-secondary);
  }

  .btn-ghost:hover:not(:disabled) {
    background: color-mix(in oklch, var(--color-accent-soft) 52%, transparent);
    color: var(--color-text);
  }

  .btn:disabled {
    opacity: 0.4;
    box-shadow: none;
  }

  .speed-control {
    display: inline-flex;
    align-items: center;
    gap: 0.42rem;
    margin-left: auto;
  }

  .speed-label {
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.62rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .speed-pills {
    display: inline-flex;
    gap: 0.1rem;
    padding: 0.15rem;
    border: 1px solid var(--color-border);
    border-radius: 0.48rem;
    background: color-mix(in oklch, var(--color-bg-secondary) 78%, transparent);
  }

  .speed-btn {
    padding: 0.28rem 0.48rem;
    border: 0;
    border-radius: 0.34rem;
    background: transparent;
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.66rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
    white-space: nowrap;
    transition:
      background-color var(--transition-fast),
      color var(--transition-fast),
      box-shadow var(--transition-fast);
  }

  .speed-btn:hover {
    color: var(--color-text);
  }

  .speed-btn.is-active {
    background: var(--color-accent-soft);
    color: var(--color-accent);
    box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--color-accent) 32%, transparent);
  }

  /* ----------------------------------------------------------------- guide */

  .guide-dialog {
    width: min(45rem, calc(100vw - 2rem));
    max-width: none;
    max-height: min(88dvh, 52rem);
    margin: auto;
    padding: 0;
    border: 1px solid var(--color-border-secondary);
    border-radius: 1.1rem;
    background: linear-gradient(180deg, #071f1c 0%, #041512 100%);
    color: var(--color-text);
    box-shadow:
      0 32px 90px -22px rgb(0 0 0 / 0.92),
      0 0 0 1px rgb(104 245 214 / 0.08),
      0 0 80px -34px rgb(104 245 214 / 0.45);
    overflow: hidden;
  }

  .guide-dialog::backdrop {
    background: rgb(1 8 7 / 0.78);
    backdrop-filter: blur(5px);
  }

  .guide-dialog[open] {
    display: flex;
    animation: dialog-in 200ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  @keyframes dialog-in {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .guide-inner {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-height: min(88dvh, 52rem);
    min-height: 0;
  }

  .guide-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.1rem 1.25rem 0.95rem;
    border-bottom: 1px solid var(--color-border);
    background: color-mix(in oklch, var(--color-bg-secondary) 35%, transparent);
  }

  .guide-heading {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .guide-icon {
    display: inline-grid;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    flex: none;
    border: 1px solid color-mix(in oklch, var(--color-accent) 32%, transparent);
    border-radius: 0.62rem;
    background: var(--color-accent-soft);
    color: var(--color-accent);
    box-shadow: inset 0 0 16px rgb(104 245 214 / 0.12);
  }

  .guide-heading h2 {
    color: #edfffa;
    font-family: var(--font-code);
    font-size: 1.02rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .guide-heading p {
    margin-top: 0.25rem;
    color: var(--color-text-secondary);
    font-size: 0.8rem;
  }

  .guide-close {
    display: inline-grid;
    place-items: center;
    width: 2.15rem;
    height: 2.15rem;
    flex: none;
    border: 1px solid var(--color-border);
    border-radius: 0.5rem;
    background: color-mix(in oklch, var(--color-surface-muted) 65%, transparent);
    color: var(--color-text-secondary);
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast);
  }

  .guide-close:hover {
    border-color: color-mix(in oklch, var(--color-accent) 45%, transparent);
    background: var(--color-accent-soft);
    color: var(--color-accent);
  }

  .guide-scroll {
    display: flex;
    flex-direction: column;
    gap: 1.15rem;
    min-height: 0;
    padding: 1.05rem 1.25rem 1.15rem;
    overflow-y: auto;
  }

  .guide-section h3 {
    margin-bottom: 0.55rem;
    color: var(--color-accent);
    font-family: var(--font-code);
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.15em;
    text-transform: uppercase;
  }

  .guide-steps {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .guide-steps li {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    color: var(--color-text-secondary);
    font-size: 0.86rem;
    line-height: 1.55;
  }

  .guide-steps strong {
    color: var(--color-text);
    font-weight: 600;
  }

  .step-num {
    display: inline-grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    margin-top: 0.05rem;
    flex: none;
    border: 1px solid color-mix(in oklch, var(--color-accent) 36%, transparent);
    border-radius: 0.4rem;
    background: var(--color-accent-soft);
    color: var(--color-accent);
    font-family: var(--font-code);
    font-size: 0.7rem;
    font-weight: 700;
  }

  .guide-blocks {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .guide-blocks li {
    display: grid;
    grid-template-columns: 10.4rem minmax(0, 1fr);
    align-items: start;
    gap: 0.65rem;
    color: var(--color-text-secondary);
    font-size: 0.85rem;
    line-height: 1.55;
  }

  .guide-chip {
    --block-bg: var(--tone-move-bg);
    --block-accent: var(--tone-move-accent);
    --block-ink: var(--tone-move-ink);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.3rem 0.5rem;
    border: 1px solid color-mix(in oklch, var(--block-accent) 34%, transparent);
    border-left: 4px solid var(--block-accent);
    border-radius: 0.45rem;
    background: var(--block-bg);
    color: var(--block-ink);
    font-family: var(--font-code);
    font-size: 0.69rem;
    font-weight: 600;
    line-height: 1.3;
    text-align: center;
  }

  .guide-chip.tone-move {
    --block-bg: var(--tone-move-bg);
    --block-accent: var(--tone-move-accent);
    --block-ink: var(--tone-move-ink);
  }

  .guide-chip.tone-read {
    --block-bg: var(--tone-read-bg);
    --block-accent: var(--tone-read-accent);
    --block-ink: var(--tone-read-ink);
  }

  .guide-chip.tone-compute {
    --block-bg: var(--tone-compute-bg);
    --block-accent: var(--tone-compute-accent);
    --block-ink: var(--tone-compute-ink);
  }

  .guide-chip.tone-loop {
    --block-bg: var(--tone-loop-bg);
    --block-accent: var(--tone-loop-accent);
    --block-ink: var(--tone-loop-ink);
  }

  .guide-blocks code,
  .guide-callout code {
    padding: 0.1rem 0.34rem;
    border: 1px solid var(--color-border);
    border-radius: 0.32rem;
    background: #02110f;
    color: var(--color-accent);
    font-family: var(--font-code);
    font-size: 0.74rem;
    font-weight: 500;
    white-space: nowrap;
  }

  .guide-callout {
    padding: 0.85rem 0.95rem;
    border: 1px solid color-mix(in oklch, var(--color-accent) 26%, transparent);
    border-radius: 0.72rem;
    background: color-mix(in oklch, var(--color-accent-soft) 58%, #031210);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.03);
  }

  .guide-callout strong {
    display: block;
    margin-bottom: 0.24rem;
    color: var(--color-accent);
    font-family: var(--font-code);
    font-size: 0.66rem;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .guide-callout p {
    color: var(--color-text-secondary);
    font-size: 0.84rem;
    line-height: 1.6;
  }

  .guide-foot {
    display: flex;
    justify-content: flex-end;
    padding: 0.75rem 1.25rem 0.9rem;
    border-top: 1px solid var(--color-border);
    background: color-mix(in oklch, var(--color-bg-secondary) 45%, transparent);
  }

  /* ------------------------------------------------------------ responsive */

  @media (max-width: 1024px) {
    .panel-switch {
      display: flex;
      margin-bottom: 0.55rem;
    }

    .game-layout {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
      gap: 0;
    }

    .game-layout :global(.program-card) {
      grid-area: 1 / 1;
      height: 100%;
      min-height: 0;
    }

    .stage-card {
      grid-area: 1 / 1;
    }

    .game-layout.show-grid :global(.program-card) {
      display: none;
    }

    .game-layout.show-program .stage-card {
      display: none;
    }
  }

  @media (max-width: 767px) {
    .intro-guide {
      display: inline-flex;
    }
  }

  @media (max-width: 700px) {
    .game-wrap {
      padding: 0.7rem 0.7rem max(0.55rem, env(safe-area-inset-bottom));
    }

    .intro {
      flex-direction: column;
      flex-wrap: nowrap;
      align-items: stretch;
      gap: 0.45rem;
      margin-bottom: 0.45rem;
    }

    .intro-copy {
      flex: none;
      max-width: none;
    }

    .eyebrow {
      gap: 0.4rem;
      font-size: 0.6rem;
      letter-spacing: 0.14em;
    }

    .intro h1 {
      margin-top: 0.12rem;
      font-size: 1.6rem;
    }

    .lead {
      display: none;
    }

    .intro-tools {
      flex: none;
      flex-wrap: nowrap;
      justify-content: flex-start;
      gap: 0.4rem;
      width: 100%;
    }

    .presets {
      flex: 1 1 auto;
      flex-wrap: nowrap;
      gap: 0.3rem;
      min-width: 0;
      padding-bottom: 2px;
      overflow-x: auto;
      scrollbar-width: none;
    }

    .presets::-webkit-scrollbar {
      display: none;
    }

    .presets-label {
      display: none;
    }

    .preset-pills {
      flex-wrap: nowrap;
      gap: 0.3rem;
    }

    .preset-pill {
      flex: none;
      padding: 0.34rem 0.58rem;
      font-size: 0.64rem;
      white-space: nowrap;
    }

    .intro-guide {
      display: inline-flex;
      flex: none;
      gap: 0.3rem;
      padding: 0.36rem 0.52rem;
      font-size: 0.62rem;
      white-space: nowrap;
    }

    .panel-switch {
      margin-bottom: 0.45rem;
      padding: 0.16rem;
    }

    .panel-tab {
      min-height: 2rem;
      padding: 0.35rem 0.5rem;
      font-size: 0.64rem;
    }

    .stage-header {
      gap: 0.4rem 0.5rem;
      min-height: 0;
      padding: 0.45rem 0.55rem 0.45rem 0.65rem;
    }

    .stage-title-group {
      gap: 0.4rem;
    }

    .stage-title-icon {
      width: 1.75rem;
      height: 1.75rem;
      border-radius: 0.5rem;
    }

    .stage-title {
      font-size: 0.72rem;
    }

    .grid-tools {
      justify-content: flex-start;
      gap: 0.3rem;
      margin-left: 0;
      width: 100%;
    }

    .dim-control {
      gap: 0.14rem;
      padding: 0.1rem 0.14rem 0.1rem 0.4rem;
    }

    .dim-label {
      margin-right: 0;
      font-size: 0.64rem;
    }

    .dim-btn {
      width: 1.4rem;
      height: 1.4rem;
    }

    .dim-value {
      min-width: 1rem;
      font-size: 0.76rem;
    }

    .grid-icon-tools {
      gap: 0.22rem;
    }

    .tool-icon-btn {
      width: 1.85rem;
      height: 1.85rem;
      border-radius: 0.52rem;
    }

    .stage-canvas {
      padding: 4.25rem 0.55rem 0.65rem;
    }

    .stage-footer {
      gap: 0.45rem;
      padding: 0.55rem 0.6rem 0.65rem;
    }

    .status-bar {
      min-height: 0;
      padding: 0.45rem 0.58rem;
    }

    .status-text {
      font-size: 0.68rem;
    }

    .transport {
      align-items: center;
      gap: 0.4rem 0.5rem;
    }

    .btn {
      min-height: 2.15rem;
      padding: 0.36rem 0.68rem;
      font-size: 0.7rem;
    }

    .btn-primary {
      min-width: 5.9rem;
    }

    .speed-control {
      margin-left: 0;
    }

    .speed-btn {
      padding: 0.25rem 0.42rem;
      font-size: 0.64rem;
    }
  }

  @media (max-width: 390px) {
    .dim-long {
      display: none;
    }

    .dim-short {
      display: inline;
    }
  }

  @media (max-width: 520px) {
    .guide-dialog {
      width: calc(100vw - 1.1rem);
      max-height: 92dvh;
      border-radius: 1rem;
    }

    .guide-inner {
      max-height: 92dvh;
    }

    .guide-head {
      padding: 0.85rem 0.9rem 0.75rem;
    }

    .guide-scroll {
      padding: 0.9rem 0.9rem 1rem;
    }

    .guide-foot {
      padding: 0.65rem 0.9rem 0.8rem;
    }

    .guide-blocks li {
      grid-template-columns: 1fr;
      gap: 0.25rem;
    }

    .guide-chip {
      justify-self: start;
    }

    .btn {
      padding: 0.42rem 0.66rem;
      font-size: 0.78rem;
    }

    .btn-primary {
      min-width: 5.8rem;
    }
  }
  @media (max-height: 820px) and (min-width: 701px) {
    .game-wrap {
      padding-top: 0.55rem;
      padding-bottom: 0.5rem;
    }

    .intro {
      flex-wrap: nowrap;
      align-items: center;
      gap: 0.5rem 0.9rem;
      margin-bottom: 0.45rem;
    }

    .intro-copy {
      flex: 0 0 auto;
      min-width: 0;
      max-width: none;
    }

    .eyebrow {
      font-size: 0.6rem;
    }

    .intro h1 {
      margin-top: 0.1rem;
      font-size: 1.75rem;
      white-space: nowrap;
    }

    .lead {
      display: none;
    }

    .intro-tools {
      flex: 0 1 auto;
      flex-wrap: nowrap;
      justify-content: flex-end;
      gap: 0.4rem 0.55rem;
      min-width: 0;
    }

    .presets {
      flex-wrap: nowrap;
      min-width: 0;
      overflow-x: auto;
      scrollbar-width: none;
    }

    .presets::-webkit-scrollbar {
      display: none;
    }

    .presets-label {
      font-size: 0.58rem;
    }

    .preset-pills {
      flex-wrap: nowrap;
      gap: 0.3rem;
    }

    .preset-pill {
      flex: none;
      padding: 0.32rem 0.52rem;
      font-size: 0.63rem;
      white-space: nowrap;
    }

    .intro-guide {
      flex: none;
      padding: 0.32rem 0.52rem;
      font-size: 0.63rem;
      white-space: nowrap;
    }

    .stage-footer {
      gap: 0.4rem;
      padding-top: 0.5rem;
      padding-bottom: 0.55rem;
    }

    .status-bar {
      min-height: 0;
      padding: 0.42rem 0.6rem;
    }

    .status-text {
      font-size: 0.69rem;
    }

    .btn {
      min-height: 2.15rem;
    }
  }

  @media (max-width: 900px) and (min-width: 701px) {
    .presets-label {
      display: none;
    }
  }

  @media (max-height: 700px) and (max-width: 700px) {
    .game-wrap {
      padding-top: 0.45rem;
      padding-bottom: max(0.35rem, env(safe-area-inset-bottom));
    }

    .intro {
      gap: 0.25rem;
      margin-bottom: 0.3rem;
    }

    .intro h1 {
      font-size: 1.4rem;
    }

    .eyebrow {
      display: none;
    }

    .preset-pill {
      padding: 0.3rem 0.52rem;
      font-size: 0.61rem;
    }

    .intro-guide {
      padding: 0.3rem 0.45rem;
      font-size: 0.58rem;
    }

    .panel-switch {
      margin-bottom: 0.3rem;
    }

    .stage-canvas {
      padding-top: 3.9rem;
    }

    .stage-footer {
      gap: 0.3rem;
      padding: 0.4rem 0.5rem 0.45rem;
    }

    .status-text {
      font-size: 0.64rem;
    }

    .btn {
      min-height: 2rem;
      padding: 0.3rem 0.55rem;
      font-size: 0.66rem;
    }
  }

  @media (max-height: 560px) {
    .intro {
      display: none;
    }

    .game-wrap {
      padding: 0.3rem 0.5rem;
    }

    .panel-switch {
      margin-bottom: 0.25rem;
      padding: 0.1rem;
    }

    .panel-tab {
      min-height: 1.65rem;
      padding: 0.2rem 0.4rem;
      gap: 0.3rem;
      font-size: 0.6rem;
    }

    .stage-header {
      gap: 0.3rem;
      padding: 0.25rem 0.5rem;
    }

    .stage-title-icon {
      width: 1.65rem;
      height: 1.65rem;
    }

    .tool-icon-btn {
      width: 1.65rem;
      height: 1.65rem;
    }

    .stage-canvas {
      padding: 3.4rem 0.5rem 0.4rem;
    }

    .stage-footer {
      flex-direction: row;
      align-items: center;
      gap: 0.45rem;
      padding: 0.32rem 0.45rem;
    }

    .status-bar {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      gap: 0.4rem;
      padding: 0.28rem 0.45rem;
    }

    .status-dot {
      margin-top: 0.24rem;
    }

    .status-text {
      font-size: 0.62rem;
      line-height: 1.35;
    }

    .transport {
      flex: none;
      flex-wrap: nowrap;
      align-items: center;
      gap: 0.3rem 0.4rem;
    }

    .transport-buttons {
      flex-wrap: nowrap;
      gap: 0.25rem;
    }

    .btn {
      min-height: 1.8rem;
      gap: 0.25rem;
      padding: 0.22rem 0.5rem;
      font-size: 0.64rem;
    }

    .btn-primary {
      min-width: 0;
    }

    .speed-label {
      display: none;
    }

    .speed-control {
      margin-left: 0;
    }

    .speed-pills {
      padding: 0.1rem;
    }

    .speed-btn {
      padding: 0.18rem 0.34rem;
      font-size: 0.6rem;
    }
  }

</style>
