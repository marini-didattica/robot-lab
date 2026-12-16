import { describe, expect, test } from 'bun:test';
import {
  canMoveBlock,
  convertOperand,
  countBlocks,
  createPaletteBlock,
  findBlock,
  getList,
  insertBlockAt,
  locateBlock,
  moveBlock,
  normalizeTarget,
  removeBlock,
  updateBlock,
  type PaletteKey,
} from './blocks';
import type { Block, RepeatBlock } from './engine';

function makeTree(): Block[] {
  const ids: PaletteKey[] = ['forward', 'repeat_until', 'read_a'];
  const [forward, repeat, readA] = ids.map((key, index) => createPaletteBlock(key, `b${index + 1}`));
  if (repeat.type !== 'repeat_until') throw new Error('expected repeat');
  repeat.body = [createPaletteBlock('read_b', 'n1'), createPaletteBlock('left', 'n2')];
  return [forward, repeat, readA];
}

describe('block factories', () => {
  test('create palette templates with defaults', () => {
    const compute = createPaletteBlock('compute', 'c');
    expect(compute).toEqual({
      id: 'c',
      type: 'compute',
      target: 'A',
      op: '+',
      left: 'A',
      right: { kind: 'number', value: 1 },
    });
    const repeat = createPaletteBlock('repeat_until', 'r');
    expect(repeat.type).toBe('repeat_until');
    if (repeat.type === 'repeat_until') {
      expect(repeat.condition).toEqual({ left: 'A', op: '!=', right: { kind: 'number', value: 0 } });
      expect(repeat.body).toEqual([]);
    }
    expect(createPaletteBlock('forward', 'f')).toEqual({ id: 'f', type: 'forward' });
  });

  test('generated ids are unique', () => {
    const ids = new Set(Array.from({ length: 50 }, () => createPaletteBlock('forward').id));
    expect(ids.size).toBe(50);
  });
});

describe('tree queries and updates', () => {
  test('counts nested blocks and locates them', () => {
    const tree = makeTree();
    expect(countBlocks(tree)).toBe(5);
    expect(locateBlock(tree, 'b2')).toMatchObject({ parentId: null, index: 1 });
    expect(locateBlock(tree, 'n2')).toMatchObject({ parentId: 'b2', index: 1 });
    expect(findBlock(tree, 'missing')).toBeNull();
    expect(getList(tree, 'b2')).toHaveLength(2);
    expect(getList(tree, 'b1')).toBeNull();
    expect(getList(tree, 'b2')?.map((b) => b.id)).toEqual(['n1', 'n2']);
  });

  test('inserts at the top level and inside repeat blocks', () => {
    const tree = makeTree();
    const atRoot = insertBlockAt(tree, { parentId: null, index: 7 }, createPaletteBlock('right', 'r'));
    expect(atRoot.map((b) => b.id)).toEqual(['b1', 'b2', 'b3', 'r']);

    const inRepeat = insertBlockAt(tree, { parentId: 'b2', index: 1 }, createPaletteBlock('right', 'r'));
    const repeat = findBlock(inRepeat, 'b2') as RepeatBlock;
    expect(repeat.body.map((b) => b.id)).toEqual(['n1', 'r', 'n2']);
    // The original tree is untouched.
    expect((findBlock(tree, 'b2') as RepeatBlock).body.map((b) => b.id)).toEqual(['n1', 'n2']);

    const fallback = insertBlockAt(tree, { parentId: 'missing', index: 0 }, createPaletteBlock('right', 'r'));
    expect(fallback.at(-1)?.id).toBe('r');
  });

  test('removes nested and top-level blocks immutably', () => {
    const tree = makeTree();
    const withoutNested = removeBlock(tree, 'n1');
    expect((findBlock(withoutNested, 'b2') as RepeatBlock).body.map((b) => b.id)).toEqual(['n2']);
    expect((findBlock(tree, 'b2') as RepeatBlock).body).toHaveLength(2);

    const withoutRepeat = removeBlock(tree, 'b2');
    expect(withoutRepeat.map((b) => b.id)).toEqual(['b1', 'b3']);
    expect(getList(withoutRepeat, 'b2')).toBeNull();
  });

  test('updates a single block by id', () => {
    const tree = makeTree();
    const updated = updateBlock(tree, 'n2', (block) => ({ ...block, type: 'right' }) as Block);
    expect(findBlock(updated, 'n2')?.type).toBe('right');
    expect(findBlock(tree, 'n2')?.type).toBe('left');
  });
});

