import { describe, expect, test } from 'bun:test';
import {
  createEmptyGrid,
  evaluateCondition,
  evaluateCompute,
  formatCompute,
  formatCondition,
  resizeGrid,
  runProgram,
  starKey,
  type Block,
  type ComputeBlock,
  type ExecutionEvent,
  type Grid,
} from './engine';
import { getPreset } from './presets';

function run(program: Block[], grid: Grid, stepLimit?: number): ExecutionEvent[] {
  return [...runProgram(program, grid, stepLimit === undefined ? {} : { stepLimit })];
}

function last(events: ExecutionEvent[]): ExecutionEvent {
  return events[events.length - 1];
}

const block = (id: string, type: Block['type']): Block => ({ id, type }) as Block;

describe('grid helpers', () => {
  test('creates empty grids, supports one-row boards and resizes preserving values and coins', () => {
    const grid = createEmptyGrid(3, 2, 7);
    expect(grid.cells).toEqual([
      [7, 7, 7],
      [7, 7, 7],
    ]);
    expect(grid.stars).toEqual([
      [false, false, false],
      [false, false, false],
    ]);

    grid.cells[0][0] = 4;
    grid.cells[1][2] = 9;
    grid.stars[0][0] = true;
    grid.stars[1][2] = true;

    const smaller = resizeGrid(grid, 2, 1);
    expect(smaller).toEqual({
      cols: 2,
      rows: 1,
      cells: [[4, 7]],
      stars: [[true, false]],
    });

    const bigger = resizeGrid(grid, 5, 3);
    expect(bigger.cols).toBe(5);
    expect(bigger.rows).toBe(3);
    expect(bigger.cells[0]).toEqual([4, 7, 7, 0, 0]);
    expect(bigger.cells[1]).toEqual([7, 7, 9, 0, 0]);
    expect(bigger.cells[2]).toEqual([0, 0, 0, 0, 0]);
    expect(bigger.stars[0]).toEqual([true, false, false, false, false]);
    expect(bigger.stars[1]).toEqual([false, false, true, false, false]);
    expect(bigger.stars[2]).toEqual([false, false, false, false, false]);

    expect(resizeGrid(grid, 99, 0)).toMatchObject({ cols: 8, rows: 1 });
    expect(resizeGrid(grid, -5, 1)).toMatchObject({ cols: 2, rows: 1 });

    const oneRow = createEmptyGrid(4, 1, 3);
    expect(oneRow.stars).toEqual([[false, false, false, false]]);
    expect(resizeGrid(oneRow, 3, 1)).toMatchObject({ cols: 3, rows: 1 });
  });
});

describe('coins (stars)', () => {
  test('picks up a coin when entering its cell, only once', () => {
    const grid = createEmptyGrid(4, 1, 0);
    grid.stars[0][2] = true;
    const events = run(
      [
        block('f1', 'forward'),
        block('f2', 'forward'),
        block('f3', 'forward'),
        block('f4', 'forward'),
        block('r1', 'right'),
        block('r2', 'right'),
        block('back1', 'forward'),
        block('back2', 'forward'),
      ],
      grid,
    );
    const end = last(events);
    expect(end.status).toBe('done');
    // Pickup happens on entering column 2; returning to the same cell does not count twice.
    expect(events[0].starPicked).toBeUndefined();
    expect(events[1].starPicked).toBe(true);
    expect(events[1].message).toContain('moneta');
    expect(events[1].state.collectedStars).toEqual([starKey(0, 2)]);
    expect(events[5].starPicked).toBeUndefined();
    expect(events[5].state.collectedStars).toEqual([starKey(0, 2)]);
    expect(end.state.collectedStars).toEqual([starKey(0, 2)]);
    expect(end.message).toContain('Monete raccolte: 1/1');
  });

  test('collects a coin on the starting cell as soon as the program starts', () => {
    const grid = createEmptyGrid(3, 1, 0);
    grid.stars[0][0] = true;
    const events = run([block('f', 'forward')], grid);
    expect(events[0].state.collectedStars).toEqual([starKey(0, 0)]);
    expect(events[0].starPicked).toBeUndefined();
    expect(last(events).state.collectedStars).toEqual([starKey(0, 0)]);
    expect(last(events).message).toContain('Monete raccolte: 1/1');
    expect(last(events).status).toBe('done');
  });
});

