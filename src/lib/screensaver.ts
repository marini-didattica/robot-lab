import { RIPPLE_STEP_MS, RippleField } from './ripple';

/**
 * Canvas scene for the terminal screensaver: ASCII rain, drifting code tokens,
 * a reactive ASCII robot and a pointer-driven water field. The component owns
 * lifecycle and accessibility; this class only draws and simulates.
 */

export interface RobotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type InkName = 'mint' | 'bright' | 'green' | 'amber' | 'teal' | 'frame' | 'white';
type ArtTone = 'line' | 'dim' | 'bulb' | 'ear' | 'badge';

const MONO_STACK =
  '"Fira Code", ui-monospace, "SFMono-Regular", "Cascadia Code", Menlo, Consolas, monospace';

const CHAR_RATIO = 0.62;
const LINE_RATIO = 1.03;

const INK_RGB: Record<InkName, readonly [number, number, number]> = {
  mint: [95, 244, 213],
  bright: [216, 255, 244],
  green: [129, 255, 164],
  amber: [255, 205, 113],
  teal: [66, 176, 163],
  frame: [91, 206, 189],
  white: [240, 255, 250],
};

const ALPHA_STEPS = 32;
const INKS = Object.fromEntries(
  (Object.keys(INK_RGB) as InkName[]).map((name) => {
    const [r, g, b] = INK_RGB[name];
    return [
      name,
      Array.from({ length: ALPHA_STEPS + 1 }, (_, step) => {
        const alpha = (step / ALPHA_STEPS).toFixed(3);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }),
    ];
  }),
) as Record<InkName, string[]>;

function ink(name: InkName, alpha: number): string {
  const bucket = Math.round(clamp(alpha, 0, 1) * ALPHA_STEPS);
  return INKS[name][bucket];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const x = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return x * x * (3 - 2 * x);
}

function hashInt(a: number, b: number, c: number): number {
  let h =
    Math.imul(a | 0, 374761393) +
    Math.imul(b | 0, 668265263) +
    Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}

// ------------------------------------------------------------------ ASCII art

const ART_COLS = 47;
const INNER_W = 27;
const OUTER_W = 37;

type Segment = readonly [text: string, tone: ArtTone];
type ArtRow = readonly Segment[];

const outerTop = `.${'-'.repeat(OUTER_W - 2)}.`;
const innerTop = `.${'-'.repeat(INNER_W)}.`;
const innerBottom = `'${'-'.repeat(INNER_W)}'`;
const outerBottom = `'${'-'.repeat(OUTER_W - 2)}'`;
const innerSpaces = ' '.repeat(INNER_W);

const wallRow: ArtRow = [
  ['|   ', 'line'],
  ['|', 'dim'],
  [innerSpaces, 'dim'],
  ['|', 'dim'],
  ['   |', 'line'],
];

const earWallRow: ArtRow = [
  ['[##] ', 'ear'],
  ...wallRow,
  [' [##]', 'ear'],
];

const innerBottomRow: ArtRow = [
  ['|   ', 'line'],
  [innerBottom, 'dim'],
  ['   |', 'line'],
];

const ART_ROWS: readonly ArtRow[] = [
  [['.-"""""""-.', 'line']],
  [['/  .---.  \\', 'line']],
  [
    ['|  ( ', 'line'],
    ['●', 'bulb'],
    [' )  |', 'line'],
  ],
  [["\\  '---'  /", 'line']],
  [["'--._.--'", 'line']],
  [['||', 'line']],
  [[outerTop, 'line']],
  [
    ['|   ', 'line'],
    [innerTop, 'dim'],
    ['   |', 'line'],
  ],
  wallRow,
  earWallRow,
  earWallRow,
  earWallRow,
  wallRow,
  wallRow,
  wallRow,
  innerBottomRow,
  [[outerBottom, 'line']],
  [
    ["_.-'", 'dim'],
    ['-------------', 'line'],
    ["'-._", 'dim'],
  ],
  [
    [".'   ", 'line'],
    ['[ R O B O T ]', 'badge'],
    ["   '.", 'line'],
  ],
  [[`'${'-'.repeat(21)}'`, 'line']],
];

const ART_GLYPHS = buildArtGlyphs();
const ART_HEIGHT = ART_ROWS.length;