describe('moving blocks', () => {
  test('moves down and up within the same list', () => {
    const tree = makeTree();
    const movedDown = moveBlock(tree, 'b1', { parentId: null, index: 2 });
    expect(movedDown.map((b) => b.id)).toEqual(['b2', 'b1', 'b3']);

    const movedToEnd = moveBlock(tree, 'b1', { parentId: null, index: 3 });
    expect(movedToEnd.map((b) => b.id)).toEqual(['b2', 'b3', 'b1']);

    const movedUp = moveBlock(tree, 'b3', { parentId: null, index: 0 });
    expect(movedUp.map((b) => b.id)).toEqual(['b3', 'b1', 'b2']);
  });

  test('treats dropping a block before or after itself as a no-op', () => {
    const tree = makeTree();
    expect(moveBlock(tree, 'b2', { parentId: null, index: 1 })).toBe(tree);
    expect(moveBlock(tree, 'b2', { parentId: null, index: 2 })).toBe(tree);
    expect(canMoveBlock(tree, 'b2', { parentId: null, index: 2 })).toBe(false);
  });

  test('moves blocks into and out of repeat bodies', () => {
    const tree = makeTree();
    const inside = moveBlock(tree, 'b1', { parentId: 'b2', index: 0 });
    expect(inside.map((b) => b.id)).toEqual(['b2', 'b3']);
    expect((findBlock(inside, 'b2') as RepeatBlock).body.map((b) => b.id)).toEqual(['b1', 'n1', 'n2']);

    const outside = moveBlock(inside, 'n1', { parentId: null, index: 1 });
    expect(outside.map((b) => b.id)).toEqual(['b2', 'n1', 'b3']);
    expect((findBlock(outside, 'b2') as RepeatBlock).body.map((b) => b.id)).toEqual(['b1', 'n2']);
  });

  test('rejects moving a repeat block inside itself or its descendants', () => {
    const tree = makeTree();
    const inner = createPaletteBlock('repeat_until', 'inner');
    const withInner = insertBlockAt(tree, { parentId: 'b2', index: 0 }, inner);

    expect(moveBlock(withInner, 'b2', { parentId: 'b2', index: 0 })).toBe(withInner);
    expect(moveBlock(withInner, 'b2', { parentId: 'inner', index: 0 })).toBe(withInner);
    expect(moveBlock(withInner, 'b2', { parentId: 'missing', index: 0 })).toBe(withInner);
  });

  test('normalizes stale insertion targets', () => {
    const tree = makeTree();
    expect(normalizeTarget(tree, { parentId: 'b2', index: 99 })).toEqual({ parentId: 'b2', index: 2 });
    expect(normalizeTarget(tree, { parentId: 'gone', index: 1 })).toEqual({ parentId: null, index: 3 });
    expect(normalizeTarget(tree, { parentId: null, index: -2 })).toEqual({ parentId: null, index: 0 });
  });
});

describe('operand conversion', () => {
  test('keeps numeric value when switching between slots and numbers', () => {
    const numeric = convertOperand({ kind: 'number', value: 7 }, 'A');
    expect(numeric).toEqual({ kind: 'slot', slot: 'A' });
    expect(convertOperand(numeric, 'B')).toEqual({ kind: 'slot', slot: 'B' });
    expect(convertOperand(numeric, 'number')).toEqual({ kind: 'number', value: 0 });
    expect(convertOperand({ kind: 'number', value: 7 }, 'number')).toEqual({ kind: 'number', value: 7 });
  });
});
