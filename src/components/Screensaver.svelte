<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { ScreensaverScene, type RobotRect } from '@/lib/screensaver';

  type OverlayMode = 'entry' | 'screensaver';

  let overlayEl: HTMLDivElement | undefined = $state();
  let screenEl: HTMLDivElement | undefined = $state();
  let canvasEl: HTMLCanvasElement | undefined = $state();
  let robotSlotEl: HTMLDivElement | undefined = $state();
  let actionButton: HTMLButtonElement | undefined = $state();

  // The overlay is server-rendered visible as the entry page for Robot Lab.
  let mode = $state<OverlayMode>('entry');
  let visible = $state(true);
  let ready = $state(false);
  let closing = $state(false);
  let prefersReduced = $state(false);
  let clock = $state('--:--:--');

  const clockFormatter = new Intl.DateTimeFormat('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  let scene: ScreensaverScene | null = null;
  let opened = false;
  let rafId = 0;
  let lastFrame = 0;
  let elapsed = 0;
  let clockTimer: number | null = null;
  let closeTimer: number | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let motionQuery: MediaQueryList | null = null;
  let returnFocus: HTMLElement | null = null;

  const pointer = { x: 0, y: 0, seen: false };

  function updateClock() {
    clock = clockFormatter.format(new Date());
  }

  function measureRobot(): RobotRect {
    if (!canvasEl || !robotSlotEl) return { x: 0, y: 0, width: 0, height: 0 };

    const canvasRect = canvasEl.getBoundingClientRect();
    const slotRect = robotSlotEl.getBoundingClientRect();

    return {
      x: slotRect.left - canvasRect.left,
      y: slotRect.top - canvasRect.top,
      width: slotRect.width,
      height: slotRect.height,
    };
  }

  function stopLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function renderStatic() {
    scene?.render(0, 0, measureRobot());
  }

  function resizeScene() {
    if (!opened || !scene || !screenEl) return;

    const rect = screenEl.getBoundingClientRect();
    scene.resize(rect.width, rect.height, window.devicePixelRatio || 1);

    if (prefersReduced) renderStatic();
  }

  function startLoop() {
    stopLoop();
    if (!opened || !scene || prefersReduced) return;

    lastFrame = performance.now();
    elapsed = 0;

    const frame = (now: number) => {
      if (!opened || !scene) return;

      const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
      lastFrame = now;
      elapsed += dt;

      scene.render(elapsed, dt, measureRobot());
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
  }

  function restartSimulation() {
    if (!opened || !scene) return;

    stopLoop();
    resizeScene();
    scene.reset(prefersReduced);

    if (prefersReduced) {
      renderStatic();
    } else {
      startLoop();
    }
  }

  /** Keep the page behind the overlay out of the tab order and accessibility tree. */
  function setBackgroundInert(value: boolean) {
    if (typeof document === 'undefined') return;

    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      // Astro wraps islands in <astro-island>, so skip the whole branch that holds the overlay.
      if (child === overlayEl || (overlayEl && child.contains(overlayEl))) continue;
      child.inert = value;
    }
  }

  function activateOverlay() {
    if (!overlayEl || !screenEl || !canvasEl) return;

    opened = true;
    closing = false;
    document.documentElement.classList.add('screensaver-open');
    setBackgroundInert(true);

    updateClock();
    if (clockTimer === null) clockTimer = window.setInterval(updateClock, 1000);

    resizeScene();
    scene?.reset(prefersReduced);
    renderStatic();
    startLoop();

    ready = true;
    void tick().then(() => {
      if (opened && !closing) actionButton?.focus({ preventScroll: true });
    });

    // Canvas text uses Fira Code; redraw the static frame once the face is ready.
    void document.fonts?.ready.then(() => {
      if (!opened || !scene) return;
      if (prefersReduced) {
        resizeScene();
        renderStatic();
      }
    });
  }

  async function openScreensaver(trigger: HTMLElement | null = null) {
    if (opened || closing) return;

    returnFocus = trigger;
    mode = 'screensaver';
    ready = false;
    closing = false;
    visible = true;

    await tick();
    if (!visible || !overlayEl) return;

    if (!scene && canvasEl) scene = new ScreensaverScene(canvasEl);
    activateOverlay();
  }

  function dismissOverlay(kind: 'enter' | 'close') {
    if (!opened || closing) return;

    closing = true;
    stopLoop();

    const finish = async () => {
      if (closeTimer !== null) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }

      visible = false;
      ready = false;
      closing = false;
      opened = false;
      pointer.seen = false;

      document.documentElement.classList.remove('screensaver-open');
      setBackgroundInert(false);

      if (clockTimer !== null) {
        clearInterval(clockTimer);
        clockTimer = null;
      }

      const focusTarget = kind === 'enter' ? document.getElementById('main') : returnFocus;
      returnFocus = null;

      await tick();
      if (focusTarget instanceof HTMLElement && focusTarget.isConnected) {
        focusTarget.focus({ preventScroll: true });
      }
    };

    if (prefersReduced) {
      void finish();
      return;
    }

    closeTimer = window.setTimeout(() => {
      void finish();
    }, 280);
  }

  function enterSite() {
    dismissOverlay('enter');
  }

  function closeScreensaver() {
    dismissOverlay('close');
  }

  function handleActionButton() {
    if (mode === 'entry') {
      enterSite();
    } else {
      closeScreensaver();
    }
  }

  // ---------------------------------------------------------------- pointer

  function localPoint(event: PointerEvent): { x: number; y: number } | null {
    if (!screenEl) return null;

    const rect = screenEl.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  function updateSpotlight(x: number, y: number) {
    screenEl?.style.setProperty('--mx', `${x}px`);
    screenEl?.style.setProperty('--my', `${y}px`);
  }

  function handlePointerMove(event: PointerEvent) {
    if (!opened || !screenEl) return;

    const point = localPoint(event);
    if (!point) return;

    updateSpotlight(point.x, point.y);

    const dx = pointer.seen ? point.x - pointer.x : 0;
    const dy = pointer.seen ? point.y - pointer.y : 0;

    pointer.x = point.x;
    pointer.y = point.y;
    pointer.seen = true;

    if (!prefersReduced) scene?.stir(point.x, point.y, dx, dy);
  }

  function handlePointerDown(event: PointerEvent) {
    if (!opened) return;

    const point = localPoint(event);
    if (!point) return;

    updateSpotlight(point.x, point.y);

    const target = event.target;
    const onButton = target instanceof Element && target.closest('button');
    const wasSeen = pointer.seen;
    const dx = wasSeen ? point.x - pointer.x : 0;
    const dy = wasSeen ? point.y - pointer.y : 0;

    pointer.x = point.x;
    pointer.y = point.y;
    pointer.seen = true;

    // On the entry page any primary click or touch enters the game.
    if (mode === 'entry') {
      if (event.button === 0) enterSite();
      return;
    }

    if (prefersReduced || onButton) return;

    scene?.stir(point.x, point.y, dx, dy);
    scene?.splash(point.x, point.y);
  }

  function handlePointerLeave() {
    pointer.seen = false;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (!opened || closing || event.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (mode === 'entry') {
      if (
        event.key === 'Shift' ||
        event.key === 'Control' ||
        event.key === 'Alt' ||
        event.key === 'Meta'
      ) {
        return;
      }

      event.preventDefault();
      enterSite();
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      closeScreensaver();
      return;
    }

    if (event.key === 'Tab') {
      event.preventDefault();
      actionButton?.focus({ preventScroll: true });
    }
  }

  // -------------------------------------------------------------- lifecycle

  onMount(() => {
    if (!canvasEl || !screenEl || !overlayEl) return;

    scene = new ScreensaverScene(canvasEl);
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReduced = motionQuery.matches;

    const handleOpenClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('[data-open-screensaver]')) return;

      event.preventDefault();
      void openScreensaver(target.closest<HTMLElement>('[data-open-screensaver]'));
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      prefersReduced = event.matches;
      restartSimulation();
    };

    document.addEventListener('click', handleOpenClick);
    window.addEventListener('keydown', handleKeydown);
    motionQuery.addEventListener('change', handleMotionChange);

    screenEl.addEventListener('pointermove', handlePointerMove);
    screenEl.addEventListener('pointerdown', handlePointerDown);
    screenEl.addEventListener('pointerleave', handlePointerLeave);
    screenEl.addEventListener('pointerenter', handlePointerLeave);

    resizeObserver = new ResizeObserver(() => resizeScene());
    resizeObserver.observe(screenEl);

    // The entry page is already rendered and visible in the static markup.
    if (visible) activateOverlay();

    return () => {
      opened = false;
      stopLoop();
      if (closeTimer !== null) clearTimeout(closeTimer);
      setBackgroundInert(false);
      document.documentElement.classList.remove('screensaver-open');
      document.removeEventListener('click', handleOpenClick);
      window.removeEventListener('keydown', handleKeydown);
      motionQuery?.removeEventListener('change', handleMotionChange);
      screenEl?.removeEventListener('pointermove', handlePointerMove);
      screenEl?.removeEventListener('pointerdown', handlePointerDown);
      screenEl?.removeEventListener('pointerleave', handlePointerLeave);
      screenEl?.removeEventListener('pointerenter', handlePointerLeave);
      resizeObserver?.disconnect();

      if (clockTimer !== null) clearInterval(clockTimer);
    };
  });