describe('movement', () => {
  test('starts at top-left facing east and moves forward', () => {
    const events = run([block('f1', 'forward'), block('f2', 'forward')], createEmptyGrid(4, 3));
    expect(last(events).status).toBe('done');
    expect(last(events).state.robot).toEqual({ row: 0, col: 2, dir: 0 });
    expect(events[0].message).toContain('riga 1, colonna 2');
  });

  test('left and right turn 90 degrees without moving', () => {
    const events = run(
      [
        block('r', 'right'),
        block('f1', 'forward'),
        block('l', 'left'),
        block('l2', 'left'),
        block('f2', 'forward'),
      ],
      createEmptyGrid(4, 4),
    );
    // east -> south -> (1,0) -> east -> north -> (0,0)
    expect(last(events).state.robot).toEqual({ row: 0, col: 0, dir: 3 });
    expect(events[0].state.robot).toEqual({ row: 0, col: 0, dir: 1 });
  });

  test('turning right four times returns to the initial direction', () => {
    const events = run(
      [block('r1', 'right'), block('r2', 'right'), block('r3', 'right'), block('r4', 'right')],
      createEmptyGrid(2, 2),
    );
    expect(last(events).state.robot.dir).toBe(0);
  });

  test('walks onto the -1 perimeter before leaving the board', () => {
    const events = run(
      [block('f1', 'forward'), block('f2', 'forward'), block('f3', 'forward')],
      createEmptyGrid(2, 2),
    );
    // Inner columns are 0 and 1; column 2 is the -1 sentinel ring.
    expect(events[0].status).toBe('running');
    expect(events[0].state.robot).toEqual({ row: 0, col: 1, dir: 0 });
    expect(events[1].status).toBe('running');
    expect(events[1].state.robot).toEqual({ row: 0, col: 2, dir: 0 });
    expect(events[1].message).toContain('bordo');
    expect(events[1].message).toContain('−1');

    const error = events[2];
    expect(error.status).toBe('error');
    expect(error.errorReason).toBe('out_of_bounds');
    expect(error.blockId).toBe('f3');
    expect(error.state.robot).toEqual({ row: 0, col: 2, dir: 0 });
    expect(events).toHaveLength(3);
  });

  test('moving past the perimeter stops with an out_of_bounds error', () => {
    const events = run(
      [block('l', 'left'), block('f1', 'forward'), block('f2', 'forward')],
      createEmptyGrid(3, 3),
    );
    // West from the top-left inner cell reaches the top sentinel row; one more step leaves the board.
    expect(events[1].status).toBe('running');
    expect(events[1].state.robot).toEqual({ row: -1, col: 0, dir: 3 });
    expect(last(events).status).toBe('error');
    expect(last(events).errorReason).toBe('out_of_bounds');
    expect(last(events).state.robot).toEqual({ row: -1, col: 0, dir: 3 });
  });

  test('read_a and read_b read -1 on the perimeter', () => {
    const grid = createEmptyGrid(3, 3, 5);
    const events = run(
      [
        block('left', 'left'),
        block('f', 'forward'),
        block('ra', 'read_a'),
        block('rb', 'read_b'),
      ],
      grid,
    );
    expect(last(events).status).toBe('done');
    expect(last(events).state.robot).toEqual({ row: -1, col: 0, dir: 3 });
    expect(last(events).state.memory).toEqual({ A: -1, B: -1 });
  });
});

