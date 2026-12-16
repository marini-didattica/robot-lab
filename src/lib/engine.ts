/**
 * Pure interpreter for Robot Lab.
 *
 * The robot lives on a grid of integer cells with two memory slots (A and B).
 * `runProgram` is a generator: it yields one event for every action and for
 * every loop-condition check, so the UI can animate the execution one step at
 * a time, pause it, or let the student advance it manually.
 */

export type Slot = 'A' | 'B';

/** 0 = east, 1 = south, 2 = west, 3 = north. */
export type Direction = 0 | 1 | 2 | 3;

export type CompareOp = '=' | '!=' | '<' | '<=' | '>' | '>=';
export type ComputeOp = 'set' | '+' | '-' | '*';

export type Operand =
  | { kind: 'number'; value: number }
  | { kind: 'slot'; slot: Slot };

export interface Condition {
  left: Slot;
  op: CompareOp;
  right: Operand;
}

export interface ForwardBlock {
  id: string;
  type: 'forward';
}

export interface LeftBlock {
  id: string;
  type: 'left';
}

export interface RightBlock {
  id: string;
  type: 'right';
}

export interface ReadABlock {
  id: string;
  type: 'read_a';
}

export interface ReadBBlock {
  id: string;
  type: 'read_b';
}

export interface ComputeBlock {
  id: string;
  type: 'compute';
  target: Slot;
  op: ComputeOp;
  /** Left operand, ignored when `op === 'set'`. */
  left: Slot;
  right: Operand;
}

/**
 * While-style loop. The legacy `repeat_until` type name is kept for the block
 * tree helpers, but its semantics are pre-test `while (condition) { body }`:
 * the body runs while the condition is true and is skipped when it is false.
 */
export interface RepeatBlock {
  id: string;
  type: 'repeat_until';
  condition: Condition;
  body: Block[];
}

export type SimpleBlock = ForwardBlock | LeftBlock | RightBlock | ReadABlock | ReadBBlock | ComputeBlock;
export type Block = SimpleBlock | RepeatBlock;

export interface Grid {
  cols: number;
  rows: number;
  /** `cells[row][col]`, integers. */
  cells: number[][];
  /** `stars[row][col]`, true where an uncollected coin sits. */
  stars: boolean[][];
}

export interface RobotState {
  row: number;
  col: number;
  dir: Direction;
}

export interface Memory {
  A: number;
  B: number;
}

export interface MachineState {
  robot: RobotState;
  memory: Memory;
  /** Keys (`"row,col"`) of coins picked up during the current run. */
  collectedStars: string[];
}

export type StepStatus = 'running' | 'done' | 'error';
export type StepKind = 'action' | 'check' | 'done' | 'error';
export type ErrorReason = 'out_of_bounds' | 'step_limit' | 'overflow';

export interface ExecutionEvent {
  /** State *after* the action (unchanged for checks and errors). */
  state: MachineState;
  blockId: string | null;
  kind: StepKind;
  status: StepStatus;
  message: string;
  /** Slot whose value changed in this step, for the bubble animation. */
  memoryPulse?: Slot | null;
  /** True when this move picked up a coin from the destination cell. */
  starPicked?: boolean;
  errorReason?: ErrorReason;
}

export const MIN_GRID_COLS = 2;
export const MIN_GRID_ROWS = 1;
export const MAX_GRID_SIZE = 8;
export const DEFAULT_STEP_LIMIT = 600;
export const MAX_NUMBER = 999_999;
/** Value of the one-cell sentinel ring drawn around the editable grid. */
export const BORDER_VALUE = -1;

export const SLOTS: readonly Slot[] = ['A', 'B'];

export const DIRECTIONS = [
  { key: 'est', dr: 0, dc: 1, arrow: '→', label: 'verso destra' },
  { key: 'sud', dr: 1, dc: 0, arrow: '↓', label: 'verso il basso' },
  { key: 'ovest', dr: 0, dc: -1, arrow: '←', label: 'verso sinistra' },
  { key: 'nord', dr: -1, dc: 0, arrow: '↑', label: 'verso l’alto' },
] as const;