</script>

<div
  bind:this={overlayEl}
  class="screensaver"
  class:mode-entry={mode === 'entry'}
  class:is-ready={ready}
  class:is-leaving={closing}
  hidden={!visible}
  role="dialog"
  aria-modal="true"
  aria-labelledby="screensaver-title"
  aria-describedby="screensaver-hint"
>
  <div class="screen" bind:this={screenEl}>
    <canvas bind:this={canvasEl} class="rain" aria-hidden="true"></canvas>
    <div class="spotlight" aria-hidden="true"></div>
    <div class="scanlines" aria-hidden="true"></div>
    <div class="scanbeam" aria-hidden="true"></div>
    <div class="vignette" aria-hidden="true"></div>
    <div class="bezel" aria-hidden="true"></div>

    <header class="hud hud-top">
      <div class="hud-brand">
        <span class="led" aria-hidden="true"></span>
        <span class="brand-name">ROBOT-LAB</span>
        <span class="brand-sep" aria-hidden="true">//</span>
        <span class="brand-sub">{mode === 'entry' ? 'ACCESSO' : 'SALVASCHERMO'}</span>
      </div>
      <button
        bind:this={actionButton}
        class="close-btn"
        type="button"
        onclick={handleActionButton}
        aria-label={mode === 'entry' ? 'Entra in Robot Lab' : 'Chiudi il salvaschermo'}
        title={mode === 'entry' ? 'Entra in Robot Lab' : 'Chiudi il salvaschermo'}
      >
        <span class="key" aria-hidden="true">{mode === 'entry' ? 'INVIO' : 'ESC'}</span>
        <span>{mode === 'entry' ? 'Entra' : 'Esci'}</span>
      </button>
    </header>

    <div class="center-stack">
      <div class="robot-slot" bind:this={robotSlotEl} aria-hidden="true"></div>

      <div class="identity">
        <h2
          id="screensaver-title"
          class="title"
          aria-label="Informatica - Liceo Bertrand Russell"
        >
          <span class="title-main" aria-hidden="true">Informatica<span class="title-cursor"></span></span>
          <span class="title-sub" aria-hidden="true">
            <span class="rule"></span>
            <span class="school">Liceo Bertrand Russell</span>
            <span class="rule rule-right"></span>
          </span>
        </h2>
        <p class="prompt" aria-hidden="true">
          <span class="prompt-user">russell@lab</span><span class="prompt-path">:~$</span>
          <span class="prompt-cmd">benvenuto in laboratorio</span>
          <span class="block-cursor"></span>
        </p>
      </div>
    </div>

    <footer class="hud hud-bottom">
      <p class="hint" id="screensaver-hint">
        <span class="hint-mark" aria-hidden="true">//</span>
        {#if prefersReduced}
          {#if mode === 'entry'}
            <span class="hint-desktop">animazione ridotta · clicca o premi un tasto per entrare</span>
            <span class="hint-touch">tocca per entrare</span>
          {:else}
            <span class="hint-desktop">animazione ridotta attiva · premi ESC per uscire</span>
            <span class="hint-touch">animazione ridotta attiva</span>
          {/if}
        {:else if mode === 'entry'}
          <span class="hint-desktop"
            ><span class="hint-primary">clicca o premi un tasto per entrare</span
            ><span class="hint-extra">{' · '}muovi il mouse per increspare l'acqua</span></span
          >
          <span class="hint-touch">tocca per entrare</span>
        {:else}
          <span class="hint-desktop"
            >muovi il mouse per increspare l'acqua<span class="hint-extra">{' · '}clic per un'onda</span></span
          >
          <span class="hint-touch"
            >trascina per increspare l'acqua<span class="hint-extra">{' · '}tocca per un'onda</span></span
          >
        {/if}
      </p>
      <p class="clock">
        <span class="clock-label">SYS.TIME</span>
        <span class="clock-value">{clock}</span>
      </p>
    </footer>
  </div>
</div>

<style>
  .screensaver {
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    width: 100vw;
    height: 100vh;
    height: 100dvh;
    margin: 0;
    padding: 0;
    overflow: hidden;
    background: #020908;
    color-scheme: dark;
  }

  .screensaver[hidden] {
    display: none;
  }

  .screensaver.mode-entry .screen {
    cursor: pointer;
  }

  .screensaver:not(.is-ready) .screen > * {
    visibility: hidden;
  }

  .screensaver:not(.is-ready) .screen::after {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: rgba(157, 235, 217, 0.55);
    font-family: var(--font-code, ui-monospace, monospace);
    font-size: clamp(0.68rem, 1vw, 0.82rem);
    letter-spacing: 0.08em;
    content: '> avvio del laboratorio_';
  }

  .screensaver.is-ready .screen {
    animation: crt-power 560ms cubic-bezier(0.2, 0.8, 0.25, 1);
  }

  .screensaver.is-ready.is-leaving .screen {
    pointer-events: none;
    animation: crt-power-off 280ms cubic-bezier(0.45, 0.05, 0.55, 0.95) forwards;
  }

  .screen {
    --scr-bg: #020908;
    --scr-text: #d8fff5;
    --scr-mint: #78f7df;
    --scr-amber: #ffd27a;
    --scr-green: #81ffa4;
    --mx: 50%;
    --my: 46%;

    position: relative;
    isolation: isolate;
    width: 100%;
    height: 100%;
    overflow: hidden;
    touch-action: none;
    cursor: crosshair;
    user-select: none;
    -webkit-user-select: none;
    color: var(--scr-text);
    font-family: var(--font-code, ui-monospace, monospace);
    background:
      radial-gradient(ellipse 72% 56% at 50% 44%, rgba(25, 96, 85, 0.36), transparent 68%),
      radial-gradient(ellipse 115% 80% at 50% 112%, rgba(13, 58, 52, 0.5), transparent 64%),
      linear-gradient(180deg, #020b0a 0%, #03100e 48%, #010706 100%);
  }

  .rain {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .spotlight {
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
    background: radial-gradient(
      280px circle at var(--mx) var(--my),
      rgba(124, 255, 230, 0.1),
      rgba(124, 255, 230, 0.035) 42%,
      transparent 72%
    );
    mix-blend-mode: screen;
  }

  .scanlines {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
    background:
      repeating-linear-gradient(
        to right,
        rgba(128, 255, 230, 0.022) 0,
        rgba(128, 255, 230, 0.022) 1px,
        transparent 1px,
        transparent 3px
      ),
      repeating-linear-gradient(
        to bottom,
        rgba(0, 0, 0, 0.24) 0,
        rgba(0, 0, 0, 0.24) 1px,
        transparent 1px,
        transparent 3px
      );
    opacity: 0.74;
  }

  .scanbeam {
    position: absolute;
    top: -26vh;
    left: 0;
    z-index: 3;
    width: 100%;
    height: 24vh;
    pointer-events: none;
    background: linear-gradient(
      to bottom,
      transparent,
      rgba(117, 255, 226, 0.045) 42%,
      rgba(196, 255, 241, 0.085) 50%,
      rgba(117, 255, 226, 0.045) 58%,
      transparent
    );
    animation: scanbeam 9.5s linear infinite;
    will-change: transform;
  }

  .vignette {
    position: absolute;
    inset: 0;
    z-index: 4;
    pointer-events: none;
    background: radial-gradient(
      ellipse at 50% 48%,
      transparent 36%,
      rgba(0, 5, 4, 0.4) 78%,
      rgba(0, 3, 2, 0.84) 100%
    );
  }

  .bezel {
    position: absolute;
    inset: clamp(7px, 1.1vw, 14px);
    z-index: 6;
    pointer-events: none;
    border: 1px solid rgba(126, 255, 227, 0.14);
    border-radius: clamp(12px, 1.5vw, 20px);
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.018),
      inset 0 0 90px rgba(0, 0, 0, 0.3);
  }

  /* ------------------------------------------------------------------ HUD */

  .hud {
    position: absolute;
    right: 0;
    left: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding-right: max(clamp(1.15rem, 3vw, 2.4rem), calc(env(safe-area-inset-right) + 0.85rem));
    padding-left: max(clamp(1.15rem, 3vw, 2.4rem), calc(env(safe-area-inset-left) + 0.85rem));
    color: rgba(157, 235, 217, 0.56);
    font-size: clamp(0.6rem, 0.78vw, 0.72rem);
    line-height: 1.4;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    pointer-events: none;
  }

  .hud-top {
    top: 0;
    padding-top: max(clamp(1.15rem, 2.7vh, 1.8rem), calc(env(safe-area-inset-top) + 0.7rem));
  }

  .hud-bottom {
    bottom: 0;
    padding-bottom: max(clamp(1.05rem, 2.4vh, 1.6rem), calc(env(safe-area-inset-bottom) + 0.65rem));
  }

  .hud-brand {
    display: inline-flex;
    align-items: center;
    gap: 0.55em;
    min-width: 0;
    white-space: nowrap;
  }

  .led {
    flex: none;
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 50%;
    background: var(--scr-green);
    box-shadow: 0 0 10px rgba(129, 255, 164, 0.85);
    animation: led-pulse 2.6s ease-in-out infinite;
  }

  .brand-name {
    color: rgba(224, 255, 247, 0.9);
    font-weight: 700;
    letter-spacing: 0.16em;
  }

  .brand-sep {
    color: rgba(137, 231, 211, 0.28);
  }

  .brand-sub {
    color: rgba(143, 232, 211, 0.52);
  }

  .close-btn {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.6rem;
    padding: 0.42rem 0.72rem;
    border: 1px solid rgba(121, 245, 220, 0.28);
    border-radius: 8px;
    background: rgba(4, 24, 21, 0.52);
    color: rgba(224, 255, 247, 0.92);
    font-family: inherit;
    font-size: clamp(0.62rem, 0.78vw, 0.72rem);
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    cursor: pointer;
    pointer-events: auto;
    backdrop-filter: blur(8px);
    transition:
      background-color 160ms ease,
      border-color 160ms ease,
      box-shadow 160ms ease,
      color 160ms ease;
  }

  .close-btn:hover {
    border-color: rgba(121, 245, 220, 0.62);
    background: rgba(103, 255, 222, 0.12);
    color: #ffffff;
    box-shadow: 0 0 24px rgba(100, 255, 220, 0.16);
  }

  .close-btn:focus-visible {
    outline: 2px solid var(--scr-amber);
    outline-offset: 3px;
  }

  .screensaver.mode-entry .close-btn {
    border-color: rgba(121, 245, 220, 0.56);
    background: rgba(103, 255, 222, 0.1);
    box-shadow:
      0 0 28px -10px rgba(104, 245, 214, 0.65),
      inset 0 1px 0 rgba(255, 255, 255, 0.05);
  }

  .screensaver.mode-entry .close-btn:hover {
    border-color: rgba(160, 255, 234, 0.85);
    background: rgba(103, 255, 222, 0.17);
  }

  .key {
    display: inline-flex;
    align-items: center;
    padding: 0.16rem 0.36rem;
    border: 1px solid rgba(255, 210, 122, 0.38);
    border-radius: 4px;
    background: rgba(255, 210, 122, 0.07);
    color: var(--scr-amber);
    font-size: 0.82em;
    letter-spacing: 0.08em;
  }

  /* --------------------------------------------------------------- centre */

  .center-stack {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: clamp(4rem, 9vh, 5.5rem) 1rem clamp(3.8rem, 8vh, 5rem);
    text-align: center;
    pointer-events: none;
  }

  .robot-slot {
    flex: none;
    width: min(94vw, 760px);
    height: clamp(200px, 40vh, 390px);
  }

  .identity {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-top: clamp(0.05rem, 0.6vh, 0.45rem);
  }

  .title {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: clamp(0.55rem, 1.2vh, 0.85rem);
    margin: 0;
    font-weight: 400;
    line-height: 1;
  }

  .title-main {
    display: inline-block;
    color: #edfffa;
    font-size: clamp(2.25rem, min(6.4vw, 8.4vh), 4.5rem);
    font-weight: 700;
    line-height: 0.98;
    letter-spacing: 0.015em;
    text-shadow:
      0 0 1px rgba(255, 255, 255, 0.5),
      0 0 22px rgba(102, 247, 219, 0.38),
      0 0 64px rgba(64, 214, 186, 0.22);
  }

  .title-cursor {
    display: inline-block;
    width: 0.1em;
    height: 0.78em;
    margin-left: 0.13em;
    vertical-align: baseline;
    background: var(--scr-amber);
    box-shadow: 0 0 18px rgba(255, 205, 113, 0.58);
    animation: blink 1.1s steps(1, end) infinite;
  }

  .title-sub {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(0.65rem, 1.3vw, 1.05rem);
    color: var(--scr-amber);
    font-size: clamp(0.72rem, min(1.45vw, 2.1vh), 1.02rem);
    font-weight: 400;
    line-height: 1.3;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    text-shadow: 0 0 18px rgba(255, 199, 99, 0.3);
  }

  .school {
    white-space: nowrap;
  }

  .rule {
    display: block;
    flex: none;
    width: clamp(1.4rem, 5vw, 4rem);
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(255, 205, 113, 0.56));
  }

  .rule-right {
    transform: scaleX(-1);
  }

  .prompt {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.55em;
    margin-top: clamp(0.55rem, 1.2vh, 0.9rem);
    color: rgba(153, 231, 212, 0.52);
    font-size: clamp(0.66rem, 0.95vw, 0.8rem);
    line-height: 1.5;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }

  .prompt-user {
    color: rgba(128, 255, 174, 0.82);
  }

  .prompt-path {
    margin-left: -0.45em;
    color: rgba(126, 225, 207, 0.45);
  }

  .prompt-cmd {
    color: rgba(214, 255, 245, 0.74);
  }

  .block-cursor {
    display: inline-block;
    width: 0.52em;
    height: 1em;
    margin-left: -0.25em;
    background: rgba(129, 255, 164, 0.86);
    box-shadow: 0 0 10px rgba(129, 255, 164, 0.45);
    animation: blink 1.15s steps(1, end) infinite;
  }

  /* ---------------------------------------------------------- bottom hints */

  .hint {
    min-width: 0;
    margin: 0;
    color: rgba(161, 235, 218, 0.58);
    font-size: clamp(0.64rem, 0.8vw, 0.76rem);
    line-height: 1.5;
    letter-spacing: 0.055em;
    text-align: left;
    text-transform: none;
  }

  .hint-mark {
    margin-right: 0.6em;
    color: rgba(129, 255, 164, 0.58);
  }

  .hint-primary {
    color: rgba(220, 255, 247, 0.86);
  }

  .hint-touch {
    display: none;
  }

  .clock {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.7em;
    margin: 0;
    white-space: nowrap;
  }

  .clock-label {
    color: rgba(157, 235, 217, 0.42);
  }

  .clock-value {
    color: rgba(220, 255, 247, 0.8);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.1em;
  }

  /* -------------------------------------------------------------- motion */

  @keyframes crt-power {
    0% {
      clip-path: inset(48% 0 48% 0);
      opacity: 0;
      filter: brightness(2.4);
    }
    48% {
      clip-path: inset(0 0 0 0);
      opacity: 1;
      filter: brightness(1.35);
    }
    100% {
      clip-path: inset(0 0 0 0);
      opacity: 1;
      filter: brightness(1);
    }
  }

  @keyframes crt-power-off {
    0% {
      clip-path: inset(0 0 0 0);
      opacity: 1;
      filter: brightness(1);
      transform: scale(1);
    }
    55% {
      clip-path: inset(0 0 0 0);
      opacity: 1;
      filter: brightness(1.7);
      transform: scale(1.015, 0.012);
    }
    100% {
      clip-path: inset(49.6% 0 49.6% 0);
      opacity: 0;
      filter: brightness(2.6);
      transform: scale(0.55, 0.002);
    }
  }

  @keyframes scanbeam {
    from {
      transform: translate3d(0, 0, 0);
    }
    to {
      transform: translate3d(0, 154vh, 0);
    }
  }

  @keyframes blink {
    0%,
    54% {
      opacity: 1;
    }
    55%,
    100% {
      opacity: 0;
    }
  }

  @keyframes led-pulse {
    0%,
    100% {
      opacity: 1;
      box-shadow: 0 0 10px rgba(129, 255, 164, 0.85);
    }
    50% {
      opacity: 0.55;
      box-shadow: 0 0 4px rgba(129, 255, 164, 0.45);
    }
  }

  /* ----------------------------------------------------------- responsive */

  @media (pointer: coarse) {
    .hint-desktop {
      display: none;
    }

    .hint-touch {
      display: inline;
    }
  }

  @media (max-width: 860px) {
    .hint-extra {
      display: none;
    }
  }

  @media (max-width: 700px) {
    .robot-slot {
      width: min(92vw, 560px);
      height: clamp(180px, 31vh, 285px);
    }

    .center-stack {
      padding-right: 0.75rem;
      padding-left: 0.75rem;
    }
  }

  @media (max-width: 620px) {
    .hud {
      font-size: 0.6rem;
      letter-spacing: 0.12em;
    }

    .brand-sub {
      display: none;
    }

    .brand-sep {
      display: none;
    }

    .hud-bottom {
      justify-content: center;
    }

    .hint {
      text-align: center;
      white-space: nowrap;
    }

    .hint-extra {
      display: none;
    }

    .clock {
      display: none;
    }

    .title-sub {
      gap: 0.55rem;
      letter-spacing: 0.14em;
    }

    .rule {
      width: clamp(0.9rem, 5vw, 1.4rem);
    }

    .prompt {
      font-size: 0.62rem;
      gap: 0.42em;
    }

    .prompt-path {
      margin-left: -0.34em;
    }
  }

  @media (max-width: 350px) {
    .key {
      display: none;
    }

    .prompt {
      display: none;
    }
  }

  @media (max-height: 640px) {
    .center-stack {
      padding-top: 3.3rem;
      padding-bottom: 2.9rem;
    }

    .robot-slot {
      height: clamp(140px, 33vh, 270px);
    }

    .title-main {
      font-size: clamp(1.8rem, min(6vw, 9vh), 3.3rem);
    }

    .title-sub {
      font-size: clamp(0.62rem, min(1.5vw, 2.4vh), 0.84rem);
    }

    .prompt {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .screen,
    .screensaver.is-ready .screen,
    .screensaver.is-ready.is-leaving .screen {
      animation: none;
    }

    .scanbeam {
      display: none;
    }

    .led,
    .title-cursor,
    .block-cursor {
      animation: none;
      opacity: 1;
    }
  }
</style>
