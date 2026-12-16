import type { Block, CompareOp, Condition, Grid, Operand, Slot } from './engine';

export interface Preset {
  id: string;
  label: string;
  description: string;
  /** True for the manual example: the grid is ready but the program is empty. */
  manual?: boolean;
  /** Optional step limit override; Infinity lets the endless dance example run until stopped. */
  stepLimit?: number;
  build: () => { grid: Grid; program: Block[] };
}

function makeGrid(cells: number[][], starCells: Array<[number, number]> = []): Grid {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const stars = Array.from({ length: rows }, () => Array.from({ length: cols }, () => false));

  for (const [row, col] of starCells) {
    if (stars[row] && col >= 0 && col < cols) stars[row][col] = true;
  }

  return {
    cols,
    rows,
    cells: cells.map((row) => [...row]),
    stars,
  };
}

function zeros(count: number): number[] {
  return Array.from({ length: count }, () => 0);
}

function createActions(prefix: string) {
  let counter = 0;
  const next = () => `${prefix}${(counter += 1)}`;

  return {
    forward: (): Block => ({ id: next(), type: 'forward' }),
    left: (): Block => ({ id: next(), type: 'left' }),
    right: (): Block => ({ id: next(), type: 'right' }),
    readA: (): Block => ({ id: next(), type: 'read_a' }),
    set: (target: Slot, value: number): Block => ({
      id: next(),
      type: 'compute',
      target,
      op: 'set',
      left: target,
      right: { kind: 'number', value },
    }),
    add: (target: Slot, left: Slot, right: Operand): Block => ({
      id: next(),
      type: 'compute',
      target,
      op: '+',
      left,
      right,
    }),
    loop: (condition: Condition, body: Block[]): Block => ({
      id: next(),
      type: 'repeat_until',
      condition,
      body,
    }),
  };
}

function cond(left: Slot, op: CompareOp, value: number): Condition {
  return { left, op, right: { kind: 'number', value } };
}

function slot(name: Slot): Operand {
  return { kind: 'slot', slot: name };
}

function repeat(count: number, make: () => Block): Block[] {
  return Array.from({ length: count }, make);
}

type SumStep = 'F' | 'L' | 'R' | 'A';

/** Builds an unrolled traversal that reads each visited cell and adds it to B. */
function sumProgram(prefix: string, steps: SumStep[]): Block[] {
  const actions = createActions(prefix);
  const program: Block[] = [actions.set('B', 0)];

  for (const step of steps) {
    if (step === 'F') program.push(actions.forward());
    else if (step === 'L') program.push(actions.left());
    else if (step === 'R') program.push(actions.right());
    else {
      program.push(actions.readA());
      program.push(actions.add('B', 'B', slot('A')));
    }
  }

  return program;
}

const PERIMETER_STEPS: SumStep[] = [
  'A',
  'F', 'A', 'F', 'A', 'F', 'A',
  'R', 'F', 'A',
  'F', 'A',
  'R', 'F', 'A', 'F', 'A', 'F', 'A',
  'R', 'F', 'A',
];

const FULL_GRID_STEPS: SumStep[] = [
  'A',
  'F', 'A', 'F', 'A', 'F', 'A',
  'R', 'F', 'R', 'A', 'F', 'A', 'F', 'A', 'F', 'A',
  'L', 'F', 'L', 'A', 'F', 'A', 'F', 'A', 'F', 'A',
];

