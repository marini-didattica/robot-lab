<script lang="ts">
  import { formatNumber } from '@/lib/engine';

  export type BubbleAlign = 'left' | 'center' | 'right';

  interface Props {
    A: number;
    B: number;
    /** Increment to replay the pop animation on that slot. */
    pulseA?: number;
    pulseB?: number;
    align?: BubbleAlign;
    /** Distance in px from the bubble edge to the robot centre line. */
    tailOffset?: number;
  }

  let {
    A,
    B,
    pulseA = 0,
    pulseB = 0,
    align = 'center',
    tailOffset = 0,
  }: Props = $props();

  const tailStyle = $derived(
    align === 'left'
      ? `left:${tailOffset}px`
      : align === 'right'
        ? `right:${tailOffset}px`
        : 'left:50%',
  );
</script>

<div
  class="memory-bubble"
  class:align-left={align === 'left'}
  class:align-right={align === 'right'}
  role="group"
  aria-label={`Memoria del robot: A uguale ${A}, B uguale ${B}`}
  data-testid="memory-bubble"
>
  <div class="cloud" aria-hidden="true">
    <span class="puff puff-1"></span>
    <span class="puff puff-2"></span>
    <span class="puff puff-3"></span>
    <div class="cloud-body">
      <div class="slot slot-a">
        <span class="slot-badge">A</span>
        {#key pulseA}
          <span class="slot-value" class:just-pulsed={pulseA > 0}>{formatNumber(A)}</span>
        {/key}
      </div>
      <span class="divider"></span>
      <div class="slot slot-b">
        <span class="slot-badge">B</span>
        {#key pulseB}
          <span class="slot-value" class:just-pulsed={pulseB > 0}>{formatNumber(B)}</span>
        {/key}
      </div>
    </div>
  </div>

  <div class="tail" style={tailStyle} aria-hidden="true">
    <span class="dot dot-1"></span>
    <span class="dot dot-2"></span>
    <span class="dot dot-3"></span>
  </div>
</div>

<style>
  .memory-bubble {
    --bubble-fill: var(--bubble-bg, #041b18);
    --bubble-edge: var(--bubble-border, #6ff5d6);
    --bubble-ink: var(--bubble-text, #e4fff8);
    position: absolute;
    z-index: 6;
    left: 50%;
    bottom: calc(100% + var(--bubble-gap, 19px));
    transform: translateX(-50%);
    font-family: var(--font-code);
    pointer-events: none;
    user-select: none;
  }

  .memory-bubble.align-left {
    left: 0;
    transform: none;
  }

  .memory-bubble.align-right {
    left: auto;
    right: 0;
    transform: none;
  }

  .cloud {
    position: relative;
    /* An outline around the union of pill + puffs turns the pill into a cloud. */
    filter:
      drop-shadow(1.25px 0 0 var(--bubble-edge))
      drop-shadow(-1.25px 0 0 var(--bubble-edge))
      drop-shadow(0 1.25px 0 var(--bubble-edge))
      drop-shadow(0 -1.25px 0 var(--bubble-edge))
      drop-shadow(0 0 10px rgb(104 245 214 / 0.22))
      drop-shadow(0 6px 10px rgb(0 0 0 / 0.55));
  }

  .cloud-body {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 9.5rem;
    padding: 0.46rem 0.8rem 0.46rem 0.7rem;
    border-radius: 999px;
    background: var(--bubble-fill);
    color: var(--bubble-ink);
  }

  .puff {
    position: absolute;
    z-index: 0;
    display: block;
    border-radius: 50%;
    background: var(--bubble-fill);
  }

  .puff-1 {
    top: -0.58rem;
    left: 0.95rem;
    width: 1.6rem;
    height: 1.6rem;
  }

  .puff-2 {
    top: -0.86rem;
    right: 1rem;
    width: 2.15rem;
    height: 2.15rem;
  }

  .puff-3 {
    top: 0.5rem;
    left: -0.32rem;
    width: 1.05rem;
    height: 1.05rem;
  }

  .slot {
    display: inline-flex;
    align-items: center;
    gap: 0.38rem;
    min-width: 3.1rem;
  }

  .slot-badge {
    display: inline-grid;
    place-items: center;
    width: 1.24rem;
    height: 1.24rem;
    border-radius: 0.36rem;
    color: #031512;
    font-size: 0.7rem;
    font-weight: 700;
    line-height: 1;
  }

  .slot-a .slot-badge {
    background: var(--color-warning);
    box-shadow: 0 0 12px -2px color-mix(in oklch, var(--color-warning) 55%, transparent);
  }

  .slot-b .slot-badge {
    background: var(--color-info);
    box-shadow: 0 0 12px -2px color-mix(in oklch, var(--color-info) 55%, transparent);
  }

  .slot-value {
    display: inline-block;
    min-width: 1.1ch;
    color: var(--bubble-ink);
    font-size: 0.98rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
    line-height: 1.2;
  }

  .slot-value.just-pulsed {
    animation: slot-pop 480ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .divider {
    width: 1px;
    height: 1.15rem;
    background: color-mix(in oklch, var(--bubble-edge) 32%, transparent);
  }

  .tail {
    position: absolute;
    top: 100%;
    width: 0;
    height: 0;
  }

  .dot {
    position: absolute;
    display: block;
    border: 1.4px solid var(--bubble-edge);
    border-radius: 50%;
    background: var(--bubble-fill);
    box-shadow: 0 0 8px rgb(104 245 214 / 0.25);
  }

  .dot-1 {
    top: 2px;
    left: -5.5px;
    width: 11px;
    height: 11px;
  }

  .dot-2 {
    top: 12px;
    left: -6px;
    width: 8px;
    height: 8px;
  }

  .dot-3 {
    top: 20px;
    left: -5.5px;
    width: 6px;
    height: 6px;
  }

  @keyframes slot-pop {
    0% {
      transform: scale(1);
    }
    40% {
      transform: scale(1.38);
      color: var(--color-warning);
      text-shadow: 0 0 12px color-mix(in oklch, var(--color-warning) 65%, transparent);
    }
    100% {
      transform: scale(1);
    }
  }

  @media (max-width: 640px) {
    .cloud-body {
      min-width: 8.1rem;
      gap: 0.35rem;
      padding: 0.38rem 0.65rem 0.38rem 0.55rem;
    }

    .puff-2 {
      top: -0.72rem;
      right: 0.8rem;
      width: 1.8rem;
      height: 1.8rem;
    }

    .puff-1 {
      top: -0.48rem;
      left: 0.8rem;
      width: 1.35rem;
      height: 1.35rem;
    }

    .slot {
      min-width: 2.55rem;
      gap: 0.3rem;
    }

    .slot-badge {
      width: 1.08rem;
      height: 1.08rem;
      font-size: 0.64rem;
    }

    .slot-value {
      font-size: 0.9rem;
    }
  }
</style>
