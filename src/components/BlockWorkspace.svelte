<script lang="ts">
  import {
    ArrowUp,
    Calculator,
    ChevronDown,
    ChevronUp,
    GripVertical,
    MousePointerClick,
    Plus,
    Repeat,
    RotateCcw,
    RotateCw,
    ScanLine,
    Trash2,
  } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import {
    canMoveBlock,
    convertOperand,
    countBlocks,
    createPaletteBlock,
    getList,
    insertBlockAt,
    locateBlock,
    moveBlock,
    normalizeTarget,
    removeBlock,
    updateBlock,
    type InsertionTarget,
    type PaletteKey,
  } from '@/lib/blocks';
  import {
    clampNumber,
    COMPARE_OPS,
    COMPUTE_OPS,
    formatCompute,
    type Block,
    type CompareOp,
    type ComputeBlock,
    type ComputeOp,
    type Condition,
    type Operand,
    type RepeatBlock,
    type Slot,
  } from '@/lib/engine';

  interface Props {
    blocks: Block[];
    disabled?: boolean;
    activeBlockId?: string | null;
    activeStatus?: 'running' | 'error' | 'done' | 'idle';
    /** Bump this to reset the insertion cursor (e.g. after loading a preset). */
    revision?: number;
    onupdate: (blocks: Block[]) => void;
  }

  let {
    blocks,
    disabled = false,
    activeBlockId = null,
    activeStatus = 'running',
    revision = 0,
    onupdate,
  }: Props = $props();

  type Tone = 'move' | 'read' | 'compute' | 'loop';
  type OperandKind = 'number' | 'A' | 'B';

  interface PaletteItem {
    key: PaletteKey;
    label: string;
    hint: string;
    preview?: string;
  }

  interface PaletteGroup {
    id: string;
    title: string;
    tone: Tone;
    items: PaletteItem[];
  }

  const PALETTE_GROUPS: PaletteGroup[] = [
    {
      id: 'movimento',
      title: 'Movimento',
      tone: 'move',
      items: [
        {
          key: 'forward',
          label: 'Avanti',
          hint: 'Avanza di una cella nella direzione in cui guarda.',
        },
        {
          key: 'left',
          label: 'Sinistra',
          hint: 'Ruota di 90° a sinistra senza spostarti.',
        },
        {
          key: 'right',
          label: 'Destra',
          hint: 'Ruota di 90° a destra senza spostarti.',
        },
      ],
    },
    {
      id: 'memoria',
      title: 'Memoria',
      tone: 'read',
      items: [
        {
          key: 'read_a',
          label: 'Leggi in A',
          hint: 'Copia il numero della cella sotto il robot nello slot A.',
        },
        {
          key: 'read_b',
          label: 'Leggi in B',
          hint: 'Copia il numero della cella sotto il robot nello slot B.',
        },
        {
          key: 'compute',
          label: 'Calcola',
          hint: 'Modifica uno slot, per esempio A = A + 1 oppure B = A × 2.',
          preview: 'A = A + 1',
        },
      ],
    },
    {
      id: 'cicli',
      title: 'Cicli',
      tone: 'loop',
      items: [
        {
          key: 'repeat_until',
          label: 'Ripeti mentre',
          hint: 'Ripete i blocchi interni mentre la condizione è vera; si ferma quando diventa falsa.',
          preview: 'A ≠ 0',
        },
      ],
    },
  ];

  type DragSource =
    | { kind: 'palette'; key: PaletteKey }
    | { kind: 'workspace'; blockId: string };

  type SelectEvent = Event & { currentTarget: HTMLSelectElement };
  type InputEvent = Event & { currentTarget: HTMLInputElement };

  let insertTarget = $state<InsertionTarget>(
    untrack(() => ({ parentId: null, index: blocks.length })),
  );
  let drag = $state<DragSource | null>(null);
  let dropKey = $state<string | null>(null);
  let workspaceEl = $state<HTMLDivElement | undefined>();
  let lastDragEnd = 0;

  const blockCount = $derived(countBlocks(blocks));

  // Loading a preset (or clearing the program from outside) resets the cursor.
  let seenRevision = untrack(() => revision);
  $effect(() => {
    if (revision !== seenRevision) {
      seenRevision = revision;
      untrack(() => {
        insertTarget = { parentId: null, index: blocks.length };
        drag = null;
        dropKey = null;
      });
    }
  });

  // Keep the block that is currently executing visible inside the workspace.
  let lastActiveId: string | null = null;
  $effect(() => {
    const id = activeBlockId;
    if (id === lastActiveId) return;
    lastActiveId = id;
    if (!id) return;
    requestAnimationFrame(() => {
      const container = workspaceEl;
      if (!container) return;
      const element = container.querySelector<HTMLElement>(`[data-block-id="${id}"]`);
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const view = container.getBoundingClientRect();
      if (rect.top < view.top + 10) {
        container.scrollBy({ top: rect.top - view.top - 12, behavior: 'smooth' });
      } else if (rect.bottom > view.bottom - 10) {
        container.scrollBy({ top: rect.bottom - view.bottom + 12, behavior: 'smooth' });
      }
    });
  });

  function toneOf(block: Block): Tone {
    if (block.type === 'repeat_until') return 'loop';
    if (block.type === 'read_a' || block.type === 'read_b') return 'read';
    if (block.type === 'compute') return 'compute';
    return 'move';
  }

  function iconTone(key: PaletteKey): Tone {
    if (key === 'repeat_until') return 'loop';
    if (key === 'compute') return 'compute';
    if (key === 'read_a' || key === 'read_b') return 'read';
    return 'move';
  }

  function operandKind(operand: Operand): OperandKind {
    return operand.kind === 'number' ? 'number' : operand.slot;
  }

  function operandNumber(operand: Operand): number {
    return operand.kind === 'number' ? operand.value : 0;
  }

  function gapKey(parentId: string | null, index: number): string {
    return `${parentId ?? 'root'}::${index}`;
  }

  function targetHere(parentId: string | null, index: number): boolean {
    return insertTarget.parentId === parentId && insertTarget.index === index;
  }

  function applyUpdate(next: Block[], nextTarget?: InsertionTarget) {
    insertTarget = normalizeTarget(next, nextTarget ?? insertTarget);
    onupdate(next);
  }

  /* ---------------------------------------------------------------- palette */

  function addFromPalette(key: PaletteKey) {
    if (disabled || Date.now() - lastDragEnd < 180) return;
    const target = normalizeTarget(blocks, insertTarget);
    const block = createPaletteBlock(key);
    const next = insertBlockAt(blocks, target, block);
    const location = locateBlock(next, block.id);
    insertTarget = location
      ? { parentId: location.parentId, index: location.index + 1 }
      : { parentId: null, index: next.length };
    onupdate(next);
  }

  function clearProgram() {
    if (disabled) return;
    insertTarget = { parentId: null, index: 0 };
    onupdate([]);
  }

  function selectTarget(parentId: string | null, index: number) {
    if (disabled || drag) return;
    insertTarget = normalizeTarget(blocks, { parentId, index });
  }

  /* ------------------------------------------------------------- block edits */

  function patchCondition(blockId: string, patch: Partial<Condition>) {
    const next = updateBlock(blocks, blockId, (block) =>
      block.type === 'repeat_until'
        ? { ...block, condition: { ...block.condition, ...patch } }
        : block,
    );
    onupdate(next);
  }

  function setConditionLeft(event: SelectEvent, blockId: string) {
    patchCondition(blockId, { left: event.currentTarget.value as Slot });
  }

  function setConditionOp(event: SelectEvent, blockId: string) {
    patchCondition(blockId, { op: event.currentTarget.value as CompareOp });
  }

  function setConditionRightKind(event: SelectEvent, blockId: string, previous: Operand) {
    patchCondition(blockId, {
      right: convertOperand(previous, event.currentTarget.value as OperandKind),
    });
  }

  function setConditionNumber(event: InputEvent, blockId: string) {
    const parsed = parseNumericInput(event.currentTarget.value);
    if (parsed === null) return;
    patchCondition(blockId, { right: { kind: 'number', value: parsed } });
  }

  function patchCompute(blockId: string, updater: (block: ComputeBlock) => ComputeBlock) {
    const next = updateBlock(blocks, blockId, (block) =>
      block.type === 'compute' ? updater(block) : block,
    );
    onupdate(next);
  }

  function setComputeTarget(event: SelectEvent, blockId: string) {
    const value = event.currentTarget.value as Slot;
    patchCompute(blockId, (block) => ({ ...block, target: value }));
  }

  function setComputeLeft(event: SelectEvent, blockId: string) {
    const value = event.currentTarget.value as Slot;
    patchCompute(blockId, (block) => ({ ...block, left: value }));
  }

  function setComputeOp(event: SelectEvent, blockId: string) {
    const value = event.currentTarget.value as ComputeOp;
    patchCompute(blockId, (block) => {
      if (value === 'set') return { ...block, op: 'set' };
      if (block.op === 'set') return { ...block, op: value, left: block.target };
      return { ...block, op: value };
    });
  }

  function setComputeRightKind(event: SelectEvent, blockId: string, previous: Operand) {
    const right = convertOperand(previous, event.currentTarget.value as OperandKind);
    patchCompute(blockId, (block) => ({ ...block, right }));
  }

  function setComputeNumber(event: InputEvent, blockId: string) {
    const parsed = parseNumericInput(event.currentTarget.value);
    if (parsed === null) return;
    patchCompute(blockId, (block) =>
      block.right.kind === 'number' ? { ...block, right: { kind: 'number', value: parsed } } : block,
    );
  }

  function parseNumericInput(raw: string): number | null {
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return null;
    return clampNumber(parsed);
  }

  function normalizeNumberInput(event: InputEvent, value: number) {
    event.currentTarget.value = String(value);
  }

  /* ---------------------------------------------------- move / remove blocks */

  function moveSibling(blockId: string, direction: -1 | 1) {
    if (disabled) return;
    const location = locateBlock(blocks, blockId);
    if (!location) return;
    const list = getList(blocks, location.parentId);
    if (!list) return;
    if (direction === -1 && location.index === 0) return;
    if (direction === 1 && location.index >= list.length - 1) return;

    const targetIndex = direction === -1 ? location.index - 1 : location.index + 2;
    const next = moveBlock(blocks, blockId, {
      parentId: location.parentId,
      index: targetIndex,
    });
    if (next === blocks) return;
    const moved = locateBlock(next, blockId);
    insertTarget = moved
      ? { parentId: moved.parentId, index: moved.index + 1 }
      : normalizeTarget(next, insertTarget);
    onupdate(next);
  }

  function deleteBlock(blockId: string) {
    if (disabled) return;
    applyUpdate(removeBlock(blocks, blockId));
  }

  /* ------------------------------------------------------------- drag & drop */

  function startPaletteDrag(event: DragEvent, key: PaletteKey) {
    if (disabled) {
      event.preventDefault();
      return;
    }
    drag = { kind: 'palette', key };
    dropKey = null;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData('text/plain', `palette:${key}`);
    }
  }

  function startBlockDrag(event: DragEvent, blockId: string) {
    if (disabled) {
      event.preventDefault();
      return;
    }
    drag = { kind: 'workspace', blockId };
    dropKey = null;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', `block:${blockId}`);
    }
  }

  function endDrag() {
    drag = null;
    dropKey = null;
    lastDragEnd = Date.now();
  }

  function handleGapOver(event: DragEvent, parentId: string | null, index: number) {
    if (!drag || disabled) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = drag.kind === 'palette' ? 'copy' : 'move';
    }
    const key = gapKey(parentId, index);
    if (dropKey !== key) dropKey = key;
  }

  function handleGapLeave(event: DragEvent) {
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as HTMLElement).contains(next)) return;
    dropKey = null;
  }

  /**
   * Blocks themselves are generous drop targets: the top half inserts before
   * the block and the bottom half inserts after it. The corresponding gap (or
   * the end zone) lights up as the drop indicator.
   */
  function blockDropIndex(event: DragEvent, index: number): number {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2 ? index : index + 1;
  }

  function handleBlockDragOver(event: DragEvent, parentId: string | null, index: number) {
    if (!drag || disabled) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = drag.kind === 'palette' ? 'copy' : 'move';
    }
    const key = gapKey(parentId, blockDropIndex(event, index));
    if (dropKey !== key) dropKey = key;
  }

  function handleBlockDrop(event: DragEvent, parentId: string | null, index: number) {
    if (!drag || disabled) return;
    const targetIndex = blockDropIndex(event, index);
    handleDrop(event, parentId, targetIndex);
  }

  function handleDrop(event: DragEvent, parentId: string | null, index: number) {
    event.preventDefault();
    event.stopPropagation();
    const source = drag;
    drag = null;
    dropKey = null;
    lastDragEnd = Date.now();
    if (!source || disabled) return;

    if (source.kind === 'palette') {
      const block = createPaletteBlock(source.key);
      const next = insertBlockAt(blocks, { parentId, index }, block);
      const location = locateBlock(next, block.id);
      insertTarget = location
        ? { parentId: location.parentId, index: location.index + 1 }
        : { parentId: null, index: next.length };
      onupdate(next);
      return;
    }

    const target = { parentId, index };
    if (!canMoveBlock(blocks, source.blockId, target)) return;
    const next = moveBlock(blocks, source.blockId, target);
    const moved = locateBlock(next, source.blockId);
    insertTarget = moved
      ? { parentId: moved.parentId, index: moved.index + 1 }
      : normalizeTarget(next, insertTarget);
    onupdate(next);
  }
