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
    StepForward,
    X,
  } from '@lucide/svelte';
  import { onDestroy, onMount } from 'svelte';
  import BlockWorkspace from '@/components/BlockWorkspace.svelte';
  import MemoryBubble from '@/components/MemoryBubble.svelte';
  import RobotSprite from '@/components/RobotSprite.svelte';
  import { cloneBlocks } from '@/lib/blocks';
  import {
    cloneGrid,
    createInitialState,
    MAX_GRID_SIZE,
    MIN_GRID_SIZE,
    resizeGrid,
    runProgram,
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

  const isBusy = $derived(phase === 'running' || phase === 'paused');
  const stepMs = $derived(SPEED_OPTIONS.find((option) => option.value === speed)?.ms ?? 520);
  const bubbleAlign = $derived<'left' | 'center' | 'right'>(
    robot.col === 0 ? 'left' : robot.col === grid.cols - 1 ? 'right' : 'center',
  );
  const bubbleGap = $derived(Math.max(12, 26 - cellWidth * 0.08));
  const robotLeft = $derived(((robot.col + 0.5) / grid.cols) * 100);
  const robotTop = $derived(((robot.row + 0.5) / grid.rows) * 100);
  const primaryLabel = $derived(
    phase === 'running' ? 'Pausa' : phase === 'paused' ? 'Riprendi' : 'Esegui',
  );

  function presetStatusText(preset: Preset): string {
    if (preset.id === 'blank') {
      return 'Griglia vuota pronta: scrivi i numeri e componi il programma con i blocchi.';
    }
    return `Esempio «${preset.label}»: ${preset.description.charAt(0).toLowerCase()}${preset.description.slice(1)}`;
  }

  /* ------------------------------------------------------------ lifecycle */

  $effect(() => {
    const element = gridEl;
    const cols = grid.cols;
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
    pulseA = 0;
    pulseB = 0;
    activeBlockId = null;
    activeStatus = 'idle';
    iterator = runProgram(cloneBlocks(blocks), cloneGrid(grid));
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
    const cols = Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_SIZE, grid.cols + delta));
    if (cols === grid.cols) return;
    grid = resizeGrid(grid, cols, grid.rows);
    markGridEdited(`Griglia ridimensionata: ${cols} colonne × ${grid.rows} righe.`);
  }

  function changeRows(delta: number) {
    if (isBusy) return;
    const rows = Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_SIZE, grid.rows + delta));
    if (rows === grid.rows) return;
    grid = resizeGrid(grid, grid.cols, rows);
    markGridEdited(`Griglia ridimensionata: ${grid.cols} colonne × ${rows} righe.`);
  }

  function clearNumbers() {
    if (isBusy) return;
    grid = {
      cols: grid.cols,
      rows: grid.rows,
      cells: Array.from({ length: grid.rows }, () => Array.from({ length: grid.cols }, () => 0)),
    };
    markGridEdited('Tutte le celle valgono 0: ora puoi scrivere i tuoi numeri.');
  }

  function fillRandom() {
    if (isBusy) return;
    grid = {
      cols: grid.cols,
      rows: grid.rows,
      cells: Array.from({ length: grid.rows }, () =>
        Array.from({ length: grid.cols }, () => Math.floor(Math.random() * 10)),
      ),
    };
    markGridEdited('Numeri casuali da 0 a 9 generati nella griglia.');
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
        Come si gioca
      </button>
    </div>
  </header>

  <div class="game-layout">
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
              disabled={isBusy || grid.cols <= MIN_GRID_SIZE}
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
              disabled={isBusy || grid.rows <= MIN_GRID_SIZE}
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
          style={`--cols:${grid.cols}; --rows:${grid.rows}; --cell-w:${cellWidth}px; --bubble-gap:${bubbleGap}px;`}
        >
          <div
            class="grid"
            bind:this={gridEl}
            role="group"
            aria-label={`Griglia di ${grid.cols} colonne e ${grid.rows} righe`}
            style={`--cols:${grid.cols}; --rows:${grid.rows};`}
          >
            {#each grid.cells as row, r (r)}
              {#each row as cell, c (c)}
                <div class="grid-cell" class:is-robot-cell={robot.row === r && robot.col === c}>
                  <label
                    class="tile"
                    class:has-robot={robot.row === r && robot.col === c}
                    class:number-wide={String(cell).length >= 4}
                  >
                    <input
                      class="cell-input"
                      type="text"
                      inputmode="numeric"
                      autocomplete="off"
                      spellcheck="false"
                      name={`cell-${r + 1}-${c + 1}`}
                      value={cell}
                      disabled={isBusy}
                      aria-label={`Cella riga ${r + 1}, colonna ${c + 1}`}
                      onfocus={(event) => event.currentTarget.select()}
                      oninput={(event) => handleCellInput(event, r, c)}
                      onblur={(event) => handleCellBlur(event, cell)}
                      onkeydown={(event) => handleCellKeydown(event, r, c)}
                    />
                  </label>
                </div>
              {/each}
            {/each}
          </div>

          <div
            class="robot-anchor"
            class:is-bumping={bumping}
            data-testid="robot-anchor"
            style={`left:${robotLeft}%; top:${robotTop}%; width:${100 / grid.cols}%; height:${100 / grid.rows}%;`}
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
                <strong>Disegna la griglia.</strong> Scegli quante colonne e righe vuoi (da 2 a 8) e
                scrivi un numero in ogni cella. Il robot parte dalla cella in alto a sinistra e guarda
                verso destra.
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
              <span>Avanza di una cella nella direzione in cui guarda. Se uscirebbe dalla griglia, il programma si ferma e te lo segnala.</span>
            </li>
            <li>
              <span class="guide-chip tone-move">Sinistra · Destra</span>
              <span>Ruota di 90° sul posto, senza spostarsi dalla cella.</span>
            </li>
            <li>
              <span class="guide-chip tone-read">Leggi in A · B</span>
              <span>Copia il numero scritto nella cella sotto il robot nello slot A oppure B.</span>
            </li>
            <li>
              <span class="guide-chip tone-compute">Calcola</span>
              <span>Modifica uno slot con un’operazione: per esempio <code>A = A + 1</code>, <code>B = B − 1</code>, <code>A = A × 2</code> oppure <code>A = 0</code>. Puoi usare un numero o l’altro slot.</span>
            </li>
            <li>
              <span class="guide-chip tone-loop">Ripeti fino a che</span>
              <span>Controlla la condizione: se è <strong>falsa</strong> esegue i blocchi interni e ricontrolla; se è <strong>vera</strong> esce dal ciclo e prosegue. La condizione può usare solo A, B e numeri, per esempio <code>A = 0</code>, <code>A &lt; B</code>, <code>B ≥ 5</code>.</span>
            </li>
          </ul>
        </section>

        <section class="guide-callout" aria-label="Da ricordare">
          <strong>Da ricordare</strong>
          <p>
            All’inizio la memoria vale <code>A = 0</code> e <code>B = 0</code>. Un ciclo
            <em>Ripeti fino a che A = 0</em> viene saltato se A vale già 0: controlla sempre la
            condizione prima di scrivere il corpo del ciclo. Se il programma supera 600 passi viene
            interrotto per evitare cicli infiniti.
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
    width: 100%;
    max-width: 90rem;
    margin: 0 auto;
    padding: 1.2rem 1rem 2.75rem;
  }

  /* ---------------------------------------------------------------- intro */

  .intro {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem 1.5rem;
    margin-bottom: 0.9rem;
  }

  .intro-copy {
    flex: 1 1 26rem;
    min-width: 0;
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
    flex-wrap: wrap;
    gap: 0.55rem 0.75rem;
  }

  .presets {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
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
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .preset-pill,
  .intro-guide {
    padding: 0.4rem 0.68rem;
    border: 1px solid var(--color-border);
    border-radius: 0.5rem;
    background: color-mix(in oklch, var(--color-surface-solid) 82%, transparent);
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1.25;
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

  /* ------------------------------------------------------------ game layout */

  .game-layout {
    display: grid;
    grid-template-columns: minmax(0, 0.96fr) minmax(0, 1.16fr);
    align-items: stretch;
    gap: 1.15rem;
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
    min-width: 0;
    overflow: hidden;
  }

  .stage-header {
    display: flex;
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

  .stage-canvas {
    position: relative;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    flex: 1 1 auto;
    padding: 4.85rem 1.1rem 1.3rem;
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
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.75rem 0.85rem 0.85rem;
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

  @media (max-width: 1120px) {
    .game-layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .stage-card {
      min-height: 0;
    }

    .stage-canvas {
      padding-top: 5.1rem;
      padding-bottom: 1.55rem;
    }

    .grid-area {
      width: min(100%, calc(var(--cols) * 90px));
    }
  }

  @media (max-width: 767px) {
    .intro-guide {
      display: inline-flex;
    }
  }

  @media (max-width: 700px) {
    .game-wrap {
      padding: 1rem 0.7rem 2rem;
    }

    .intro {
      align-items: flex-start;
      margin-bottom: 0.9rem;
    }

    .intro-tools {
      justify-content: flex-start;
    }

    .intro-guide {
      display: inline-flex;
    }

    .lead {
      font-size: 0.88rem;
    }

    .preset-pills {
      gap: 0.3rem;
    }

    .preset-pill {
      padding: 0.34rem 0.62rem;
      font-size: 0.74rem;
    }

    .stage-header {
      gap: 0.42rem 0.5rem;
      padding: 0.5rem 0.55rem 0.5rem 0.65rem;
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
      padding: 4.9rem 0.6rem 1.25rem;
    }

    .grid-area {
      width: min(100%, calc(var(--cols) * 86px));
    }

    .stage-footer {
      padding: 0.65rem 0.65rem 0.75rem;
    }

    .transport {
      align-items: flex-start;
    }

    .speed-control {
      margin-left: 0;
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
</style>
