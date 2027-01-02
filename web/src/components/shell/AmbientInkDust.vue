<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { prefersReducedMotion } from '@/motion/lenis';

const canvasRef = ref<HTMLCanvasElement | null>(null);
let rafId = 0;
let resizeHandler: (() => void) | null = null;
let visHandler: (() => void) | null = null;

onMounted(() => {
  if (prefersReducedMotion()) return;
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  resizeHandler = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resizeHandler();
  window.addEventListener('resize', resizeHandler, { passive: true });

  const particles = Array.from({ length: 24 }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: 0.7 + Math.random() * 1.4,
    vx: (Math.random() - 0.5) * 0.14,
    vy: -0.06 - Math.random() * 0.16,
    a: 0.08 + Math.random() * 0.14,
  }));

  const tick = () => {
    if (document.hidden) {
      rafId = 0;
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const dark = document.documentElement.dataset.theme === 'dark';
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      if (p.y < -10) { p.y = canvas.height + 10; p.x = Math.random() * canvas.width; }
      if (p.x < -10) p.x = canvas.width + 10;
      if (p.x > canvas.width + 10) p.x = -10;
      ctx.beginPath();
      ctx.fillStyle = dark ? `rgba(241, 243, 247, ${p.a})` : `rgba(17, 19, 24, ${p.a * 0.65})`;
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    rafId = requestAnimationFrame(tick);
  };

  visHandler = () => {
    if (document.hidden) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (!rafId) {
      rafId = requestAnimationFrame(tick);
    }
  };
  document.addEventListener('visibilitychange', visHandler);
  if (!document.hidden) rafId = requestAnimationFrame(tick);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  if (resizeHandler) window.removeEventListener('resize', resizeHandler);
  if (visHandler) document.removeEventListener('visibilitychange', visHandler);
});
</script>

<template>
  <canvas
    ref="canvasRef"
    aria-hidden="true"
    class="fixed inset-0 z-0 pointer-events-none w-full h-full opacity-70"
  />
</template>