describe('memory operations', () => {
  test('read_a and read_b copy the number under the robot into the slots', () => {
    const grid = createEmptyGrid(3, 2);
    grid.cells[0][0] = 12;
    grid.cells[0][1] = 34;
    const events = run(
      [block('a', 'read_a'), block('f', 'forward'), block('b', 'read_b')],
      grid,
    );
    expect(last(events).state.memory).toEqual({ A: 12, B: 34 });
    expect(events[0].memoryPulse).toBe('A');
    expect(events[2].memoryPulse).toBe('B');
  });

  test('compute blocks handle set, +, -, * with numbers and slots', () => {
    const grid = createEmptyGrid(2, 2);
    const program: Block[] = [
      { id: 'c1', type: 'compute', target: 'A', op: 'set', left: 'A', right: { kind: 'number', value: 5 } },
      { id: 'c2', type: 'compute', target: 'A', op: '+', left: 'A', right: { kind: 'number', value: 3 } },
      { id: 'c3', type: 'compute', target: 'B', op: 'set', left: 'B', right: { kind: 'slot', slot: 'A' } },
      { id: 'c4', type: 'compute', target: 'B', op: '-', left: 'B', right: { kind: 'number', value: 2 } },
      { id: 'c5', type: 'compute', target: 'A', op: '*', left: 'A', right: { kind: 'slot', slot: 'B' } },
    ];
    const events = run(program, grid);
    // A=5 -> A=8 -> B=8 -> B=6 -> A=8*6=48
    expect(last(events).state.memory).toEqual({ A: 48, B: 6 });
  });

  test('compute format and evaluation helpers', () => {
    const memory = { A: 4, B: 7 };
    const add: ComputeBlock = {
      id: 'c',
      type: 'compute',
      target: 'A',
      op: '+',
      left: 'A',
      right: { kind: 'slot', slot: 'B' },
    };
    expect(formatCompute(add)).toBe('A = A + B');
    expect(evaluateCompute(add, memory)).toBe(11);

    const set: ComputeBlock = { ...add, op: 'set', right: { kind: 'number', value: -3 } };
    expect(formatCompute(set)).toBe('A = −3');
    expect(evaluateCompute(set, memory)).toBe(-3);

    const tooBig: ComputeBlock = {
      ...add,
      op: '*',
      left: 'B',
      right: { kind: 'number', value: Number.MAX_SAFE_INTEGER },
    };
    expect(evaluateCompute(tooBig, { A: 0, B: 2 })).toBeNull();
  });

  test('overflow stops the program with an error', () => {
    const events = run(
      [
        { id: 'c1', type: 'compute', target: 'A', op: 'set', left: 'A', right: { kind: 'number', value: 999999 } },
        { id: 'c2', type: 'compute', target: 'A', op: '*', left: 'A', right: { kind: 'number', value: 999999 } },
        { id: 'c3', type: 'compute', target: 'A', op: '*', left: 'A', right: { kind: 'number', value: 999999 } },
      ],
      createEmptyGrid(2, 2),
    );
    expect(last(events).status).toBe('error');
    expect(last(events).errorReason).toBe('overflow');
    expect(events.some((event) => event.status === 'error')).toBe(true);
  });

  test('changing a slot read in the same block uses the old value on the right-hand side', () => {
    const events = run(
      [
        { id: 'c1', type: 'compute', target: 'A', op: 'set', left: 'A', right: { kind: 'number', value: 3 } },
        { id: 'c2', type: 'compute', target: 'A', op: '+', left: 'A', right: { kind: 'slot', slot: 'A' } },
      ],
      createEmptyGrid(2, 2),
    );
    expect(last(events).state.memory.A).toBe(6);
  });
});

describe('conditions', () => {
  test('evaluates every comparison operator on slots and numbers', () => {
    const memory = { A: 3, B: 5 };
    expect(evaluateCondition({ left: 'A', op: '=', right: { kind: 'number', value: 3 } }, memory)).toBe(true);
    expect(evaluateCondition({ left: 'A', op: '!=', right: { kind: 'slot', slot: 'B' } }, memory)).toBe(true);
    expect(evaluateCondition({ left: 'A', op: '<', right: { kind: 'slot', slot: 'B' } }, memory)).toBe(true);
    expect(evaluateCondition({ left: 'A', op: '<=', right: { kind: 'number', value: 3 } }, memory)).toBe(true);
    expect(evaluateCondition({ left: 'B', op: '>', right: { kind: 'slot', slot: 'A' } }, memory)).toBe(true);
    expect(evaluateCondition({ left: 'B', op: '>=', right: { kind: 'number', value: 6 } }, memory)).toBe(false);
    expect(evaluateCondition({ left: 'B', op: '=', right: { kind: 'slot', slot: 'A' } }, memory)).toBe(false);
  });

  test('formats conditions with readable symbols', () => {
    expect(formatCondition({ left: 'A', op: '!=', right: { kind: 'slot', slot: 'B' } })).toBe('A ≠ B');
    expect(formatCondition({ left: 'B', op: '>=', right: { kind: 'number', value: 10 } })).toBe('B ≥ 10');
  });
});