// Eye boxes sit inside the inner screen (cols 14..20 and 26..32, rows 9..12).
const EYE_LEFT_COL = 14;
const EYE_RIGHT_COL = 26;
const EYE_TOP_ROW = 9;
const EYE_COLS = 7;
const EYE_ROWS = 4;
const MOUTH_COL = 16;
const MOUTH_ROW = 14;
const MOUTH_BARS = 15;

interface ArtGlyph {
  char: string;
  col: number;
  row: number;
  tone: ArtTone;
}

function buildArtGlyphs(): ArtGlyph[] {
  const glyphs: ArtGlyph[] = [];

  ART_ROWS.forEach((parts, row) => {
    const width = parts.reduce((total, [text]) => total + text.length, 0);
    let col = Math.floor((ART_COLS - width) / 2);

    for (const [text, tone] of parts) {
      for (const char of text) {
        if (char !== ' ') glyphs.push({ char, col, row, tone });
        col += 1;
      }
    }
  });

  return glyphs;
}

// -------------------------------------------------------------- rain & tokens

const GLYPHS = '01{}[]()<>/\\|=+-*&^%$#@!?;:~_.,';

const TOKEN_TEXTS = [
  '</>',
  '{ }',
  '[ ]',
  '() => {}',
  '0x1F916',
  'while (1)',
  'fn()',
  'return;',
  '&&',
  '||',
  '!= 0',
  '01001',
  '<robot>',
  'sudo',
  'if err != nil',
  '#include',
];

const BLOCK_BARS = '▁▂▃▄▅▆▇█';

interface RainColumn {
  index: number;
  active: boolean;
  y: number;
  speed: number;
  length: number;
  tone: InkName;
  alpha: number;
  seed: number;
}

interface DustSpeck {
  x: number;
  y: number;
  seed: number;
  tone: InkName;
}

interface FallingToken {
  text: string;
  x: number;
  y: number;
  speed: number;
  size: number;
  tone: InkName;
  alpha: number;
  seed: number;
}

const RAIN_TONES: readonly InkName[] = ['mint', 'mint', 'mint', 'mint', 'green', 'green', 'amber', 'teal'];

