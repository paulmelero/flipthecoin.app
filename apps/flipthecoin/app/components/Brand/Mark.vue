<script setup lang="ts">
withDefaults(
  defineProps<{
    size?: number | string;
    title?: string;
  }>(),
  {
    size: 32,
    title: 'Flip The Coin',
  },
);
</script>

<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 64 64"
    :width="size"
    :height="size"
    role="img"
    :aria-label="title"
  >
    <defs>
      <radialGradient id="coin-mark-background" cx="35%" cy="30%" r="80%">
        <stop offset="0%" stop-color="#fff0b4" />
        <stop offset="55%" stop-color="#f5b806" />
        <stop offset="100%" stop-color="#a65b06" />
      </radialGradient>
    </defs>
    <circle cx="32" cy="30" r="26" fill="url(#coin-mark-background)" />
    <circle
      cx="32"
      cy="30"
      r="26"
      fill="none"
      stroke="#7c4a06"
      stroke-width="1.5"
      stroke-opacity="0.4"
    />
    <circle
      cx="32"
      cy="30"
      r="22"
      fill="none"
      stroke="#fef3c7"
      stroke-width="1"
      stroke-opacity="0.45"
    />
    <path
      transform="translate(1.5,0.8)"
      d="M22 18 L42 18 L42 23 L28 23 L28 28 L39 28 L39 33 L28 33 L28 42 L22 42 Z"
      fill="#3b1f04"
      fill-opacity="0.85"
    />
    <path
      d="M18 16 Q28 7 40.5 12"
      fill="none"
      stroke="#fffbeb"
      stroke-width="2"
      stroke-linecap="round"
      stroke-opacity="0.55"
    />
  </svg>
</template>
