<script lang="ts">
  // Top-down robot facing "up" in its own coordinates. The game rotates it
  // around the centre to match the current direction.
  let { class: className = '' }: { class?: string } = $props();
</script>

<svg
  class="robot-sprite {className}"
  viewBox="0 0 100 100"
  fill="none"
  xmlns="http://www.w3.org/2000/svg"
  aria-hidden="true"
>
  <defs>
    <linearGradient id="robot-body-gradient" x1="50" y1="20" x2="50" y2="84" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#11524a" />
      <stop offset="0.55" stop-color="#0a3732" />
      <stop offset="1" stop-color="#051e1b" />
    </linearGradient>
    <linearGradient id="robot-visor-gradient" x1="50" y1="28" x2="50" y2="55" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#010908" />
      <stop offset="1" stop-color="#031512" />
    </linearGradient>
  </defs>

  <!-- Antenna -->
  <path d="M50 23V12" stroke="#8affea" stroke-width="3.6" stroke-linecap="round" />
  <circle cx="50" cy="9.5" r="6" fill="#ffd27a" stroke="#8affea" stroke-width="3" />
  <circle cx="48" cy="7.5" r="1.8" fill="#fff6dc" />

  <!-- Treads -->
  <rect x="4" y="27" width="16" height="54" rx="8" fill="#031412" stroke="#6cead0" stroke-width="3" />
  <rect x="80" y="27" width="16" height="54" rx="8" fill="#031412" stroke="#6cead0" stroke-width="3" />
  <g stroke="#4b998e" stroke-width="2.6" stroke-linecap="round">
    <path d="M9 38h6" />
    <path d="M9 48h6" />
    <path d="M9 58h6" />
    <path d="M9 68h6" />
    <path d="M85 38h6" />
    <path d="M85 48h6" />
    <path d="M85 58h6" />
    <path d="M85 68h6" />
  </g>

  <!-- Body -->
  <rect x="16" y="20" width="68" height="64" rx="21" fill="url(#robot-body-gradient)" stroke="#a8fff0" stroke-width="4" />
  <path d="M28 28Q50 22 72 28" stroke="#d8fff5" stroke-opacity="0.42" stroke-width="3" stroke-linecap="round" />

  <!-- Visor and eyes -->
  <rect x="25" y="28.5" width="50" height="26" rx="13" fill="url(#robot-visor-gradient)" stroke="#6ff5d6" stroke-width="2.4" />
  <circle cx="38.5" cy="41.5" r="6.2" fill="#ffd27a" fill-opacity="0.16" />
  <circle cx="61.5" cy="41.5" r="6.2" fill="#ffd27a" fill-opacity="0.16" />
  <circle cx="38.5" cy="41.5" r="5.2" fill="#ffd27a" />
  <circle cx="61.5" cy="41.5" r="5.2" fill="#ffd27a" />
  <circle cx="40.2" cy="39.8" r="1.7" fill="#fff6dc" />
  <circle cx="63.2" cy="39.8" r="1.7" fill="#fff6dc" />

  <!-- Little side lights -->
  <circle cx="29" cy="58" r="2.3" fill="#ff8a95" />
  <circle cx="71" cy="58" r="2.3" fill="#ff8a95" />

  <!-- Chest panel -->
  <rect x="34" y="60" width="32" height="16" rx="6.5" fill="#031614" stroke="#6ff5d6" stroke-width="2.8" />
  <circle cx="42" cy="68" r="2.5" fill="#6fe8ff" />
  <circle cx="50" cy="68" r="2.5" fill="#ffd27a" />
  <circle cx="58" cy="68" r="2.5" fill="#82ffa6" />
</svg>

<style>
  .robot-sprite {
    width: 100%;
    height: 100%;
    overflow: visible;
  }
</style>