export const COMPARE_OPS: readonly { value: CompareOp; label: string }[] = [
  { value: '=', label: '=' },
  { value: '!=', label: '≠' },
  { value: '<', label: '<' },
  { value: '<=', label: '≤' },
  { value: '>', label: '>' },
  { value: '>=', label: '≥' },
];

export const COMPUTE_OPS: readonly { value: ComputeOp; label: string }[] = [
  { value: 'set', label: '=' },
  { value: '+', label: '+' },
  { value: '-', label: '−' },
  { value: '*', label: '×' },
];

const COMPARE_LABEL: Record<CompareOp, string> = {
  '=': '=',
  '!=': '≠',
  '<': '<',
  '<=': '≤',
  '>': '>',
  '>=': '≥',
};

const COMPUTE_LABEL: Record<ComputeOp, string> = {
  set: '=',
  '+': '+',
  '-': '−',
  '*': '×',
};

export function isSlot(value: unknown): value is Slot {
  return value === 'A' || value === 'B';
}

export function clampNumber(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_NUMBER, Math.max(-MAX_NUMBER, Math.trunc(value)));
}

/** Formats an integer using a real minus sign for negative values. */
export function formatNumber(value: number): string {
  return value < 0 ? `−${Math.abs(value)}` : String(value);
}

export function formatOperand(operand: Operand): string {
  return operand.kind === 'slot' ? operand.slot : formatNumber(operand.value);
}

export function formatCondition(condition: Condition): string {
  return `${condition.left} ${COMPARE_LABEL[condition.op]} ${formatOperand(condition.right)}`;
}

export function formatCompute(block: ComputeBlock): string {
  if (block.op === 'set') return `${block.target} = ${formatOperand(block.right)}`;
  return `${block.target} = ${block.left} ${COMPUTE_LABEL[block.op]} ${formatOperand(block.right)}`;
}

export function createEmptyGrid(cols: number, rows: number, fill = 0): Grid {
  return {
    cols,
    rows,
    cells: Array.from({ length: rows }, () => Array.from({ length: cols }, () => fill)),
    stars: Array.from({ length: rows }, () => Array.from({ length: cols }, () => false)),
  };
}

export function cloneGrid(grid: Grid): Grid {
  return {
    cols: grid.cols,
    rows: grid.rows,
    cells: grid.cells.map((row) => [...row]),
    stars: grid.stars.map((row) => [...row]),
  };
}

/** Resizes a grid, preserving values and coins in the overlapping top-left area. */
export function resizeGrid(grid: Grid, cols: number, rows: number): Grid {
  const nextCols = Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_COLS, Math.trunc(cols)));
  const nextRows = Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_ROWS, Math.trunc(rows)));
  return {
    cols: nextCols,
    rows: nextRows,
    cells: Array.from({ length: nextRows }, (_, r) =>
      Array.from({ length: nextCols }, (_, c) => grid.cells[r]?.[c] ?? 0),
    ),
    stars: Array.from({ length: nextRows }, (_, r) =>
      Array.from({ length: nextCols }, (_, c) => grid.stars[r]?.[c] ?? false),
    ),
  };
}

/** Stable key for a coin position inside the editable grid. */
export function starKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function hasStarAt(grid: Grid, row: number, col: number): boolean {
  return row >= 0 && row < grid.rows && col >= 0 && col < grid.cols && grid.stars[row]?.[col] === true;
}

export function countStars(grid: Grid): number {
  let count = 0;
  for (const row of grid.stars) {
    for (const hasStar of row) {
      if (hasStar) count += 1;
    }
  }
  return count;
}

/** True when a robot position lies on the one-cell -1 perimeter. */
export function isBorderCell(grid: Grid, row: number, col: number): boolean {
  return row === -1 || row === grid.rows || col === -1 || col === grid.cols;
}

/**
 * Reads a cell on the board. Valid positions range from -1 to rows/cols on
 * each axis: the outer ring always holds BORDER_VALUE (-1).
 */
export function cellValueAt(grid: Grid, row: number, col: number): number {
  return isBorderCell(grid, row, col) ? BORDER_VALUE : grid.cells[row][col];
}

export function createInitialState(): MachineState {
  return {
    robot: { row: 0, col: 0, dir: 0 },
    memory: { A: 0, B: 0 },
    collectedStars: [],
  };
}