describe('repeat_until (while semantics)', () => {
  test('skips the body when the condition is already false', () => {
    const events = run(
      [
        {
          id: 'loop',
          type: 'repeat_until',
          condition: { left: 'A', op: '!=', right: { kind: 'number', value: 0 } },
          body: [block('never', 'forward')],
        },
      ],
      createEmptyGrid(2, 2),
    );
    expect(events).toHaveLength(2);
    expect(events[0].kind).toBe('check');
    expect(events[0].blockId).toBe('loop');
    expect(events[0].message).toContain('No');
    expect(last(events).state.robot).toEqual({ row: 0, col: 0, dir: 0 });
    expect(last(events).status).toBe('done');
  });

  test('runs the body while the condition is true', () => {
    const events = run(
      [
        {
          id: 'loop',
          type: 'repeat_until',
          condition: { left: 'A', op: '=', right: { kind: 'number', value: 0 } },
          body: [{ id: 'noop', type: 'compute', target: 'A', op: '+', left: 'A', right: { kind: 'number', value: 0 } }],
        },
      ],
      createEmptyGrid(4, 2),
      undefined,
    );
    // A starts at 0 and stays 0, so the true condition keeps looping until the step limit.
    expect(events[0].kind).toBe('check');
    expect(events[0].message).toContain('Sì');
    expect(events[1].blockId).toBe('noop');
    expect(last(events).errorReason).toBe('step_limit');
  });

  test('walks forward while A is not -1 and stops on the -1 perimeter', () => {
    const program: Block[] = [
      { id: 'read', type: 'read_a' },
      {
        id: 'loop',
        type: 'repeat_until',
        condition: { left: 'A', op: '!=', right: { kind: 'number', value: -1 } },
        body: [block('f', 'forward'), { id: 'read2', type: 'read_a' }],
      },
    ];
    const events = run(program, createEmptyGrid(4, 2, 7));
    const end = last(events);
    expect(end.status).toBe('done');
    // 4 inner columns (0..3), then the right sentinel at column 4.
    expect(end.state.robot).toEqual({ row: 0, col: 4, dir: 0 });
    expect(end.state.memory.A).toBe(-1);
  });

  test('repeats the body while the condition stays true and exits when it becomes false', () => {
    const events = run(
      [
        { id: 'set', type: 'compute', target: 'A', op: 'set', left: 'A', right: { kind: 'number', value: 3 } },
        {
          id: 'loop',
          type: 'repeat_until',
          condition: { left: 'A', op: '!=', right: { kind: 'number', value: 0 } },
          body: [
            block('f', 'forward'),
            {
              id: 'dec',
              type: 'compute',
              target: 'A',
              op: '-',
              left: 'A',
              right: { kind: 'number', value: 1 },
            },
          ],
        },
      ],
      createEmptyGrid(5, 2),
    );
    expect(last(events).status).toBe('done');
    expect(last(events).state.robot).toEqual({ row: 0, col: 3, dir: 0 });
    expect(last(events).state.memory.A).toBe(0);
    // set + 3 * (check + forward + dec) + final check + done
    expect(events).toHaveLength(1 + 3 * 3 + 1 + 1);
  });

  test('supports nested loops and conditions involving both slots', () => {
    // Outer while A != 2; inner while B != 0 decrements B from 2 to 0, then A goes up.
    const program: Block[] = [
      {
        id: 'outer',
        type: 'repeat_until',
        condition: { left: 'A', op: '!=', right: { kind: 'number', value: 2 } },
        body: [
          { id: 'setb', type: 'compute', target: 'B', op: 'set', left: 'B', right: { kind: 'number', value: 2 } },
          {
            id: 'inner',
            type: 'repeat_until',
            condition: { left: 'B', op: '!=', right: { kind: 'number', value: 0 } },
            body: [
              {
                id: 'decb',
                type: 'compute',
                target: 'B',
                op: '-',
                left: 'B',
                right: { kind: 'number', value: 1 },
              },
            ],
          },
          {
            id: 'inca',
            type: 'compute',
            target: 'A',
            op: '+',
            left: 'A',
            right: { kind: 'number', value: 1 },
          },
        ],
      },
    ];
    const events = run(program, createEmptyGrid(2, 2));
    expect(last(events).status).toBe('done');
    expect(last(events).state.memory).toEqual({ A: 2, B: 0 });
    expect(events.some((event) => event.blockId === 'inner' && event.kind === 'check')).toBe(true);
  });

  test('stops an endless loop at the step limit', () => {
    const events = run(
      [
        {
          id: 'forever',
          type: 'repeat_until',
          condition: { left: 'A', op: '=', right: { kind: 'number', value: 0 } },
          body: [],
        },
      ],
      createEmptyGrid(2, 2),
      undefined,
    );
    const error = last(events);
    expect(error.status).toBe('error');
    expect(error.errorReason).toBe('step_limit');
    expect(events.length).toBeLessThanOrEqual(601);
  });

  test('respects a custom step limit', () => {
    const events = run(
      [
        {
          id: 'forever',
          type: 'repeat_until',
          condition: { left: 'A', op: '=', right: { kind: 'number', value: 0 } },
          body: [block('f', 'forward')],
        },
      ],
      createEmptyGrid(2, 2),
      3,
    );
    expect(last(events).errorReason).toBe('step_limit');
    expect(last(events).message).toContain('3');
  });
});