</script>

{#snippet typeIcon(type: Block['type'])}
  {#if type === 'forward'}
    <ArrowUp size={16} strokeWidth={2.6} />
  {:else if type === 'left'}
    <RotateCcw size={16} strokeWidth={2.6} />
  {:else if type === 'right'}
    <RotateCw size={16} strokeWidth={2.6} />
  {:else if type === 'read_a' || type === 'read_b'}
    <ScanLine size={16} strokeWidth={2.6} />
  {:else if type === 'compute'}
    <Calculator size={16} strokeWidth={2.6} />
  {:else}
    <Repeat size={16} strokeWidth={2.6} />
  {/if}
{/snippet}

{#snippet paletteIcon(key: PaletteKey)}
  {#if key === 'forward'}
    <ArrowUp size={16} strokeWidth={2.6} />
  {:else if key === 'left'}
    <RotateCcw size={16} strokeWidth={2.6} />
  {:else if key === 'right'}
    <RotateCw size={16} strokeWidth={2.6} />
  {:else if key === 'read_a'}
    <ScanLine size={16} strokeWidth={2.6} />
  {:else if key === 'read_b'}
    <ScanLine size={16} strokeWidth={2.6} />
  {:else if key === 'compute'}
    <Calculator size={16} strokeWidth={2.6} />
  {:else}
    <Repeat size={16} strokeWidth={2.6} />
  {/if}
{/snippet}

{#snippet blockActions(block: Block, index: number, siblingsLength: number)}
  <div class="block-actions">
    <button
      type="button"
      class="icon-btn"
      title="Sposta su"
      aria-label="Sposta il blocco su"
      disabled={disabled || index === 0}
      onclick={() => moveSibling(block.id, -1)}
    >
      <ChevronUp size={14} strokeWidth={2.6} />
    </button>
    <button
      type="button"
      class="icon-btn"
      title="Sposta giù"
      aria-label="Sposta il blocco giù"
      disabled={disabled || index >= siblingsLength - 1}
      onclick={() => moveSibling(block.id, 1)}
    >
      <ChevronDown size={14} strokeWidth={2.6} />
    </button>
    <button
      type="button"
      class="icon-btn danger"
      title="Elimina blocco"
      aria-label="Elimina blocco"
      disabled={disabled}
      onclick={() => deleteBlock(block.id)}
    >
      <Trash2 size={14} strokeWidth={2.4} />
    </button>
  </div>
{/snippet}

{#snippet dropGap(parentId: string | null, index: number)}
  <div
    class="drop-gap"
    class:is-over={drag !== null && dropKey === gapKey(parentId, index)}
    role="presentation"
    ondragover={(event) => handleGapOver(event, parentId, index)}
    ondragleave={handleGapLeave}
    ondrop={(event) => handleDrop(event, parentId, index)}
  >
    <span class="drop-gap-line"></span>
  </div>
{/snippet}

{#snippet addZone(list: Block[], parentId: string | null)}
  <button
    type="button"
    class="add-zone"
    class:is-root={parentId === null}
    class:is-empty-root={parentId === null && list.length === 0}
    class:is-empty-nested={parentId !== null && list.length === 0}
    class:is-target={!drag && targetHere(parentId, list.length)}
    class:is-over={drag !== null && dropKey === gapKey(parentId, list.length)}
    onclick={() => selectTarget(parentId, list.length)}
    ondragover={(event) => handleGapOver(event, parentId, list.length)}
    ondragleave={handleGapLeave}
    ondrop={(event) => handleDrop(event, parentId, list.length)}
    title="I prossimi blocchi aggiunti dalla tavolozza andranno qui"
  >
    {#if parentId === null && list.length === 0}
      <span class="add-icon"><MousePointerClick size={24} strokeWidth={1.9} /></span>
      <span class="add-main">Trascina qui i blocchi</span>
      <span class="add-sub">oppure clicca un blocco nella tavolozza</span>
    {:else if parentId !== null && list.length === 0}
      <span class="add-inline"><Plus size={14} strokeWidth={2.8} /> Aggiungi qui i blocchi del ciclo</span>
    {:else}
      <span class="add-inline"><Plus size={13} strokeWidth={2.8} /> Aggiungi qui</span>
    {/if}
  </button>
{/snippet}

{#snippet renderList(list: Block[], parentId: string | null, depth: number)}
  <div class="block-list" class:root-list={parentId === null} class:nested-list={parentId !== null}>
    {#each list as block, index (block.id)}
      {@render dropGap(parentId, index)}
      {#if !drag && targetHere(parentId, index)}
        <div class="insert-marker" aria-hidden="true">
          <span>I prossimi blocchi qui</span>
        </div>
      {/if}
      {@render renderBlock(block, index, list.length, parentId, depth)}
    {/each}
    {@render addZone(list, parentId)}
  </div>
{/snippet}

{#snippet renderBlock(
  block: Block,
  index: number,
  siblingsLength: number,
  parentId: string | null,
  depth: number,
)}
  <div
    class="block-shell"
    class:is-active={activeBlockId === block.id}
    class:is-error={activeBlockId === block.id && activeStatus === 'error'}
    class:is-dragging={drag?.kind === 'workspace' && drag.blockId === block.id}
    data-block-id={block.id}
    data-block-type={block.type}
    role="presentation"
    ondragover={(event) => handleBlockDragOver(event, parentId, index)}
    ondrop={(event) => handleBlockDrop(event, parentId, index)}
  >
    {#if block.type === 'repeat_until'}
      <div class="block repeat-block tone-loop" role="group" aria-label="Blocco Ripeti mentre">
        <div class="repeat-header">
          <span
            class="drag-handle"
            class:is-disabled={disabled}
            draggable={!disabled}
            ondragstart={(event) => startBlockDrag(event, block.id)}
            ondragend={endDrag}
            title="Trascina per spostare il ciclo"
            aria-hidden="true"
          >
            <GripVertical size={15} strokeWidth={2.4} />
          </span>
          <span class="block-icon" aria-hidden="true"><Repeat size={16} strokeWidth={2.6} /></span>
          <span class="repeat-title">Ripeti mentre</span>
          <span class="inline-expr condition-expr">
            <select
              class="mini-select slot-select"
              name={`${block.id}-cond-left`}
              aria-label="Slot nella condizione"
              value={block.condition.left}
              disabled={disabled}
              onchange={(event) => setConditionLeft(event, block.id)}
            >
              <option value="A">A</option>
              <option value="B">B</option>
            </select>
            <select
              class="mini-select op-select"
              name={`${block.id}-cond-op`}
              aria-label="Confronto della condizione"
              value={block.condition.op}
              disabled={disabled}
              onchange={(event) => setConditionOp(event, block.id)}
            >
              {#each COMPARE_OPS as operator}
                <option value={operator.value}>{operator.label}</option>
              {/each}
            </select>
            <select
              class="mini-select kind-select"
              name={`${block.id}-cond-kind`}
              aria-label="Tipo di valore da confrontare"
              value={operandKind(block.condition.right)}
              disabled={disabled}
              onchange={(event) => setConditionRightKind(event, block.id, block.condition.right)}
            >
              <option value="number">numero</option>
              <option value="A">A</option>
              <option value="B">B</option>
            </select>
            {#if block.condition.right.kind === 'number'}
              <input
                class="mini-input"
                type="text"
                inputmode="numeric"
                name={`${block.id}-cond-value`}
                aria-label="Numero da confrontare"
                value={operandNumber(block.condition.right)}
                disabled={disabled}
                oninput={(event) => setConditionNumber(event, block.id)}
                onblur={(event) => normalizeNumberInput(event, operandNumber(block.condition.right))}
              />
            {/if}
          </span>
          {@render blockActions(block, index, siblingsLength)}
        </div>
        <div class="repeat-body">
          {@render renderList(block.body, block.id, depth + 1)}
        </div>
      </div>
    {:else}
      <div class="block simple-block tone-{toneOf(block)}">
        <span
          class="drag-handle"
          class:is-disabled={disabled}
          draggable={!disabled}
          ondragstart={(event) => startBlockDrag(event, block.id)}
          ondragend={endDrag}
          title="Trascina per spostare il blocco"
          aria-hidden="true"
        >
          <GripVertical size={15} strokeWidth={2.4} />
        </span>
        <span class="block-icon" aria-hidden="true">{@render typeIcon(block.type)}</span>

        {#if block.type === 'forward'}
          <span class="block-label">Avanti</span>
        {:else if block.type === 'left'}
          <span class="block-label">Gira a sinistra</span>
        {:else if block.type === 'right'}
          <span class="block-label">Gira a destra</span>
        {:else if block.type === 'read_a'}
          <span class="block-label">Leggi in</span>
          <span class="slot-chip slot-chip-a">A</span>
        {:else if block.type === 'read_b'}
          <span class="block-label">Leggi in</span>
          <span class="slot-chip slot-chip-b">B</span>
        {:else if block.type === 'compute'}
          <span class="inline-expr compute-expr" role="group" aria-label={`Calcola: ${formatCompute(block)}`}>
            <select
              class="mini-select slot-select"
              name={`${block.id}-compute-target`}
              aria-label="Slot da modificare"
              value={block.target}
              disabled={disabled}
              onchange={(event) => setComputeTarget(event, block.id)}
            >
              <option value="A">A</option>
              <option value="B">B</option>
            </select>
            {#if block.op === 'set'}
              <select
                class="mini-select op-select"
                name={`${block.id}-compute-op`}
                aria-label="Operazione"
                value={block.op}
                disabled={disabled}
                onchange={(event) => setComputeOp(event, block.id)}
              >
                {#each COMPUTE_OPS as operator}
                  <option value={operator.value}>{operator.label}</option>
                {/each}
              </select>
            {:else}
              <span class="eq-sign" aria-hidden="true">=</span>
              <select
                class="mini-select slot-select"
                name={`${block.id}-compute-left`}
                aria-label="Primo operando"
                value={block.left}
                disabled={disabled}
                onchange={(event) => setComputeLeft(event, block.id)}
              >
                <option value="A">A</option>
                <option value="B">B</option>
              </select>
              <select
                class="mini-select op-select"
                name={`${block.id}-compute-op`}
                aria-label="Operazione"
                value={block.op}
                disabled={disabled}
                onchange={(event) => setComputeOp(event, block.id)}
              >
                {#each COMPUTE_OPS as operator}
                  <option value={operator.value}>{operator.label}</option>
                {/each}
              </select>
            {/if}
            <select
              class="mini-select kind-select"
              name={`${block.id}-compute-right-kind`}
              aria-label="Tipo di secondo operando"
              value={operandKind(block.right)}
              disabled={disabled}
              onchange={(event) => setComputeRightKind(event, block.id, block.right)}
            >
              <option value="number">numero</option>
              <option value="A">A</option>
              <option value="B">B</option>
            </select>
            {#if block.right.kind === 'number'}
              <input
                class="mini-input"
                type="text"
                inputmode="numeric"
                name={`${block.id}-compute-right-value`}
                aria-label="Numero dell’operazione"
                value={operandNumber(block.right)}
                disabled={disabled}
                oninput={(event) => setComputeNumber(event, block.id)}
                onblur={(event) => normalizeNumberInput(event, operandNumber(block.right))}
              />
            {/if}
          </span>
        {/if}

        {@render blockActions(block, index, siblingsLength)}
      </div>
    {/if}
  </div>
{/snippet}

<section class="program-card card" aria-label="Programma a blocchi">
  <header class="card-header">
    <div class="header-title">
      <span class="header-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="7" height="7" rx="1.5"></rect>
          <rect x="14" y="3" width="7" height="7" rx="1.5"></rect>
          <rect x="14" y="14" width="7" height="7" rx="1.5"></rect>
          <path d="M6.5 10v4a2 2 0 0 0 2 2H14"></path>
        </svg>
      </span>
      <div>
        <h2 class="card-title">Programma</h2>
        <p class="card-subtitle">Trascina i blocchi o cliccali per aggiungerli</p>
      </div>
    </div>
    <div class="header-actions">
      <span class="count-badge" aria-live="polite">{blockCount} {blockCount === 1 ? 'blocco' : 'blocchi'}</span>
      <button
        type="button"
        class="text-btn"
        disabled={disabled || blockCount === 0}
        onclick={clearProgram}
        title="Svuota il programma"
      >
        <Trash2 size={14} strokeWidth={2.3} />
        Svuota
      </button>
    </div>
  </header>

  <div class="program-body">
    <aside class="palette" aria-label="Tavolozza dei blocchi">
      {#each PALETTE_GROUPS as group (group.id)}
        <section class="palette-group" aria-labelledby={`palette-${group.id}`}>
          <h3 id={`palette-${group.id}`} class="palette-group-title">{group.title}</h3>
          <div class="palette-items">
            {#each group.items as item (item.key)}
              <button
                type="button"
                class="palette-item tone-{iconTone(item.key)}"
                draggable={!disabled}
                disabled={disabled}
                onclick={() => addFromPalette(item.key)}
                ondragstart={(event) => startPaletteDrag(event, item.key)}
                ondragend={endDrag}
                title={item.hint}
                aria-label={`Aggiungi blocco: ${item.label}${item.preview ? ` ${item.preview}` : ''}. ${item.hint}`}
              >
                <span class="palette-icon" aria-hidden="true">{@render paletteIcon(item.key)}</span>
                {#if item.key === 'read_a'}
                  <span class="palette-label">Leggi in <span class="slot-chip slot-chip-a small">A</span></span>
                {:else if item.key === 'read_b'}
                  <span class="palette-label">Leggi in <span class="slot-chip slot-chip-b small">B</span></span>
                {:else}
                  <span class="palette-label">
                    {item.label}
                    {#if item.preview}
                      <span class="palette-preview">{item.preview}</span>
                    {/if}
                  </span>
                {/if}
                <Plus class="palette-plus" size={14} strokeWidth={2.6} aria-hidden="true" />
              </button>
            {/each}
          </div>
        </section>
      {/each}
    </aside>

    <div
      class="workspace"
      class:is-disabled={disabled}
      class:is-dragging={drag !== null}
      bind:this={workspaceEl}
      aria-label="Area del programma"
    >
      {@render renderList(blocks, null, 0)}
    </div>
  </div>
</section>

<style>
  .program-card {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: hidden;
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

  .card-header {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    min-height: 3.75rem;
    padding: 0.65rem 1rem 0.65rem 1.1rem;
    border-bottom: 1px solid var(--color-border);
    background: color-mix(in oklch, var(--color-bg-secondary) 26%, transparent);
  }

  .header-title {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }

  .header-icon {
    display: inline-grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    flex: none;
    border: 1px solid color-mix(in oklch, var(--color-accent) 28%, transparent);
    border-radius: 0.52rem;
    background: var(--color-accent-soft);
    color: var(--color-accent);
    box-shadow: inset 0 0 14px rgb(104 245 214 / 0.1);
  }

  .header-icon svg {
    width: 1.1rem;
    height: 1.1rem;
  }

  .card-title {
    color: var(--color-text);
    font-family: var(--font-code);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .card-subtitle {
    margin-top: 0.15rem;
    color: var(--color-text-secondary);
    font-size: 0.76rem;
    line-height: 1.3;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 0.42rem;
    margin-left: auto;
  }

  .count-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.24rem 0.5rem;
    border: 1px solid var(--color-border);
    border-radius: 0.38rem;
    background: color-mix(in oklch, var(--color-bg-secondary) 72%, transparent);
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.63rem;
    font-weight: 500;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }

  .text-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.34rem;
    padding: 0.34rem 0.56rem;
    border: 1px solid transparent;
    border-radius: 0.4rem;
    background: transparent;
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.68rem;
    font-weight: 600;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast);
  }

  .text-btn:hover:not(:disabled) {
    border-color: color-mix(in oklch, var(--color-accent) 24%, transparent);
    background: color-mix(in oklch, var(--color-accent-soft) 55%, transparent);
    color: var(--color-accent);
  }

  .text-btn:disabled {
    opacity: 0.36;
  }

  .program-body {
    display: grid;
    grid-template-columns: 13.4rem minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }

  /* ------------------------------------------------------------- palette */

  .palette {
    display: flex;
    flex-direction: column;
    gap: 0.95rem;
    min-height: 0;
    padding: 0.85rem 0.7rem 1rem 0.75rem;
    overflow-y: auto;
    border-right: 1px solid var(--color-border);
    background:
      radial-gradient(ellipse 100% 60% at 50% 0%, rgb(30 105 92 / 0.14), transparent 75%),
      color-mix(in oklch, var(--color-bg-secondary) 68%, var(--color-surface-solid));
  }

  .palette-group {
    display: flex;
    flex-direction: column;
    gap: 0.42rem;
  }

  .palette-group-title {
    padding-left: 0.15rem;
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-size: 0.62rem;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .palette-group:nth-child(1) .palette-group-title {
    color: color-mix(in oklch, var(--tone-move-accent) 78%, var(--color-text-secondary));
  }

  .palette-group:nth-child(2) .palette-group-title {
    color: color-mix(in oklch, var(--tone-read-accent) 78%, var(--color-text-secondary));
  }

  .palette-group:nth-child(3) .palette-group-title {
    color: color-mix(in oklch, var(--tone-loop-accent) 78%, var(--color-text-secondary));
  }

  .palette-items {
    display: flex;
    flex-direction: column;
    gap: 0.42rem;
  }

  .palette-item {
    --block-bg: var(--tone-move-bg);
    --block-accent: var(--tone-move-accent);
    --block-border: var(--tone-move-border);
    --block-ink: var(--tone-move-ink);
    display: flex;
    align-items: center;
    gap: 0.45rem;
    width: 100%;
    min-height: 2.35rem;
    padding: 0.32rem 0.42rem 0.32rem 0.36rem;
    border: 1px solid color-mix(in oklch, var(--block-accent) 34%, transparent);
    border-left: 4px solid var(--block-accent);
    border-radius: 0.5rem;
    background: linear-gradient(
      180deg,
      color-mix(in oklch, var(--block-bg) 88%, #0b302a) 0%,
      var(--block-bg) 100%
    );
    color: var(--block-ink);
    font-family: var(--font-code);
    font-size: 0.69rem;
    font-weight: 600;
    line-height: 1.25;
    text-align: left;
    cursor: grab;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.04),
      0 8px 18px -14px color-mix(in oklch, var(--block-accent) 65%, transparent);
    transition:
      transform var(--transition-fast),
      box-shadow var(--transition-fast),
      border-color var(--transition-fast),
      filter var(--transition-fast);
  }

  .palette-item:hover:not(:disabled) {
    transform: translateY(-1px);
    border-color: color-mix(in oklch, var(--block-accent) 68%, transparent);
    filter: brightness(1.08);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.06),
      0 0 24px -10px color-mix(in oklch, var(--block-accent) 85%, transparent);
  }

  .palette-item:active:not(:disabled) {
    cursor: grabbing;
    transform: translateY(0);
    filter: brightness(1);
  }

  .palette-item:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .palette-icon {
    display: inline-grid;
    place-items: center;
    width: 1.42rem;
    height: 1.42rem;
    flex: none;
    border: 1px solid color-mix(in oklch, var(--block-accent) 28%, transparent);
    border-radius: 0.36rem;
    background: color-mix(in oklch, var(--block-accent) 15%, #031512);
    color: var(--block-accent);
  }

  .palette-label {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }

  .palette-label :global(.slot-chip) {
    vertical-align: middle;
  }

  .palette-preview {
    margin-top: 0.1rem;
    color: color-mix(in oklch, var(--block-ink) 62%, transparent);
    font-family: var(--font-code);
    font-size: 0.61rem;
    font-weight: 500;
    white-space: nowrap;
  }

  .palette-plus {
    flex: none;
    color: var(--block-accent);
    opacity: 0.6;
  }

  .tone-move {
    --block-bg: var(--tone-move-bg);
    --block-accent: var(--tone-move-accent);
    --block-border: var(--tone-move-border);
    --block-ink: var(--tone-move-ink);
  }

  .tone-read {
    --block-bg: var(--tone-read-bg);
    --block-accent: var(--tone-read-accent);
    --block-border: var(--tone-read-border);
    --block-ink: var(--tone-read-ink);
  }

  .tone-compute {
    --block-bg: var(--tone-compute-bg);
    --block-accent: var(--tone-compute-accent);
    --block-border: var(--tone-compute-border);
    --block-ink: var(--tone-compute-ink);
  }

  .tone-loop {
    --block-bg: var(--tone-loop-bg);
    --block-accent: var(--tone-loop-accent);
    --block-border: var(--tone-loop-border);
    --block-ink: var(--tone-loop-ink);
  }

  /* ----------------------------------------------------------- workspace */

  .workspace {
    min-height: 0;
    padding: 0.78rem 0.85rem 1rem;
    overflow-y: auto;
    background:
      repeating-linear-gradient(180deg, rgb(0 0 0 / 0.13) 0 1px, transparent 1px 4px),
      radial-gradient(ellipse 90% 55% at 50% 0%, rgb(30 105 92 / 0.14), transparent 75%),
      radial-gradient(circle at 1px 1px, rgb(120 247 223 / 0.1) 1px, transparent 0) 0 0 / 18px 18px,
      #031412;
    scrollbar-width: thin;
  }

  .block-list {
    display: flex;
    flex-direction: column;
    gap: 0;
    min-width: 0;
  }

  .block-shell {
    position: relative;
    min-width: 0;
    border-radius: 0.66rem;
    transition: opacity var(--transition-fast);
  }

  .block-shell.is-dragging {
    opacity: 0.36;
  }

  .block-shell.is-active > .block {
    outline: 2px solid var(--color-warning);
    outline-offset: 2px;
    box-shadow:
      0 0 0 5px rgb(255 210 122 / 0.16),
      0 0 28px -6px rgb(255 210 122 / 0.55);
    animation: active-pulse 1.1s ease-in-out infinite;
  }

  .block-shell.is-error > .block {
    outline: 2px solid var(--color-error);
    outline-offset: 2px;
    box-shadow:
      0 0 0 5px rgb(255 125 138 / 0.16),
      0 0 28px -6px rgb(255 125 138 / 0.5);
    animation: error-shake 0.42s ease-in-out;
  }

  @keyframes active-pulse {
    0%,
    100% {
      box-shadow:
        0 0 0 5px rgb(255 210 122 / 0.16),
        0 0 28px -6px rgb(255 210 122 / 0.5);
    }
    50% {
      box-shadow:
        0 0 0 8px rgb(255 210 122 / 0.09),
        0 0 34px -6px rgb(255 210 122 / 0.6);
    }
  }

  @keyframes error-shake {
    0%,
    100% {
      transform: translateX(0);
    }
    25% {
      transform: translateX(-4px);
    }
    50% {
      transform: translateX(4px);
    }
    75% {
      transform: translateX(-2px);
    }
  }

  .block {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.32rem;
    min-height: 2.7rem;
    padding: 0.3rem 0.36rem 0.3rem 0.2rem;
    border: 1px solid color-mix(in oklch, var(--block-accent) 34%, transparent);
    border-radius: 0.62rem;
    background: linear-gradient(
      180deg,
      color-mix(in oklch, var(--block-bg) 88%, #0b302a) 0%,
      var(--block-bg) 100%
    );
    color: var(--block-ink);
    font-family: var(--font-code);
    font-size: 0.74rem;
    font-weight: 500;
    line-height: 1.2;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.045),
      0 2px 0 #010908,
      0 12px 22px -18px color-mix(in oklch, var(--block-accent) 75%, transparent);
  }

  .simple-block {
    border-left: 5px solid var(--block-accent);
    padding-left: 0.16rem;
  }

  .drag-handle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    align-self: stretch;
    width: 1.15rem;
    flex: none;
    border-radius: 0.3rem;
    color: color-mix(in oklch, var(--block-ink) 40%, transparent);
    cursor: grab;
    transition:
      background-color var(--transition-fast),
      color var(--transition-fast);
  }

  .drag-handle:hover:not(.is-disabled) {
    background: rgb(255 255 255 / 0.08);
    color: var(--block-ink);
  }

  .drag-handle:active:not(.is-disabled) {
    cursor: grabbing;
  }

  .drag-handle.is-disabled {
    opacity: 0.3;
    cursor: default;
  }

  .block-icon {
    display: inline-grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    flex: none;
    border: 1px solid color-mix(in oklch, var(--block-accent) 26%, transparent);
    border-radius: 0.38rem;
    background: color-mix(in oklch, var(--block-accent) 15%, #031512);
    color: var(--block-accent);
  }

  .block-label {
    color: var(--block-ink);
    font-weight: 600;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }

  .slot-chip {
    display: inline-grid;
    place-items: center;
    width: 1.35rem;
    height: 1.35rem;
    border-radius: 0.32rem;
    font-family: var(--font-code);
    font-size: 0.72rem;
    font-weight: 700;
    line-height: 1;
  }

  .slot-chip.small {
    width: 1.08rem;
    height: 1.08rem;
    margin: 0 0.1rem;
    border-radius: 0.24rem;
    font-size: 0.6rem;
    vertical-align: -0.12rem;
  }

  .slot-chip-a {
    background: var(--color-warning);
    color: #2a1b02;
    box-shadow: 0 0 10px -2px color-mix(in oklch, var(--color-warning) 55%, transparent);
  }

  .slot-chip-b {
    background: var(--color-info);
    color: #022029;
    box-shadow: 0 0 10px -2px color-mix(in oklch, var(--color-info) 55%, transparent);
  }

  .block-actions {
    display: flex;
    align-items: center;
    gap: 0.04rem;
    margin-left: auto;
    flex: none;
    opacity: 0.7;
    transition: opacity var(--transition-fast);
  }

  .block-shell:hover .block-actions,
  .block-shell:focus-within .block-actions {
    opacity: 1;
  }

  .icon-btn {
    display: inline-grid;
    place-items: center;
    width: 1.55rem;
    height: 1.55rem;
    padding: 0;
    border: 0;
    border-radius: 0.35rem;
    background: transparent;
    color: color-mix(in oklch, var(--block-ink) 74%, transparent);
    transition:
      background-color var(--transition-fast),
      color var(--transition-fast);
  }

  .icon-btn:hover:not(:disabled) {
    background: rgb(255 255 255 / 0.1);
    color: #f2fffb;
  }

  .icon-btn.danger:hover:not(:disabled) {
    background: rgb(255 125 138 / 0.16);
    color: var(--color-error);
  }

  .icon-btn:disabled {
    opacity: 0.26;
  }

  /* ------------------------------------------------------- inline controls */

  .inline-expr {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.2rem;
    min-width: 0;
  }

  .eq-sign {
    padding: 0 0.05rem;
    color: var(--block-ink);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .mini-select,
  .mini-input {
    height: 1.65rem;
    border: 1px solid color-mix(in oklch, var(--block-accent) 32%, #1c4a43);
    border-radius: 0.36rem;
    background-color: rgb(2 14 12 / 0.75);
    color: var(--block-ink);
    font-family: var(--font-code);
    font-size: 0.69rem;
    font-weight: 500;
    line-height: 1;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.04),
      0 1px 2px rgb(0 0 0 / 0.35);
  }

  .mini-select {
    appearance: none;
    -webkit-appearance: none;
    padding: 0 0.95rem 0 0.34rem;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1.6 1.6 6 6l4.4-4.4' fill='none' stroke='%23cfeae2' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 0.3rem center;
    background-size: 0.5rem;
    cursor: pointer;
  }

  .mini-select:disabled,
  .mini-input:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .slot-select {
    width: 2.2rem;
  }

  .op-select {
    width: 2.3rem;
  }

  .kind-select {
    width: 4.2rem;
  }

  .mini-input {
    width: 2.85rem;
    padding: 0 0.24rem;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .mini-input:focus,
  .mini-select:focus {
    outline: 2px solid var(--block-accent);
    outline-offset: 1px;
    background-color: #02110f;
  }

  /* ---------------------------------------------------------- repeat block */

  .repeat-block {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    padding: 0;
    border-radius: 0.68rem;
    background: color-mix(in oklch, var(--block-bg) 82%, #010908);
  }

  .repeat-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.28rem;
    min-height: 2.7rem;
    padding: 0.3rem 0.36rem 0.3rem 0.2rem;
    border-bottom: 1px solid color-mix(in oklch, var(--block-accent) 32%, transparent);
    border-radius: 0.62rem 0.62rem 0 0;
    background: linear-gradient(
      180deg,
      color-mix(in oklch, var(--block-bg) 88%, #0b302a) 0%,
      var(--block-bg) 100%
    );
  }

  .repeat-title {
    margin-right: 0.15rem;
    color: var(--block-ink);
    font-weight: 600;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }

  .repeat-body {
    margin-left: 0.78rem;
    padding: 0.42rem 0.42rem 0.45rem 0.48rem;
    border-left: 5px solid var(--block-accent);
    border-radius: 0 0 0 0.5rem;
    background: rgb(1 9 8 / 0.45);
  }

  /* --------------------------------------------------------- insertion UX */

  .add-zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    width: 100%;
    min-height: 2rem;
    padding: 0.34rem 0.6rem;
    border: 1px dashed transparent;
    border-radius: 0.55rem;
    background: transparent;
    color: var(--color-text-secondary);
    font-family: var(--font-code);
    font-weight: 500;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast),
      min-height var(--transition-fast);
  }

  .add-zone > * {
    pointer-events: none;
  }

  .add-zone:hover {
    border-color: color-mix(in oklch, var(--color-accent) 28%, transparent);
    background: color-mix(in oklch, var(--color-accent) 6%, transparent);
    color: var(--color-accent);
  }

  .add-zone.is-target {
    border-color: color-mix(in oklch, var(--color-accent) 58%, transparent);
    background: color-mix(in oklch, var(--color-accent) 8%, transparent);
    color: var(--color-accent);
  }

  .add-zone.is-over {
    border-color: var(--color-accent);
    background: color-mix(in oklch, var(--color-accent) 14%, transparent);
    color: var(--color-accent);
  }

  .add-inline {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    font-family: var(--font-code);
    font-size: 0.66rem;
    line-height: 1.2;
  }

  .add-zone.is-root:not(.is-empty-root) {
    min-height: 1.85rem;
    margin-top: 0.05rem;
  }

  .add-zone.is-empty-root {
    min-height: 11rem;
    gap: 0.35rem;
    padding: 1.5rem 1rem;
    border-color: color-mix(in oklch, var(--color-accent) 24%, transparent);
    background:
      radial-gradient(ellipse 70% 65% at 50% 42%, rgb(37 138 119 / 0.16), transparent 75%),
      rgb(2 14 12 / 0.28);
    color: var(--color-text-secondary);
  }

  .add-zone.is-empty-root:hover,
  .add-zone.is-empty-root.is-target {
    border-color: var(--color-accent);
    background: color-mix(in oklch, var(--color-accent) 7%, transparent);
    color: var(--color-accent);
  }

  .add-zone.is-empty-nested {
    min-height: 3rem;
    margin: 0.05rem 0;
    border-color: color-mix(in oklch, var(--block-accent, var(--tone-loop-accent)) 48%, transparent);
    background: rgb(1 9 8 / 0.38);
    color: color-mix(in oklch, var(--block-ink, var(--tone-loop-ink)) 82%, transparent);
  }

  .add-zone.is-empty-nested:hover,
  .add-zone.is-empty-nested.is-target {
    border-color: var(--block-accent, var(--tone-loop-accent));
    background: color-mix(in oklch, var(--block-bg, var(--tone-loop-bg)) 70%, transparent);
    color: var(--block-ink, var(--tone-loop-ink));
  }

  .add-zone.is-empty-nested.is-over {
    border-color: var(--block-accent, var(--tone-loop-accent));
    background: color-mix(in oklch, var(--block-accent, var(--tone-loop-accent)) 14%, transparent);
    color: var(--block-ink, var(--tone-loop-ink));
  }

  .add-icon {
    display: inline-grid;
    place-items: center;
    width: 2.8rem;
    height: 2.8rem;
    margin-bottom: 0.2rem;
    border: 1px solid color-mix(in oklch, var(--color-accent) 30%, transparent);
    border-radius: 0.6rem;
    background: var(--color-accent-soft);
    color: var(--color-accent);
    box-shadow:
      0 0 24px -8px rgb(104 245 214 / 0.45),
      inset 0 0 18px rgb(104 245 214 / 0.1);
  }

  .add-main {
    color: var(--color-text);
    font-family: var(--font-code);
    font-size: 0.8rem;
    font-weight: 600;
    letter-spacing: 0.01em;
  }

  .add-sub {
    color: var(--color-text-secondary);
    font-size: 0.78rem;
    font-weight: 400;
  }

  .drop-gap {
    display: flex;
    align-items: center;
    height: 0.46rem;
    padding: 0 0.2rem;
    border-radius: 0.5rem;
    pointer-events: none;
    transition: background-color var(--transition-fast);
  }

  .nested-list > .drop-gap {
    height: 0.38rem;
  }

  /* While dragging, the gaps (which are already part of the layout, so nothing
     jumps around when a drag begins) become active drop targets. */
  .workspace.is-dragging .drop-gap {
    pointer-events: auto;
  }

  .drop-gap-line {
    display: none;
    width: 100%;
    height: 2px;
    border-radius: 999px;
    background: color-mix(in oklch, var(--color-accent) 38%, transparent);
    pointer-events: none;
  }

  .workspace.is-dragging .drop-gap-line {
    display: block;
  }

  .drop-gap.is-over {
    background: color-mix(in oklch, var(--color-accent) 16%, transparent);
  }

  .drop-gap.is-over .drop-gap-line {
    height: 3px;
    background: var(--color-accent);
    box-shadow: 0 0 10px color-mix(in oklch, var(--color-accent) 55%, transparent);
  }

  .insert-marker {
    display: flex;
    align-items: center;
    height: 1.2rem;
    padding-left: 0.4rem;
    border-top: 2px dashed color-mix(in oklch, var(--color-accent) 62%, transparent);
  }

  .insert-marker span {
    transform: translateY(-50%);
    padding: 0.1rem 0.44rem;
    border-radius: 0.32rem;
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    font-family: var(--font-code);
    font-size: 0.6rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    line-height: 1.25;
  }

  /* ------------------------------------------------------------ responsive */

  @media (max-width: 760px) {
    .program-body {
      display: flex;
      flex-direction: column;
    }

    .palette {
      flex-direction: row;
      align-items: center;
      gap: 0.4rem;
      padding: 0.55rem 0.65rem;
      overflow-x: auto;
      overflow-y: hidden;
      border-right: 0;
      border-bottom: 1px solid var(--color-border);
      scrollbar-width: thin;
    }

    .palette-group {
      display: flex;
      flex-direction: row;
      align-items: center;
      flex: none;
    }

    .palette-group-title {
      display: none;
    }

    .palette-items {
      flex-direction: row;
      gap: 0.4rem;
    }

    .palette-item {
      width: auto;
      min-height: 2.3rem;
      padding: 0.28rem 0.5rem 0.28rem 0.34rem;
      white-space: nowrap;
    }

    .palette-label {
      flex-direction: row;
      align-items: center;
      gap: 0.3rem;
    }

    .palette-preview {
      display: none;
    }

    .palette-plus {
      display: none;
    }

    .workspace {
      flex: 1 1 auto;
      min-height: 0;
      padding: 0.7rem 0.65rem 0.9rem;
    }

    .repeat-body {
      margin-left: 0.4rem;
      padding: 0.35rem 0.25rem 0.38rem 0.32rem;
      border-left-width: 4px;
    }

    .block-actions {
      opacity: 0.9;
    }

    .icon-btn {
      width: 1.65rem;
      height: 1.65rem;
    }

    .add-zone.is-empty-root {
      min-height: 8.5rem;
    }
  }

  @media (max-width: 480px) {
    .card-header {
      padding: 0.6rem 0.75rem;
    }

    .card-subtitle {
      display: none;
    }

    .block {
      font-size: 0.7rem;
    }

    .drag-handle {
      width: 0.95rem;
    }
  }
</style>