function snapshot(state: MachineState): MachineState {
  return {
    robot: { ...state.robot },
    memory: { ...state.memory },
    collectedStars: [...state.collectedStars],
  };
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

export function operandValue(operand: Operand, memory: Memory): number {
  return operand.kind === 'slot' ? memory[operand.slot] : operand.value;
}

export function evaluateCondition(condition: Condition, memory: Memory): boolean {
  const left = memory[condition.left];
  const right = operandValue(condition.right, memory);
  switch (condition.op) {
    case '=':
      return left === right;
    case '!=':
      return left !== right;
    case '<':
      return left < right;
    case '<=':
      return left <= right;
    case '>':
      return left > right;
    case '>=':
      return left >= right;
  }
}

/**
 * Computes the value assigned by a `compute` block, or `null` when the result
 * cannot be represented safely as an integer.
 */
export function evaluateCompute(block: ComputeBlock, memory: Memory): number | null {
  const right = operandValue(block.right, memory);
  let result: number;
  switch (block.op) {
    case 'set':
      result = right;
      break;
    case '+':
      result = memory[block.left] + right;
      break;
    case '-':
      result = memory[block.left] - right;
      break;
    case '*':
      result = memory[block.left] * right;
      break;
  }
  if (!Number.isSafeInteger(result)) return null;
  return normalizeZero(result);
}

function checkMessage(condition: Condition, memory: Memory, conditionMet: boolean): string {
  const values: string[] = [`${condition.left} = ${formatNumber(memory[condition.left])}`];
  if (condition.right.kind === 'slot' && condition.right.slot !== condition.left) {
    values.push(`${condition.right.slot} = ${formatNumber(memory[condition.right.slot])}`);
  }
  const verdict = conditionMet ? 'Sì' : 'No';
  const consequence = conditionMet ? 'eseguo i blocchi.' : 'esco dal ciclo.';
  return `Ripeti mentre ${formatCondition(condition)}? ${verdict} (${values.join(', ')}): ${consequence}`;
}

interface ExecContext {
  grid: Grid;
  halted: boolean;
}

function applySimple(
  block: SimpleBlock,
  state: MachineState,
  grid: Grid,
): ExecutionEvent {
  switch (block.type) {
    case 'forward': {
      const move = DIRECTIONS[state.robot.dir];
      const row = state.robot.row + move.dr;
      const col = state.robot.col + move.dc;
      if (row < -1 || row > grid.rows || col < -1 || col > grid.cols) {
        return {
          state: snapshot(state),
          blockId: block.id,
          kind: 'error',
          status: 'error',
          errorReason: 'out_of_bounds',
          message: 'Avanti: il robot uscirebbe dalla griglia. Programma interrotto.',
        };
      }
      state.robot.row = row;
      state.robot.col = col;
      const onBorder = isBorderCell(grid, row, col);
      const key = starKey(row, col);
      const pickedStar = hasStarAt(grid, row, col) && !state.collectedStars.includes(key);
      if (pickedStar) state.collectedStars.push(key);

      let message = `Avanti: il robot si sposta in riga ${row + 1}, colonna ${col + 1}.`;
      if (onBorder) {
        message = `Avanti: il robot raggiunge il bordo ${formatNumber(BORDER_VALUE)}.`;
      } else if (pickedStar) {
        message = `Avanti: il robot si sposta in riga ${row + 1}, colonna ${col + 1} e raccoglie una moneta!`;
      }

      return {
        state: snapshot(state),
        blockId: block.id,
        kind: 'action',
        status: 'running',
        message,
        starPicked: pickedStar || undefined,
      };
    }

    case 'left': {
      state.robot.dir = ((state.robot.dir + 3) % 4) as Direction;
      return {
        state: snapshot(state),
        blockId: block.id,
        kind: 'action',
        status: 'running',
        message: `Gira a sinistra: ora guarda ${DIRECTIONS[state.robot.dir].label}.`,
      };
    }

    case 'right': {
      state.robot.dir = ((state.robot.dir + 1) % 4) as Direction;
      return {
        state: snapshot(state),
        blockId: block.id,
        kind: 'action',
        status: 'running',
        message: `Gira a destra: ora guarda ${DIRECTIONS[state.robot.dir].label}.`,
      };
    }

    case 'read_a':
    case 'read_b': {
      const slot: Slot = block.type === 'read_a' ? 'A' : 'B';
      const value = cellValueAt(grid, state.robot.row, state.robot.col);
      state.memory[slot] = value;
      return {
        state: snapshot(state),
        blockId: block.id,
        kind: 'action',
        status: 'running',
        memoryPulse: slot,
        message: `Leggi in ${slot}: il numero nella cella è ${formatNumber(value)} → ${slot} = ${formatNumber(value)}.`,
      };
    }

    case 'compute': {
      const expression = formatCompute(block);
      const result = evaluateCompute(block, state.memory);
      if (result === null) {
        return {
          state: snapshot(state),
          blockId: block.id,
          kind: 'error',
          status: 'error',
          errorReason: 'overflow',
          message: 'Il numero in memoria è diventato troppo grande. Programma interrotto.',
        };
      }
      state.memory[block.target] = result;
      const message =
        block.op === 'set'
          ? `Calcola: ${expression} → ${block.target} diventa ${formatNumber(result)}.`
          : `Calcola: ${expression} → ${block.target} = ${formatNumber(result)}.`;
      return {
        state: snapshot(state),
        blockId: block.id,
        kind: 'action',
        status: 'running',
        memoryPulse: block.target,
        message,
      };
    }
  }
}

function* execBlocks(
  blocks: Block[],
  state: MachineState,
  context: ExecContext,
): Generator<ExecutionEvent, void, void> {
  for (const block of blocks) {
    if (context.halted) return;

    if (block.type === 'repeat_until') {
      while (true) {
        const conditionMet = evaluateCondition(block.condition, state.memory);
        yield {
          state: snapshot(state),
          blockId: block.id,
          kind: 'check',
          status: 'running',
          message: checkMessage(block.condition, state.memory, conditionMet),
        };
        if (!conditionMet) break;
        yield* execBlocks(block.body, state, context);
        if (context.halted) return;
      }
    } else {
      const event = applySimple(block, state, context.grid);
      if (event.status === 'error') context.halted = true;
      yield event;
    }
  }
}

export interface RunOptions {
  stepLimit?: number;
}

/**
 * Executes a block program on a grid, yielding one event per action/check and
 * a final `done` or `error` event.
 */
export function* runProgram(
  program: Block[],
  grid: Grid,
  options: RunOptions = {},
): Generator<ExecutionEvent, void, void> {
  const limit = options.stepLimit ?? DEFAULT_STEP_LIMIT;
  const state = createInitialState();
  // The robot starts on the top-left editable cell and collects a coin there immediately.
  if (hasStarAt(grid, 0, 0)) state.collectedStars.push(starKey(0, 0));
  const context: ExecContext = { grid, halted: false };
  let steps = 0;

  for (const event of execBlocks(program, state, context)) {
    steps += 1;
    if (steps > limit) {
      yield {
        state: snapshot(state),
        blockId: event.blockId,
        kind: 'error',
        status: 'error',
        errorReason: 'step_limit',
        message: `Troppe azioni (${limit}): forse c’è un ciclo che non finisce mai. Programma interrotto.`,
      };
      return;
    }
    yield event;
    if (event.status === 'error') return;
  }

  const totalStars = countStars(grid);
  const starSummary =
    totalStars > 0
      ? ` Monete raccolte: ${state.collectedStars.length}/${totalStars}.`
      : '';

  yield {
    state: snapshot(state),
    blockId: null,
    kind: 'done',
    status: 'done',
    message: `Programma terminato. Memoria finale: A = ${formatNumber(state.memory.A)}, B = ${formatNumber(state.memory.B)}.${starSummary}`,
  };
}

/** Number of steps yielded before the final `done` event. */
export function countExecutionSteps(program: Block[], grid: Grid, options: RunOptions = {}): number {
  let count = 0;
  for (const event of runProgram(program, grid, options)) {
    if (event.kind === 'done') break;
    count += 1;
  }
  return count;
}
