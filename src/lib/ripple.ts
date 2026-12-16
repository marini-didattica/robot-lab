/**
 * A small height-field wave simulation used by the screensaver.
 *
 * The field is stepped at a fixed cadence with the classic two-buffer wave
 * equation. Renderers sample its gradient to displace glyphs, which makes
 * pointer movement feel like stirring a pool of characters.
 */
export const RIPPLE_STEP_MS = 1000 / 60;
export const RIPPLE_DAMPING = 0.984;
const MAX_HEIGHT = 4;

export interface RippleGradient {
  x: number;
  y: number;
}

export class RippleField {
  readonly cell: number;
  cols = 0;
  rows = 0;

  private previous = new Float32Array(0);
  private current = new Float32Array(0);
  private next = new Float32Array(0);

  constructor(cell = 26) {
    this.cell = Math.max(8, cell);
  }

  resize(width: number, height: number): void {
    const cols = Math.max(3, Math.ceil(width / this.cell) + 2);
    const rows = Math.max(3, Math.ceil(height / this.cell) + 2);

    if (cols === this.cols && rows === this.rows) return;

    this.cols = cols;
    this.rows = rows;
    const size = cols * rows;
    this.previous = new Float32Array(size);
    this.current = new Float32Array(size);
    this.next = new Float32Array(size);
  }

  clear(): void {
    this.previous.fill(0);
    this.current.fill(0);
    this.next.fill(0);
  }

  /** Add a soft circular bump centred on a point in CSS pixels. */
  impulse(x: number, y: number, strength: number, radius = 2.6): void {
    if (this.cols < 3 || this.rows < 3) return;

    const gx = x / this.cell + 0.5;
    const gy = y / this.cell + 0.5;
    const safeRadius = Math.max(0.8, radius);
    const reach = Math.ceil(safeRadius * 2.4);
    const minX = Math.max(1, Math.floor(gx - reach));
    const maxX = Math.min(this.cols - 2, Math.ceil(gx + reach));
    const minY = Math.max(1, Math.floor(gy - reach));
    const maxY = Math.min(this.rows - 2, Math.ceil(gy + reach));
    const sigma = safeRadius * 0.62;
    const denominator = 2 * sigma * sigma;

    for (let row = minY; row <= maxY; row += 1) {
      for (let col = minX; col <= maxX; col += 1) {
        const dx = col - gx;
        const dy = row - gy;
        const distance = dx * dx + dy * dy;

        if (distance > reach * reach * 1.6) continue;

        const weight = Math.exp(-distance / denominator);
        const index = row * this.cols + col;
        this.current[index] = clamp(this.current[index] + strength * weight, -MAX_HEIGHT, MAX_HEIGHT);
      }
    }
  }

  /** Advance the simulation by one fixed step. */
  step(): void {
    const { cols, rows, previous, current, next } = this;
    if (cols < 3 || rows < 3) return;

    for (let row = 1; row < rows - 1; row += 1) {
      const base = row * cols;

      for (let col = 1; col < cols - 1; col += 1) {
        const index = base + col;
        const average =
          (current[index - 1] +
            current[index + 1] +
            current[index - cols] +
            current[index + cols]) *
          0.5;

        next[index] = clamp((average - previous[index]) * RIPPLE_DAMPING, -MAX_HEIGHT, MAX_HEIGHT);
      }
    }

    // Buffers rotate, so old border values must be cleared explicitly.
    for (let col = 0; col < cols; col += 1) {
      next[col] = 0;
      next[(rows - 1) * cols + col] = 0;
    }
    for (let row = 0; row < rows; row += 1) {
      next[row * cols] = 0;
      next[row * cols + cols - 1] = 0;
    }

    this.previous = current;
    this.current = next;
    this.next = previous;
  }

  /** Sample the height gradient, in height units per simulation cell. */
  gradient(x: number, y: number): RippleGradient {
    if (this.cols < 3 || this.rows < 3) return { x: 0, y: 0 };

    const gx = Math.min(this.cols - 1, Math.max(0, x / this.cell + 0.5));
    const gy = Math.min(this.rows - 1, Math.max(0, y / this.cell + 0.5));
    const sample = (px: number, py: number) => this.sampleHeight(px, py);
    const span = 1.15;

    return {
      x: (sample(gx + span, gy) - sample(gx - span, gy)) / (span * 2),
      y: (sample(gx, gy + span) - sample(gx, gy - span)) / (span * 2),
    };
  }

  /** Peak absolute height, useful for diagnostics and tests. */
  maxAbsHeight(): number {
    let maximum = 0;
    for (let index = 0; index < this.current.length; index += 1) {
      const value = Math.abs(this.current[index]);
      if (value > maximum) maximum = value;
    }
    return maximum;
  }

  private sampleHeight(gx: number, gy: number): number {
    const x = Math.min(this.cols - 1.001, Math.max(0, gx));
    const y = Math.min(this.rows - 1.001, Math.max(0, gy));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    const index = y0 * this.cols + x0;
    const top = this.current[index] * (1 - tx) + this.current[index + 1] * tx;
    const bottom = this.current[index + this.cols] * (1 - tx) + this.current[index + this.cols + 1] * tx;

    return top * (1 - ty) + bottom * ty;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
