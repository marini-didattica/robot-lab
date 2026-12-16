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
    sub: (target: Slot, left: Slot, right: Operand): Block => ({
      id: next(),
      type: 'compute',
      target,
      op: '-',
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

/** `Ripeti mentre A ≠ −1 { ... }` — the border-sentinel loop used by the examples. */
function whileNotBorder(actions: ReturnType<typeof createActions>, body: Block[]): Block {
  return actions.loop(cond('A', '!=', -1), body);
}

/** Steps one cell in the current direction and reads the new cell into A. */
function stepAndRead(actions: ReturnType<typeof createActions>): Block[] {
  return [actions.forward(), actions.readA()];
}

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
      'Due passi per arrivare al centro, poi il robot ripete all’infinito due piroette da 360°, passi avanti e giri da 180°. Premi Pausa o Azzera per fermarlo.',
    build: () => {
      const actions = createActions('danza-');
      const start = [actions.forward(), actions.forward()];
      const body = [
        ...repeat(4, actions.right), // giro di 360°
        actions.forward(),
        actions.right(),
        actions.right(), // giro di 180°
        actions.forward(),
        ...repeat(4, actions.right), // giro di 360°
        actions.forward(),
        actions.right(),
        actions.right(), // giro di 180°
        actions.forward(),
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
      'C’è una moneta in fondo a una griglia dritta: il robot avanza finché non legge il bordo −1 e la raccoglie.',
    build: () => {
      const actions = createActions('fondo-');
      return {
        grid: makeGrid([zeros(6)], [[0, 5]]),
        program: [
          actions.readA(),
          whileNotBorder(actions, stepAndRead(actions)),
        ],
      };
    },
  },
  {
    id: 'angoli',
    label: 'Monete negli angoli',
    description:
      'Quattro monete, una per ogni angolo: il robot raccoglie subito quella di partenza, poi raggiunge gli altri angoli leggendo il bordo −1. Funziona con qualsiasi dimensione della griglia.',
    build: () => {
      const actions = createActions('angoli-');
      return {
        grid: makeGrid(
          [zeros(5), zeros(5), zeros(5), zeros(5)],
          [[0, 0], [0, 4], [3, 4], [3, 0]],
        ),
        program: [
          actions.readA(),
          // Riga in alto, fino al bordo destro.
          whileNotBorder(actions, stepAndRead(actions)),
          actions.right(),
          actions.right(),
          actions.forward(),
          actions.left(),
          actions.set('A', 0),
          // Colonna di destra, fino al bordo in basso.
          whileNotBorder(actions, stepAndRead(actions)),
          actions.right(),
          actions.right(),
          actions.forward(),
          actions.left(),
          actions.set('A', 0),
          // Riga in basso, fino al bordo sinistro.
          whileNotBorder(actions, stepAndRead(actions)),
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
          whileNotBorder(actions, [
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
      'Il robot percorre il perimetro della griglia leggendo il bordo −1 e somma in B solo le celle esterne. Funziona con qualsiasi dimensione.',
    build: () => {
      const actions = createActions('perim-');
      const sumStep = [
        actions.add('B', 'B', slot('A')),
        actions.forward(),
        actions.readA(),
      ];
      return {
        grid: makeGrid([
          [1, 2, 3, 4],
          [5, 0, 0, 6],
          [7, 8, 9, 10],
        ]),
        program: [
          actions.set('B', 0),
          actions.readA(),
          // Riga superiore.
          whileNotBorder(actions, [...sumStep]),
          // Torna sull'ultima cella della riga e scende nella riga successiva.
          actions.right(),
          actions.right(),
          actions.forward(),
          actions.left(),
          actions.forward(),
          actions.readA(),
          // Se esiste una seconda riga (A ≠ −1), somma gli altri tre lati.
          whileNotBorder(actions, [
            // Colonna destra, escluso l'angolo in alto a destra.
            whileNotBorder(actions, [...sumStep]),
            actions.right(),
            actions.right(),
            actions.forward(),
            actions.left(),
            actions.forward(),
            actions.readA(),
            // Riga inferiore, escluso l'angolo in basso a destra.
            whileNotBorder(actions, [...sumStep]),
            actions.right(),
            actions.right(),
            actions.forward(),
            actions.left(),
            actions.forward(),
            actions.readA(),
            // Colonna sinistra: include di nuovo l'angolo in alto a sinistra.
            whileNotBorder(actions, [...sumStep]),
            actions.right(),
            actions.right(),
            actions.forward(),
            actions.readA(),
            // Toglie il doppione dell'angolo in alto a sinistra.
            actions.sub('B', 'B', slot('A')),
            actions.set('A', -1),
          ]),
        ],
      };
    },
  },
  {
    id: 'tutte-monete',
    label: 'Tutte le monete',
    description:
      'Il robot visita tutte le colonne della griglia leggendo il bordo −1 e raccoglie ogni moneta. Funziona con qualsiasi dimensione.',
    build: () => {
      const actions = createActions('monete-');
      return {
        grid: makeGrid(
          [zeros(4), zeros(4), zeros(4)],
          [[0, 1], [0, 3], [1, 0], [1, 2], [2, 1], [2, 3]],
        ),
        program: [
          actions.right(),
          actions.readA(),
          whileNotBorder(actions, [
            // Scende lungo la colonna fino al bordo in basso.
            whileNotBorder(actions, stepAndRead(actions)),
            actions.right(),
            actions.right(),
            actions.set('A', 0),
            // Risale fino al bordo in alto.
            whileNotBorder(actions, stepAndRead(actions)),
            actions.right(),
            actions.right(),
            actions.forward(),
            actions.left(),
            actions.forward(),
            actions.right(),
            actions.readA(),
          ]),
        ],
      };
    },
  },
  {
    id: 'somma-totale',
    label: 'Somma totale',
    description:
      'Il robot visita ogni colonna della griglia leggendo il bordo −1 e somma tutti i numeri in B. Funziona con qualsiasi dimensione.',
    build: () => {
      const actions = createActions('totale-');
      return {
        grid: makeGrid([
          [2, 5, 1, 4],
          [3, 0, 6, 2],
          [7, 1, 2, 5],
        ]),
        program: [
          actions.set('B', 0),
          actions.right(),
          actions.readA(),
          whileNotBorder(actions, [
            // Somma la colonna dall'alto verso il basso.
            whileNotBorder(actions, [
              actions.add('B', 'B', slot('A')),
              actions.forward(),
              actions.readA(),
            ]),
            actions.right(),
            actions.right(),
            actions.set('A', 0),
            // Torna in cima alla colonna.
            whileNotBorder(actions, stepAndRead(actions)),
            actions.right(),
            actions.right(),
            actions.forward(),
            actions.left(),
            actions.forward(),
            actions.right(),
            actions.readA(),
          ]),
        ],
      };
    },
  },
];

export const DEFAULT_PRESET_ID = 'due-monete';

export function getPreset(id: string): Preset {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS.find((preset) => preset.id === DEFAULT_PRESET_ID)!;
}