export const PRESETS: Preset[] = [
  {
    id: 'due-monete',
    label: 'Raccogli 2 monete',
    manual: true,
    description:
      'Due monete sono sulla griglia dritta: componi tu il programma per raccoglierle entrambe.',
    build: () => ({
      grid: makeGrid([zeros(5)], [[0, 2], [0, 4]]),
      program: [],
    }),
  },
  {
    id: 'danza',
    label: 'Fai ballare il robot',
    stepLimit: Number.POSITIVE_INFINITY,
    description:
      'Due passi per arrivare al centro, poi il robot ripete all’infinito due piroette e un passo avanti e indietro. Premi Pausa o Azzera per fermarlo.',
    build: () => {
      const actions = createActions('danza-');
      const start = [actions.forward(), actions.forward()];
      const body = [
        ...repeat(8, actions.right),
        actions.forward(),
        actions.right(),
        actions.right(),
        actions.forward(),
        actions.right(),
        actions.right(),
      ];

      return {
        grid: makeGrid([zeros(5)]),
        program: [...start, actions.loop(cond('A', '=', 0), body)],
      };
    },
  },
  {
    id: 'moneta-fondo',
    label: 'Moneta in fondo',
    description:
      'C’è una moneta in fondo a una griglia dritta: il robot deve raggiungerla e raccoglierla.',
    build: () => {
      const actions = createActions('fondo-');
      return {
        grid: makeGrid([zeros(6)], [[0, 5]]),
        program: repeat(5, actions.forward),
      };
    },
  },
  {
    id: 'angoli',
    label: 'Monete negli angoli',
    description:
      'Quattro monete, una per ogni angolo: il robot raccoglie subito quella di partenza e poi raggiunge le altre tre.',
    build: () => {
      const actions = createActions('angoli-');
      return {
        grid: makeGrid(
          [zeros(5), zeros(5), zeros(5), zeros(5)],
          [[0, 0], [0, 4], [3, 4], [3, 0]],
        ),
        program: [
          ...repeat(4, actions.forward),
          actions.right(),
          ...repeat(3, actions.forward),
          actions.right(),
          ...repeat(4, actions.forward),
        ],
      };
    },
  },
  {
    id: 'somma-riga',
    label: 'Somma in riga',
    description:
      'Il robot somma tutti i numeri della griglia dritta in B e si ferma quando legge il bordo −1.',
    build: () => {
      const actions = createActions('riga-');
      return {
        grid: makeGrid([[3, 1, 4, 1, 5, 9]]),
        program: [
          actions.set('B', 0),
          actions.readA(),
          actions.loop(cond('A', '!=', -1), [
            actions.add('B', 'B', slot('A')),
            actions.forward(),
            actions.readA(),
          ]),
        ],
      };
    },
  },
  {
    id: 'somma-perimetro',
    label: 'Somma sul perimetro',
    description:
      'Il robot percorre il perimetro della griglia e somma in B solo le celle esterne.',
    build: () => ({
      grid: makeGrid([
        [1, 2, 3, 4],
        [5, 0, 0, 6],
        [7, 8, 9, 10],
      ]),
      program: sumProgram('perim-', PERIMETER_STEPS),
    }),
  },
  {
    id: 'tutte-monete',
    label: 'Tutte le monete',
    description:
      'Il robot percorre la griglia a serpentina e raccoglie tutte le monete.',
    build: () => {
      const actions = createActions('monete-');
      return {
        grid: makeGrid(
          [zeros(4), zeros(4), zeros(4)],
          [[0, 1], [0, 3], [1, 0], [1, 2], [2, 1], [2, 3]],
        ),
        program: [
          ...repeat(3, actions.forward),
          actions.right(),
          actions.forward(),
          actions.right(),
          ...repeat(3, actions.forward),
          actions.left(),
          actions.forward(),
          actions.left(),
          ...repeat(3, actions.forward),
        ],
      };
    },
  },
  {
    id: 'somma-totale',
    label: 'Somma totale',
    description:
      'Il robot visita ogni cella della griglia e somma tutti i numeri in B.',
    build: () => ({
      grid: makeGrid([
        [2, 5, 1, 4],
        [3, 0, 6, 2],
        [7, 1, 2, 5],
      ]),
      program: sumProgram('totale-', FULL_GRID_STEPS),
    }),
  },
];

export const DEFAULT_PRESET_ID = 'due-monete';

export function getPreset(id: string): Preset {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS.find((preset) => preset.id === DEFAULT_PRESET_ID)!;
}
