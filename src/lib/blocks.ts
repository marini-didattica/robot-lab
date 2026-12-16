/**
 * Immutable helpers to build, inspect and rearrange the block program tree.
 */

import type { Block, Condition, Operand, RepeatBlock, SimpleBlock } from './engine';

export type PaletteKey =
  | 'forward'
  | 'left'
  | 'right'
  | 'read_a'
  | 'read_b'
  | 'compute'
  | 'repeat_until';

export interface InsertionTarget {
  /** `null` means the top-level program; otherwise the id of a repeat block. */
  parentId: string | null;
  index: number;
}

export interface BlockLocation {
  block: Block;
  parentId: string | null;
  index: number;
}

let uidCounter = 0;

/** Generates a unique id for blocks created while the app is running. */
export function makeId(prefix = 'b'): string {
  uidCounter += 1;
  return `${prefix}-${uidCounter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const DEFAULT_REPEAT_CONDITION: Condition = {
  left: 'A',
  op: '!=',
  right: { kind: 'number', value: 0 },
};

export const DEFAULT_COMPUTE = {
  target: 'A' as const,
  op: '+' as const,
  left: 'A' as const,
  right: { kind: 'number' as const, value: 1 },
};

/** Creates a fresh block from a palette template. */
export function createPaletteBlock(key: PaletteKey, id: string = makeId()): Block {
  switch (key) {
    case 'forward':
    case 'left':
    case 'right':
    case 'read_a':
    case 'read_b':
      return { id, type: key } satisfies SimpleBlock;
    case 'compute':
      return {
        id,
        type: 'compute',
        target: DEFAULT_COMPUTE.target,
        op: DEFAULT_COMPUTE.op,
        left: DEFAULT_COMPUTE.left,
        right: { ...DEFAULT_COMPUTE.right },
      };
    case 'repeat_until':
      return {
        id,
        type: 'repeat_until',
        condition: {
          ...DEFAULT_REPEAT_CONDITION,
          right: { ...DEFAULT_REPEAT_CONDITION.right },
        },
        body: [],
      } satisfies RepeatBlock;
  }
}

export function cloneBlocks<T extends Block[]>(blocks: T): Block[] {
  return blocks.map((block) => cloneBlock(block));
}

export function cloneBlock(block: Block): Block {
  if (block.type === 'repeat_until') {
    return {
      ...block,
      condition: { ...block.condition, right: { ...block.condition.right } },
      body: cloneBlocks(block.body),
    };
  }
  if (block.type === 'compute') {
    return { ...block, right: { ...block.right } };
  }
  return { ...block };
}

export function countBlocks(blocks: Block[]): number {
  let total = 0;
  for (const block of blocks) {
    total += 1;
    if (block.type === 'repeat_until') total += countBlocks(block.body);
  }
  return total;
}

export function findBlock(blocks: Block[], id: string): Block | null {
  for (const block of blocks) {
    if (block.id === id) return block;
    if (block.type === 'repeat_until') {
      const nested = findBlock(block.body, id);
      if (nested) return nested;
    }
  }
  return null;
}

/** Finds a block together with its parent list and its position in that list. */
export function locateBlock(
  blocks: Block[],
  id: string,
  parentId: string | null = null,
): BlockLocation | null {
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (block.id === id) return { block, parentId, index };
    if (block.type === 'repeat_until') {
      const nested = locateBlock(block.body, id, block.id);
      if (nested) return nested;
    }
  }
  return null;
}

/** Returns the list stored under `parentId`, or `null` if it does not exist. */
export function getList(blocks: Block[], parentId: string | null): Block[] | null {
  if (parentId === null) return blocks;
  const parent = findBlock(blocks, parentId);
  if (parent && parent.type === 'repeat_until') return parent.body;
  return null;
}

function toBlockList(blocks: Block[], parentId: string | null, replace: (list: Block[]) => Block[]): Block[] {
  if (parentId === null) return replace(blocks);
  return blocks.map((block) => {
    if (block.id === parentId && block.type === 'repeat_until') {
      return { ...block, body: replace(block.body) };
    }
    if (block.type === 'repeat_until') {
      return { ...block, body: toBlockList(block.body, parentId, replace) };
    }
    return block;
  });
}

/** Replaces the blocks of the list under `parentId` with `replace(list)`. */
export function updateList(
  blocks: Block[],
  parentId: string | null,
  replace: (list: Block[]) => Block[],
): Block[] {
  return toBlockList(blocks, parentId, replace);
}

export function insertBlockAt(
  blocks: Block[],
  target: InsertionTarget,
  block: Block,
): Block[] {
  if (target.parentId !== null) {
    const parent = findBlock(blocks, target.parentId);
    if (!parent || parent.type !== 'repeat_until') {
      return [...blocks, block];
    }
  }
  return toBlockList(blocks, target.parentId, (list) => {
    const index = Math.max(0, Math.min(list.length, target.index));
    return [...list.slice(0, index), block, ...list.slice(index)];
  });
}

export function removeBlock(blocks: Block[], id: string): Block[] {
  const next: Block[] = [];
  for (const block of blocks) {
    if (block.id === id) continue;
    if (block.type === 'repeat_until') {
      next.push({ ...block, body: removeBlock(block.body, id) });
    } else {
      next.push(block);
    }
  }
  return next;
}

/** True when `ancestorId` is `id` itself or one of its ancestors. */
function isInsideSubtree(blocks: Block[], ancestorId: string, id: string): boolean {
  if (ancestorId === id) return true;
  const ancestor = findBlock(blocks, ancestorId);
  if (!ancestor || ancestor.type !== 'repeat_until') return false;
  return findBlock(ancestor.body, id) !== null;
}

/**
 * Moves a block to `target`. Target indices refer to the lists as they are
 * currently rendered (before the dragged block is removed).
 */
export function moveBlock(
  blocks: Block[],
  blockId: string,
  target: InsertionTarget,
): Block[] {
  const source = locateBlock(blocks, blockId);
  if (!source) return blocks;

  // A repeat block (or a block from outside) cannot be dropped inside itself.
  if (target.parentId !== null) {
    if (target.parentId === blockId) return blocks;
    const insideTarget = findBlock(blocks, target.parentId);
    if (insideTarget) {
      const sourceBlock = source.block;
      if (
        sourceBlock.type === 'repeat_until' &&
        findBlock(sourceBlock.body, target.parentId) !== null
      ) {
        return blocks;
      }
      // Also reject dropping into the body of a moved repeat block itself.
      if (target.parentId !== source.parentId && isInsideSubtree(blocks, source.block.id, target.parentId)) {
        return blocks;
      }
    }
  }

  const moved = source.block;
  // Dropping a block in its own current slot is a no-op.
  if (target.parentId === source.parentId) {
    if (target.index === source.index || target.index === source.index + 1) {
      return blocks;
    }
  }

  if (target.parentId !== null) {
    const parent = findBlock(blocks, target.parentId);
    if (!parent || parent.type !== 'repeat_until') return blocks;
  }

  let adjustedIndex = target.index;
  if (
    target.parentId === source.parentId &&
    source.index < target.index
  ) {
    adjustedIndex -= 1;
  }

  const without = removeBlock(blocks, blockId);
  return insertBlockAt(without, { parentId: target.parentId, index: adjustedIndex }, moved);
}

/** Immutably updates one block in the tree by id. */
export function updateBlock(
  blocks: Block[],
  id: string,
  updater: (block: Block) => Block,
): Block[] {
  return blocks.map((block) => {
    if (block.id === id) return updater(block);
    if (block.type === 'repeat_until') {
      return { ...block, body: updateBlock(block.body, id, updater) };
    }
    return block;
  });
}

/** Keeps an insertion target valid after external changes to the tree. */
export function normalizeTarget(blocks: Block[], target: InsertionTarget): InsertionTarget {
  const list = getList(blocks, target.parentId);
  if (!list) return { parentId: null, index: blocks.length };
  return {
    parentId: target.parentId,
    index: Math.max(0, Math.min(list.length, target.index)),
  };
}

/** Changes the operand kind while preserving a sensible value. */
export function convertOperand(
  previous: Operand,
  kind: 'number' | 'A' | 'B',
): Operand {
  if (kind === 'number') {
    return { kind: 'number', value: previous.kind === 'number' ? previous.value : 0 };
  }
  return { kind: 'slot', slot: kind };
}

/** Tells whether a repeat block already sits at the target (for drag previews). */
export function canMoveBlock(
  blocks: Block[],
  blockId: string,
  target: InsertionTarget,
): boolean {
  const next = moveBlock(blocks, blockId, target);
  return next !== blocks;
}
