import type { Block, Grid } from './engine';

export interface Preset {
  id: string;
  label: string;
  shortLabel?: string;
  description: string;
  build: () => { grid: Grid; program: Block[] };
}

/** Deterministic ids keep server-rendered and hydrated markup identical. */
function makeIds(prefix: string): () => string {
  let counter = 0;
  return () => `${prefix}${(counter += 1)}`;
}

function gridFrom(rows: number[][]): Grid {
  return {
    cols: rows[0]?.length ?? 0,
    rows: rows.length,
    cells: rows.map((row) => [...row]),
  };
}

export const PRESETS: Preset[] = [
  {
    id: 'blank',
    label: 'Da zero',
    description: 'Griglia 5 × 4 con tutte celle a 0 e programma vuoto: costruisci tutto tu.',
    build: () => ({
      grid: gridFrom([
        [0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0],
      ]),
      program: [],
    }),
  },
  {
    id: 'somma',
    label: 'Somma fino a zero',
    description:
      'Il robot legge i numeri della prima riga, li somma in B e si ferma quando incontra lo 0.',
    build: () => {
      const id = makeIds('somma-');
      return {
        grid: gridFrom([
          [2, 5, 3, 0, 1, 4],
          [1, 0, 4, 2, 3, 2],
          [7, 2, 1, 0, 5, 3],
          [0, 3, 6, 1, 2, 0],
        ]),
        program: [
          {
            id: id(),
            type: 'compute',
            target: 'B',
            op: 'set',
            left: 'B',
            right: { kind: 'number', value: 0 },
          },
          { id: id(), type: 'read_a' },
          {
            id: id(),
            type: 'repeat_until',
            condition: { left: 'A', op: '!=', right: { kind: 'number', value: 0 } },
            body: [
              {
                id: id(),
                type: 'compute',
                target: 'B',
                op: '+',
                left: 'B',
                right: { kind: 'slot', slot: 'A' },
              },
              { id: id(), type: 'forward' },
              { id: id(), type: 'read_a' },
            ],
          },
        ],
      };
    },
  },
  {
    id: 'conta',
    label: 'Conto alla rovescia',
    description:
      'A parte da 4 e diminuisce di 1 a ogni passo: il robot avanza finché A non arriva a 0.',
    build: () => {
      const id = makeIds('conta-');
      return {
        grid: gridFrom([
          [4, 8, 1, 6, 3, 9],
          [2, 0, 5, 7, 1, 4],
          [9, 3, 2, 8, 6, 0],
          [1, 4, 7, 2, 5, 8],
        ]),
        program: [
          {
            id: id(),
            type: 'compute',
            target: 'A',
            op: 'set',
            left: 'A',
            right: { kind: 'number', value: 4 },
          },
          {
            id: id(),
            type: 'repeat_until',
            condition: { left: 'A', op: '!=', right: { kind: 'number', value: 0 } },
            body: [
              { id: id(), type: 'forward' },
              {
                id: id(),
                type: 'compute',
                target: 'A',
                op: '-',
                left: 'A',
                right: { kind: 'number', value: 1 },
              },
            ],
          },
        ],
      };
    },
  },
  {
    id: 'bordo',
    label: 'Fino al bordo',
    description:
      'Il robot legge la cella e avanza mentre A non è −1; si ferma sul bordo −1 della griglia.',
    build: () => {
      const id = makeIds('bordo-');
      return {
        grid: gridFrom([
          [4, 7, 2, 9, 5, 3],
          [1, 8, 6, 2, 7, 4],
          [3, 5, 9, 1, 4, 8],
          [6, 2, 4, 7, 0, 5],
        ]),
        program: [
          { id: id(), type: 'read_a' },
          {
            id: id(),
            type: 'repeat_until',
            condition: { left: 'A', op: '!=', right: { kind: 'number', value: -1 } },
            body: [{ id: id(), type: 'forward' }, { id: id(), type: 'read_a' }],
          },
        ],
      };
    },
  },
  {
    id: 'percorso',
    label: 'Percorso a L',
    description:
      'Un contatore in A fa avanzare il robot di 3 celle; poi gira a destra e usa B per avanzare di altre 2.',
    build: () => {
      const id = makeIds('percorso-');
      return {
        grid: gridFrom([
          [3, 1, 4, 1, 5, 9],
          [2, 6, 5, 3, 5, 8],
          [5, 9, 7, 9, 3, 2],
          [8, 4, 6, 2, 6, 4],
        ]),
        program: [
          {
            id: id(),
            type: 'compute',
            target: 'A',
            op: 'set',
            left: 'A',
            right: { kind: 'number', value: 3 },
          },
          {
            id: id(),
            type: 'repeat_until',
            condition: { left: 'A', op: '!=', right: { kind: 'number', value: 0 } },
            body: [
              { id: id(), type: 'forward' },
              {
                id: id(),
                type: 'compute',
                target: 'A',
                op: '-',
                left: 'A',
                right: { kind: 'number', value: 1 },
              },
            ],
          },
          { id: id(), type: 'right' },
          {
            id: id(),
            type: 'compute',
            target: 'B',
            op: 'set',
            left: 'B',
            right: { kind: 'number', value: 2 },
          },
          {
            id: id(),
            type: 'repeat_until',
            condition: { left: 'B', op: '!=', right: { kind: 'number', value: 0 } },
            body: [
              { id: id(), type: 'forward' },
              {
                id: id(),
                type: 'compute',
                target: 'B',
                op: '-',
                left: 'B',
                right: { kind: 'number', value: 1 },
              },
            ],
          },
        ],
      };
    },
  },
];

export const DEFAULT_PRESET_ID = 'somma';

export function getPreset(id: string): Preset {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS.find((preset) => preset.id === DEFAULT_PRESET_ID)!;
}