describe('presets', () => {
  test('due-monete is the manual example with two coins and an empty program', () => {
    const preset = getPreset('due-monete');
    const { grid, program } = preset.build();
    expect(preset.manual).toBe(true);
    expect(program).toEqual([]);
    expect(grid.rows).toBe(1);
    expect(grid.cols).toBe(5);
    expect(grid.stars[0]).toEqual([false, false, true, false, true]);
  });

  test('danza walks to the centre and keeps dancing forever', () => {
    const preset = getPreset('danza');
    expect(preset.stepLimit).toBe(Number.POSITIVE_INFINITY);
    const { grid, program } = preset.build();
    expect(grid).toMatchObject({ cols: 5, rows: 1 });

    const events = run(program, grid, 80);
    expect(events[0].state.robot).toEqual({ row: 0, col: 1, dir: 0 });
    expect(events[1].state.robot).toEqual({ row: 0, col: 2, dir: 0 });
    expect(events.some((event) => event.state.robot.col === 3)).toBe(true);
    expect(events.some((event) => event.state.robot.col === 1)).toBe(true);
    expect(events.some((event) => event.state.robot.col === 2 && event.state.robot.dir === 0 && event.kind === 'action')).toBe(true);
    expect(events.every((event) => event.state.robot.col >= 0 && event.state.robot.col <= 4)).toBe(true);
    expect(last(events).errorReason).toBe('step_limit');
  });

  test('moneta-fondo walks right and collects the coin at the far end', () => {
    const { grid, program } = getPreset('moneta-fondo').build();
    const end = last(run(program, grid));
    expect(end.status).toBe('done');
    expect(end.state.robot).toEqual({ row: 0, col: 6, dir: 0 });
    expect(end.state.collectedStars).toEqual([starKey(0, 5)]);
    expect(end.message).toContain('Monete raccolte: 1/1');
  });

  test('moneta-fondo works for any straight-grid width', () => {
    const { program } = getPreset('moneta-fondo').build();
    for (const cols of [2, 4, 8]) {
      const grid = createEmptyGrid(cols, 1, 0);
      grid.stars[0][cols - 1] = true;
      const end = last(run(program, grid));
      expect(end.status).toBe('done');
      expect(end.state.robot).toEqual({ row: 0, col: cols, dir: 0 });
      expect(end.state.collectedStars).toEqual([starKey(0, cols - 1)]);
    }
  });

  test('angoli collects all four corner coins', () => {
    const { grid, program } = getPreset('angoli').build();
    const end = last(run(program, grid));
    expect(end.status).toBe('done');
    expect(end.state.robot).toEqual({ row: 3, col: -1, dir: 2 });
    expect([...end.state.collectedStars].sort()).toEqual(
      [starKey(0, 0), starKey(0, 4), starKey(3, 4), starKey(3, 0)].sort(),
    );
    expect(end.message).toContain('Monete raccolte: 4/4');
  });

  test('angoli works for any grid size', () => {
    const { program } = getPreset('angoli').build();
    for (const [cols, rows] of [[2, 1], [2, 2], [3, 5], [8, 8]]) {
      const grid = createEmptyGrid(cols, rows, 0);
      const corners: Array<[number, number]> = [
        [0, 0],
        [0, cols - 1],
        [rows - 1, cols - 1],
        [rows - 1, 0],
      ];
      const uniqueKeys = new Set<string>();
      for (const [r, c] of corners) {
        grid.stars[r][c] = true;
        uniqueKeys.add(starKey(r, c));
      }
      const end = last(run(program, grid));
      expect(end.status).toBe('done');
      expect([...end.state.collectedStars].sort()).toEqual([...uniqueKeys].sort());
    }
  });

  test('somma-riga sums every number on a straight grid and stops on the -1 border', () => {
    const { grid, program } = getPreset('somma-riga').build();
    const end = last(run(program, grid));
    expect(end.status).toBe('done');
    expect(end.state.memory).toEqual({ A: -1, B: 23 });
    expect(end.state.robot).toEqual({ row: 0, col: 6, dir: 0 });
  });

  test('somma-perimetro sums only the outer cells of the grid', () => {
    const { grid, program } = getPreset('somma-perimetro').build();
    const end = last(run(program, grid));
    expect(end.status).toBe('done');
    expect(end.state.memory).toEqual({ A: -1, B: 55 });
    expect(end.state.robot).toEqual({ row: 0, col: 0, dir: 1 });
  });

  test('somma-perimetro works for any grid size, including one row', () => {
    const { program } = getPreset('somma-perimetro').build();
    for (const [cols, rows] of [[4, 1], [2, 2], [5, 3], [8, 8]]) {
      const grid = createEmptyGrid(cols, rows, 0);
      let perimeter = 0;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const value = 1 + ((r * 5 + c * 3) % 9);
          grid.cells[r][c] = value;
          if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) perimeter += value;
        }
      }
      const end = last(run(program, grid));
      expect(end.status).toBe('done');
      expect(end.state.memory.B).toBe(perimeter);
    }
  });

  test('tutte-monete collects every coin on the grid', () => {
    const { grid, program } = getPreset('tutte-monete').build();
    const end = last(run(program, grid));
    expect(end.status).toBe('done');
    expect(end.state.collectedStars).toHaveLength(6);
    expect([...end.state.collectedStars].sort()).toEqual(
      [starKey(0, 1), starKey(0, 3), starKey(1, 0), starKey(1, 2), starKey(2, 1), starKey(2, 3)].sort(),
    );
    expect(end.message).toContain('Monete raccolte: 6/6');
  });

  test('tutte-monete works for any grid size', () => {
    const { program } = getPreset('tutte-monete').build();
    for (const [cols, rows] of [[2, 2], [4, 3], [8, 8]]) {
      const grid = createEmptyGrid(cols, rows, 0);
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) grid.stars[r][c] = true;
      }
      const end = last(run(program, grid));
      expect(end.status).toBe('done');
      expect(end.state.collectedStars).toHaveLength(cols * rows);
    }
  });

  test('somma-totale sums every cell of the grid', () => {
    const { grid, program } = getPreset('somma-totale').build();
    const end = last(run(program, grid));
    expect(end.status).toBe('done');
    expect(end.state.memory).toEqual({ A: -1, B: 38 });
    expect(end.state.robot).toEqual({ row: 0, col: 4, dir: 1 });
  });

  test('somma-totale works for any grid size, including one row', () => {
    const { program } = getPreset('somma-totale').build();
    for (const [cols, rows] of [[4, 1], [2, 2], [4, 3], [8, 8]]) {
      const grid = createEmptyGrid(cols, rows, 0);
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) grid.cells[r][c] = 1;
      }
      const end = last(run(program, grid));
      expect(end.status).toBe('done');
      expect(end.state.memory.B).toBe(cols * rows);
    }
  });

  test('preset builders return independent, deterministic copies', () => {
    const first = getPreset('due-monete').build();
    const second = getPreset('due-monete').build();
    expect(first.grid).toEqual(second.grid);
    expect(first.grid).not.toBe(second.grid);
    first.grid.cells[0][0] = 999;
    first.grid.stars[0][2] = false;
    expect(second.grid.cells[0][0]).toBe(0);
    expect(second.grid.stars[0][2]).toBe(true);

    const a = getPreset('somma-riga').build();
    const b = getPreset('somma-riga').build();
    expect(a.program).toEqual(b.program);
    expect(a.program).not.toBe(b.program);
  });
});