export class ScreensaverScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly field = new RippleField(25);

  private width = 0;
  private height = 0;
  private dpr = 1;

  private rainFontPx = 16;
  private cellW = 10;
  private cellH = 18;
  private cols = 0;
  private rows = 0;

  private columns: RainColumn[] = [];
  private dust: DustSpeck[] = [];
  private tokens: FallingToken[] = [];

  private rippleCarry = 0;
  private energy = 0;
  private nextDripAt = 1.2;
  private nextBlinkAt = 2.4;
  private blinkStartedAt = -10;
  private time = 0;

  private pointerSeen = false;
  private pointerX = 0;
  private lastPointerAt = -10;
  private lookNX = 0;
  private robotCenterX = 0;

  private offX = 0;
  private offY = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  resize(width: number, height: number, dpr: number): void {
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    const safeDpr = Math.min(2, Math.max(1, dpr));

    this.width = safeWidth;
    this.height = safeHeight;
    this.dpr = safeDpr;

    this.canvas.width = Math.max(1, Math.round(safeWidth * safeDpr));
    this.canvas.height = Math.max(1, Math.round(safeHeight * safeDpr));
    this.field.resize(safeWidth, safeHeight);

    const fontPx = safeWidth < 560 ? 13 : safeWidth < 960 ? 15 : 16;
    const cellW = fontPx * 0.61;
    const cellH = fontPx * 1.12;
    const cols = Math.ceil(safeWidth / cellW) + 1;
    const rows = Math.ceil(safeHeight / cellH) + 1;

    if (
      fontPx !== this.rainFontPx ||
      cols !== this.cols ||
      rows !== this.rows ||
      this.columns.length === 0
    ) {
      this.rainFontPx = fontPx;
      this.cellW = cellW;
      this.cellH = cellH;
      this.cols = cols;
      this.rows = rows;
      this.buildLayers();
    }
  }

  /** Restart the simulation. `calm` skips the opening ripples (reduced motion). */
  reset(calm = false): void {
    this.time = 0;
    this.rippleCarry = 0;
    this.energy = 0;
    this.nextDripAt = 1.15;
    this.nextBlinkAt = 2.4;
    this.blinkStartedAt = -10;
    this.pointerSeen = false;
    this.lastPointerAt = -10;
    this.lookNX = 0;
    this.field.clear();
    this.buildLayers();

    if (!calm && this.width > 1 && this.height > 1) {
      this.field.impulse(this.width * 0.18, this.height * 0.52, 0.72, 4.2);
      this.field.impulse(this.width * 0.83, this.height * 0.4, 0.62, 3.7);
    }
  }

  /** Add a wake while the pointer travels between two points. */
  stir(x: number, y: number, dx: number, dy: number): void {
    this.pointerSeen = true;
    this.pointerX = x;
    this.lastPointerAt = this.time;

    const distance = Math.hypot(dx, dy);
    if (distance < 0.6) return;

    const steps = Math.min(4, Math.max(1, Math.ceil(distance / 26)));
    const strength = clamp(0.13 + distance * 0.016, 0.13, 0.55);

    for (let step = 1; step <= steps; step += 1) {
      const px = x - dx + (dx * step) / steps;
      const py = y - dy + (dy * step) / steps;
      this.field.impulse(px, py, strength, 2.35);
    }

    this.energy = Math.min(1, this.energy + distance * 0.013);
  }

  /** A single click sends a stronger circular wave across the scene. */
  splash(x: number, y: number): void {
    this.pointerSeen = true;
    this.pointerX = x;
    this.lastPointerAt = this.time;
    this.field.impulse(x, y, 1.15, 3.1);
    this.energy = 1;
  }

  render(time: number, dt: number, robotRect: RobotRect): void {
    const ctx = this.ctx;
    if (!ctx || this.width < 1) return;

    this.time = time;

    if (dt > 0) {
      this.stepField(dt);
      this.update(dt, time);
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';

    this.drawDust(ctx, time);
    this.drawTokens(ctx, time);
    this.drawRain(ctx, time);
    this.drawCenterHaze(ctx, robotRect);
    this.drawRobot(ctx, time, dt > 0, robotRect);
  }

  // ------------------------------------------------------------- simulation

  private stepField(dt: number): void {
    this.rippleCarry = Math.min(this.rippleCarry + dt * 1000, RIPPLE_STEP_MS * 4);

    let steps = 0;
    while (this.rippleCarry >= RIPPLE_STEP_MS && steps < 3) {
      this.field.step();
      this.rippleCarry -= RIPPLE_STEP_MS;
      steps += 1;
    }
  }

  private update(dt: number, time: number): void {
    for (const column of this.columns) {
      if (!column.active) continue;

      column.y += column.speed * dt;
      if (column.y - column.length > this.rows + 2) {
        column.y = -column.length - Math.random() * 10;
        column.length = 7 + Math.floor(Math.random() * 17);
        column.speed = 4.5 + Math.random() * 10.5;
        column.alpha = 0.55 + Math.random() * 0.4;
      }
    }

    for (const token of this.tokens) {
      token.y += token.speed * dt;
      if (token.y > this.height + 34) {
        token.y = -24 - Math.random() * 80;
        token.x = this.width * (0.05 + Math.random() * 0.9);
        token.speed = 9 + Math.random() * 16;
        token.seed = randomSeed();
      }
    }

    this.energy *= Math.exp(-dt * 1.9);

    if (time >= this.nextBlinkAt) {
      this.blinkStartedAt = time;
      this.nextBlinkAt = time + 2.7 + Math.random() * 3.7;
    }

    if (time >= this.nextDripAt) {
      let x = this.width * Math.random();
      let y = this.height * Math.random();

      // Prefer the open edges so the centrepiece stays calm between gestures.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        x = this.width * Math.random();
        y = this.height * Math.random();
        if (this.centerMask(x, y) > 0.55) break;
      }

      this.field.impulse(x, y, 0.28 + Math.random() * 0.26, 2 + Math.random() * 1.5);
      this.nextDripAt = time + 1.3 + Math.random() * 2.5;
    }

    let targetX = 0;

    if (this.pointerSeen && time - this.lastPointerAt < 2.6 && this.robotCenterX > 0) {
      targetX = clamp((this.pointerX - this.robotCenterX) / Math.max(150, this.width * 0.26), -1, 1);
    }

    const blend = 1 - Math.exp(-dt * 9);
    this.lookNX += (targetX - this.lookNX) * blend;
  }

  private buildLayers(): void {
    this.columns = [];

    for (let col = 0; col < this.cols; col += 1) {
      const active = Math.random() < 0.78;
      const length = 7 + Math.floor(Math.random() * 17);
      const tone = RAIN_TONES[Math.floor(Math.random() * RAIN_TONES.length)] ?? 'mint';

      this.columns.push({
        index: col,
        active,
        y: active ? Math.random() * (this.rows + length * 2) - length * 1.5 : -100,
        speed: 4.5 + Math.random() * 10.5,
        length,
        tone,
        alpha: 0.55 + Math.random() * 0.4,
        seed: randomSeed(),
      });
    }

    const dustCount = Math.min(230, Math.floor((this.width * this.height) / 6800));
    this.dust = Array.from({ length: dustCount }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      seed: randomSeed(),
      tone: Math.random() < 0.72 ? 'teal' : 'mint',
    }));

    this.tokens = TOKEN_TEXTS.map((text) => {
      const toneRoll = Math.random();
      const tone: InkName = toneRoll < 0.68 ? 'teal' : toneRoll < 0.9 ? 'green' : 'amber';

      return {
        text,
        x: this.width * (0.04 + Math.random() * 0.92),
        y: Math.random() * this.height,
        speed: 9 + Math.random() * 16,
        size: this.rainFontPx * (0.78 + Math.random() * 0.22),
        tone,
        alpha: 0.24 + Math.random() * 0.22,
        seed: randomSeed(),
      };
    });
  }

  // ---------------------------------------------------------------- helpers

  private centerMask(x: number, y: number): number {
    const rx = Math.min(this.width * 0.36, 440);
    const ry = Math.min(this.height * 0.4, 345);
    const nx = (x - this.width * 0.5) / rx;
    const ny = (y - this.height * 0.5) / ry;
    const distance = Math.sqrt(nx * nx + ny * ny);

    return 0.13 + 0.87 * smoothstep(0.72, 1.36, distance);
  }

  private applyWater(x: number, y: number, maxX: number, maxY: number): void {
    const gradient = this.field.gradient(x, y);
    this.offX = clamp(gradient.x * 128, -maxX, maxX);
    this.offY = clamp(gradient.y * 104, -maxY, maxY);
  }

  // ---------------------------------------------------------------- drawing

  private drawCenterHaze(ctx: CanvasRenderingContext2D, robotRect: RobotRect): void {
    if (robotRect.width < 2 || robotRect.height < 2) return;

    const cx = robotRect.x + robotRect.width / 2;
    const cy = robotRect.y + robotRect.height * 0.48;
    const rx = Math.min(Math.max(robotRect.width * 0.6, 280), 580);
    const ry = Math.min(Math.max(robotRect.height * 0.82, 220), 420);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);

    const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    haze.addColorStop(0, 'rgba(2, 14, 13, 0.82)');
    haze.addColorStop(0.45, 'rgba(3, 19, 17, 0.62)');
    haze.addColorStop(0.78, 'rgba(3, 19, 17, 0.24)');
    haze.addColorStop(1, 'rgba(3, 19, 17, 0)');

    ctx.fillStyle = haze;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawDust(ctx: CanvasRenderingContext2D, time: number): void {
    const size = Math.max(10, this.rainFontPx * 0.86);
    ctx.font = `400 ${size}px ${MONO_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const speck of this.dust) {
      const epoch = Math.floor(time * 0.22 + speck.seed * 0.0001);
      const hash = hashInt(speck.seed, 11, epoch);
      const char = GLYPHS[hash % GLYPHS.length] ?? '.';
      const twinkle = 0.5 + 0.5 * Math.sin(time * 0.6 + (speck.seed % 1000) * 0.01);
      const alpha = (0.055 + 0.055 * twinkle) * this.centerMask(speck.x, speck.y);

      this.applyWater(speck.x, speck.y, this.cellW * 0.8, this.cellH * 0.7);
      ctx.fillStyle = ink(speck.tone, alpha);
      ctx.fillText(char, speck.x + this.offX, speck.y + this.offY);
    }
  }

  private drawTokens(ctx: CanvasRenderingContext2D, time: number): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const token of this.tokens) {
      const x = token.x + Math.sin(time * 0.35 + (token.seed % 100) * 0.07) * 14;
      const y = token.y;
      const alpha = token.alpha * this.centerMask(x, y);
      if (alpha < 0.015) continue;

      this.applyWater(x, y, this.cellW * 1.1, this.cellH * 0.85);
      ctx.font = `400 ${token.size.toFixed(1)}px ${MONO_STACK}`;
      ctx.fillStyle = ink(token.tone, alpha);
      ctx.fillText(token.text, x + this.offX, y + this.offY);
    }
  }

  private drawRain(ctx: CanvasRenderingContext2D, time: number): void {
    const cw = this.cellW;
    const ch = this.cellH;

    ctx.font = `400 ${this.rainFontPx}px ${MONO_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const column of this.columns) {
      if (!column.active) continue;

      const headRow = Math.floor(column.y);
      const length = column.length;
      const colSeed = column.seed;

      for (let trail = 0; trail < length; trail += 1) {
        const row = headRow - trail;
        if (row < -1 || row > this.rows) continue;

        if (
          trail > 1 &&
          (hashInt(colSeed, row, Math.floor(time * 1.7 + colSeed * 0.0001)) & 15) === 0
        ) {
          continue;
        }

        const baseX = (column.index + 0.5) * cw;
        const baseY = (row + 0.5) * ch;

        this.applyWater(baseX, baseY, cw * 1.25, ch * 0.9);

        const x = baseX + this.offX;
        const y = baseY + this.offY;
        const mask = this.centerMask(x, y);

        let alpha: number;
        let color: InkName;
        let char: string;

        if (trail === 0) {
          const epoch = Math.floor(time * 13 + colSeed * 0.001);
          char = GLYPHS[hashInt(column.index + 31, row + 17, epoch) % GLYPHS.length] ?? '0';
          alpha = column.alpha * mask;
          color = column.tone === 'amber' ? 'amber' : 'white';
        } else {
          const epoch = Math.floor(time * 1.9 + colSeed * 0.0037 + row * 0.13);
          char = GLYPHS[hashInt(column.index + 31, row + 17, epoch) % GLYPHS.length] ?? '0';
          const falloff = Math.pow(1 - trail / length, 1.14);
          alpha = 0.84 * falloff * column.alpha * mask;
          color = trail === 1 && column.tone !== 'amber' ? 'bright' : column.tone;
        }

        if (alpha < 0.012) continue;

        ctx.fillStyle = ink(color, alpha);
        ctx.fillText(char, x, y);
      }
    }
  }

  private drawRobot(
    ctx: CanvasRenderingContext2D,
    time: number,
    animated: boolean,
    robotRect: RobotRect,
  ): void {
    if (robotRect.width < 2 || robotRect.height < 2) return;

    const fontSize = Math.max(
      7,
      Math.min(
        32,
        Math.min(
          robotRect.width / (ART_COLS * CHAR_RATIO),
          robotRect.height / (ART_HEIGHT * LINE_RATIO),
        ),
      ),
    );
    const cw = fontSize * CHAR_RATIO;
    const ch = fontSize * LINE_RATIO;
    const originX = robotRect.x + robotRect.width / 2 - (ART_COLS * cw) / 2;
    const originY = robotRect.y + robotRect.height / 2 - (ART_HEIGHT * ch) / 2;

    this.robotCenterX = robotRect.x + robotRect.width / 2;

    const bob = animated ? Math.sin(time * 1.2) * fontSize * 0.075 : 0;

    ctx.font = `700 ${fontSize.toFixed(2)}px ${MONO_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';

    const put = (artCol: number, artRow: number, char: string, color: string) => {
      const baseX = originX + (artCol + 0.5) * cw;
      const baseY = originY + (artRow + 0.5) * ch + bob;

      this.applyWater(baseX, baseY, cw * 0.36, ch * 0.25);
      ctx.fillStyle = color;
      ctx.fillText(char, baseX + this.offX, baseY + this.offY);
    };

    // 1. Structural glyphs (head, screen frame, base).
    const lineInk = ink('mint', 0.9);
    const frameInk = ink('frame', 0.88);

    for (const glyph of ART_GLYPHS) {
      if (glyph.tone !== 'line' && glyph.tone !== 'dim') continue;
      put(glyph.col, glyph.row, glyph.char, glyph.tone === 'line' ? lineInk : frameInk);
    }

    // 2. Amber ears and green badge, with a restrained phosphor glow.
    ctx.shadowColor = 'rgba(255, 190, 88, 0.55)';
    ctx.shadowBlur = fontSize * this.dpr * 0.55;
    const earInk = ink('amber', 0.86);
    for (const glyph of ART_GLYPHS) {
      if (glyph.tone === 'ear') put(glyph.col, glyph.row, glyph.char, earInk);
    }

    ctx.shadowColor = 'rgba(108, 255, 166, 0.5)';
    ctx.shadowBlur = fontSize * this.dpr * 0.5;
    const badgeInk = ink('green', 0.92);
    for (const glyph of ART_GLYPHS) {
      if (glyph.tone === 'badge') put(glyph.col, glyph.row, glyph.char, badgeInk);
    }

    // 3. Antenna bulb, gently pulsing.
    const pulse = animated ? 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(time * 2.6)) : 1;
    ctx.shadowColor = 'rgba(255, 185, 76, 0.75)';
    ctx.shadowBlur = fontSize * this.dpr * 1.05 * pulse;
    const bulbInk = ink('amber', 0.95 * pulse);
    for (const glyph of ART_GLYPHS) {
      if (glyph.tone === 'bulb') put(glyph.col, glyph.row, glyph.char, bulbInk);
    }

    // 4. Eyes: solid amber blocks with a two-by-two dark pupil that tracks the pointer.
    const blinkAge = time - this.blinkStartedAt;
    const blinking = animated && blinkAge >= 0 && blinkAge < 0.15;

    ctx.shadowColor = 'rgba(255, 188, 82, 0.62)';
    ctx.shadowBlur = fontSize * this.dpr * 0.72;

    if (blinking) {
      const lidInk = ink('amber', 0.94);
      for (const eyeCol of [EYE_LEFT_COL, EYE_RIGHT_COL]) {
        for (let col = 0; col < EYE_COLS; col += 1) {
          put(eyeCol + col, EYE_TOP_ROW + 2, '▄', lidInk);
        }
      }
    } else {
      const eyeInk = ink('amber', 0.96);
      const pupilCol = clamp(Math.round(2 + this.lookNX * 2.8), 0, EYE_COLS - 2);
      const pupilRow = 1;

      for (const eyeCol of [EYE_LEFT_COL, EYE_RIGHT_COL]) {
        for (let row = 0; row < EYE_ROWS; row += 1) {
          for (let col = 0; col < EYE_COLS; col += 1) {
            const inPupil =
              col >= pupilCol &&
              col < pupilCol + 2 &&
              row >= pupilRow &&
              row < pupilRow + 2;

            if (inPupil) continue;
            put(eyeCol + col, EYE_TOP_ROW + row, '█', eyeInk);
          }
        }
      }
    }

    // 5. Mouth: a small luminous equalizer that gets livelier while the pointer stirs.
    ctx.shadowColor = 'rgba(102, 255, 164, 0.52)';
    ctx.shadowBlur = fontSize * this.dpr * 0.52;
    const mouthInk = ink('green', 0.9);
    const phase = animated ? time : 0;

    for (let index = 0; index < MOUTH_BARS; index += 1) {
      const u = ((index + 0.5) / MOUTH_BARS) * 2 - 1;
      const envelope = Math.pow(Math.max(0, Math.cos((u * Math.PI) / 2)), 0.8);
      const wave = Math.sin(phase * 3.4 + index * 0.82) * Math.cos(phase * 1.37 - index * 0.29);
      const amplitude = clamp(
        0.34 + envelope * (0.38 + 0.25 * wave) + this.energy * (0.22 + 0.25 * envelope),
        0.2,
        1,
      );
      const level = clamp(Math.round(amplitude * 8), 1, 8);
      const char = BLOCK_BARS[level - 1] ?? '▁';

      put(MOUTH_COL + index, MOUTH_ROW, char, mouthInk);
    }

    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  }
}
