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
      <stop offset="0" stop-color="#ffffff" />
      <stop offset="0.55" stop-color="#e6f6fe" />
      <stop offset="1" stop-color="#b9e4f8" />
    </linearGradient>
    <linearGradient id="robot-visor-gradient" x1="50" y1="28" x2="50" y2="55" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#1e293b" />
      <stop offset="1" stop-color="#0b1220" />
    </linearGradient>
  </defs>

  <!-- Antenna -->
  <path d="M50 23V12" stroke="#0f172a" stroke-width="4" stroke-linecap="round" />
  <circle cx="50" cy="9.5" r="6" fill="#fbbf24" stroke="#0f172a" stroke-width="3.5" />
  <circle cx="48" cy="7.5" r="1.8" fill="#fff7cc" />

  <!-- Treads -->
  <rect x="4" y="27" width="16" height="54" rx="8" fill="#1e293b" stroke="#0f172a" stroke-width="3.5" />
  <rect x="80" y="27" width="16" height="54" rx="8" fill="#1e293b" stroke="#0f172a" stroke-width="3.5" />
  <g stroke="#64748b" stroke-width="2.6" stroke-linecap="round">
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
  <rect x="16" y="20" width="68" height="64" rx="21" fill="url(#robot-body-gradient)" stroke="#0f172a" stroke-width="4" />
  <path d="M28 28Q50 22 72 28" stroke="#ffffff" stroke-opacity="0.9" stroke-width="3" stroke-linecap="round" />

  <!-- Visor and eyes -->
  <rect x="25" y="28.5" width="50" height="26" rx="13" fill="url(#robot-visor-gradient)" stroke="#0f172a" stroke-width="2.5" />
  <circle cx="38.5" cy="41.5" r="5.6" fill="#67e8f9" />
  <circle cx="61.5" cy="41.5" r="5.6" fill="#67e8f9" />
  <circle cx="40.2" cy="39.8" r="1.8" fill="#ffffff" />
  <circle cx="63.2" cy="39.8" r="1.8" fill="#ffffff" />

  <!-- Little side lights -->
  <circle cx="29" cy="58" r="2.6" fill="#fb7185" />
  <circle cx="71" cy="58" r="2.6" fill="#fb7185" />

  <!-- Chest panel -->
  <rect x="34" y="60" width="32" height="16" rx="6.5" fill="#0ea5e9" stroke="#0f172a" stroke-width="3" />
  <circle cx="42" cy="68" r="2.5" fill="#e0f2fe" />
  <circle cx="50" cy="68" r="2.5" fill="#fbbf24" />
  <circle cx="58" cy="68" r="2.5" fill="#e0f2fe" />
</svg>

<style>
  .robot-sprite {
    width: 100%;
    height: 100%;
    overflow: visible;
  }
</style>
