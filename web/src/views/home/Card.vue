<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { Copy, RotateCw, ArrowUpRight, Mail, MapPin } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import QRCode from 'qrcode';
import { useHomeStore } from '@/stores/home';
import BrandWordmark from '@/components/editorial/BrandWordmark.vue';
import { safeHttpUrl } from '@/utils/format';

const homeStore = useHomeStore();
const flipped = ref(false);
const qrDataUrl = ref('');
const tiltX = ref(0);
const tiltY = ref(0);
const sheenX = ref(50);
const sheenY = ref(50);

const profile = computed(() => homeStore.summary?.profile || {});
const authorName = computed(() => {
  const raw = String(profile.value.author_name || profile.value.site_name || 'Xalor').trim();
  return raw.replace(/的小站$/, '').trim() || 'Xalor';
});
const role = computed(() => {
  const raw = String(profile.value.home_card_role || '').trim();
  return !raw || raw === 'Independent Builder · Writer' ? '学生开发者' : raw;
});
const location = computed(() => {
  const raw = String(profile.value.home_card_location || '').trim();
  return raw === 'UTC+8' ? '' : raw;
});
const email = computed(() => String(profile.value.home_email || profile.value.social_email || ''));
const avatarSrc = computed(() => {
  const configured = String(profile.value.author_avatar || (profile.value as Record<string, unknown>).avatar || '');
  if (!configured || configured === '/logo-256.webp') return '/logo.png';
  return configured;
});
const blogUrl = computed(() => safeHttpUrl(profile.value.blog_site_url) || 'https://blog.xalor.cn');
const homeUrl = computed(() => safeHttpUrl(profile.value.home_site_url) || window.location.origin);
const githubUrl = computed(() => safeHttpUrl(profile.value.social_github));

function onMove(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return;
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const nx = (e.clientX - r.left) / Math.max(1, r.width);
  const ny = (e.clientY - r.top) / Math.max(1, r.height);
  tiltY.value = (nx - 0.5) * 12;
  tiltX.value = (0.5 - ny) * 10;
  sheenX.value = nx * 100;
  sheenY.value = ny * 100;
}

function onLeave() {
  tiltX.value = 0;
  tiltY.value = 0;
}

async function generateQr() {
  try {
    qrDataUrl.value = await QRCode.toDataURL(homeUrl.value, {
      margin: 2,
      width: 260,
      color: { dark: '#090b0f', light: '#f5f6f8' },
    });
  } catch { /* ignore */ }
}

async function copyEmail() {
  if (!email.value) return;
  try {
    await navigator.clipboard.writeText(email.value);
    toast.success('邮箱已复制');
  } catch {
    toast.error('复制失败，请手动复制');
  }
}

onMounted(async () => {
  await homeStore.fetchSummary();
});
watch(homeUrl, () => {
  void generateQr();
}, { immediate: true });
</script>

<template>
  <section class="editorial-container py-14 sm:py-24 flex flex-col items-center">
    <h1 class="section-heading mb-2">个人名片</h1>
    <p class="text-sm text-[var(--ink-muted)] mb-10 m-0 text-center">点一下翻面（也支持空格）</p>

    <div
      data-no-cursor
      class="card-scene w-full max-w-[468px] aspect-[1.42/1] sm:aspect-[1.64/1] cursor-pointer"
      role="button"
      tabindex="0"
      :aria-label="flipped ? '翻回名片正面' : '翻至名片背面查看二维码'"
      @pointermove="onMove"
      @pointerleave="onLeave"
      @click="flipped = !flipped"
      @keydown.enter.prevent="flipped = !flipped"
      @keydown.space.prevent="flipped = !flipped"
    >
      <div
        class="card-body h-full"
        :style="{
          transform: `rotateX(${tiltX}deg) rotateY(${(flipped ? 180 : 0) + tiltY}deg)`,
        }"
      >
        <!-- 正面：瑞士极简厚棉纸名片，比例饱满无大面积空洞 -->
        <div class="card-face overflow-hidden rounded-[var(--r-lg)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)] ring-1 ring-[var(--rule)] p-6 sm:p-9 flex flex-col justify-between">
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 opacity-45"
            :style="{
              background: `radial-gradient(circle at ${sheenX}% ${sheenY}%, rgba(255,255,255,0.42), transparent 55%)`,
            }"
          />
          <div class="relative flex items-start justify-between gap-4">
            <BrandWordmark :text="authorName" size-class="text-[2.95rem] sm:text-[3.6rem]" :progress="1" />
            <img :src="avatarSrc" :alt="authorName" class="w-12 h-12 sm:w-14 sm:h-14 rounded-full object-cover object-top ring-1 ring-[var(--rule)] shrink-0" />
          </div>

          <div class="relative flex items-end justify-between gap-4 pt-5 border-t border-[var(--rule)]">
            <div class="min-w-0">
              <div class="text-sm font-medium text-[var(--ink)] truncate">{{ role }}</div>
              <div v-if="email" class="text-xs font-data text-[var(--ink-muted)] mt-1 truncate">{{ email }}</div>
            </div>
            <div v-if="location" class="text-[11px] sm:text-xs font-data text-[var(--ink-muted)] inline-flex items-center gap-1 shrink-0">
              <MapPin class="w-3.5 h-3.5" /> {{ location }}
            </div>
          </div>
        </div>

        <!-- 背面：午夜海曜石 + 协调融框二维码 -->
        <div class="card-face card-face--back overflow-hidden rounded-[var(--r-lg)] bg-[var(--obsidian)] text-[var(--obsidian-ink)] shadow-[var(--shadow-sheet)] ring-1 ring-[var(--obsidian-rule)] p-6 sm:p-9 flex items-center justify-between gap-5 sm:gap-7">
          <div class="min-w-0 space-y-3">
            <div class="font-logo text-[2.3rem] sm:text-[2.85rem] leading-[1.05] pr-[0.08em]">
              {{ authorName }}<span class="font-display text-[0.72em] text-[var(--seal)] not-italic ml-[0.04em]">.</span>
            </div>
            <p class="text-xs text-[var(--obsidian-soft)] m-0 leading-relaxed">
              扫码看主页
            </p>
            <div class="flex flex-col gap-2 pt-1 text-xs">
              <button
                v-if="email"
                type="button"
                class="inline-flex items-center gap-1.5 text-[var(--obsidian-ink)] hover:text-[var(--seal)] bg-transparent border-0 p-0 cursor-pointer text-left truncate"
                @click.stop="copyEmail"
              >
                <Mail class="w-3.5 h-3.5 shrink-0" />
                <span class="truncate">{{ email }}</span>
                <Copy class="w-3 h-3 opacity-60 shrink-0" />
              </button>
              <a
                :href="blogUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 text-[var(--obsidian-soft)] hover:text-[var(--obsidian-ink)] no-underline"
                @click.stop
              >
                <span>技术博客</span>
                <ArrowUpRight class="w-3.5 h-3.5" />
              </a>
              <a
                v-if="githubUrl"
                :href="githubUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 text-[var(--obsidian-soft)] hover:text-[var(--obsidian-ink)] no-underline"
                @click.stop
              >
                <span>GitHub</span>
                <ArrowUpRight class="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div class="shrink-0 bg-[#f5f6f8] p-2 rounded-[var(--r-md)]">
            <img v-if="qrDataUrl" :src="qrDataUrl" alt="个人主页二维码" class="w-24 h-24 sm:w-32 sm:h-32 block rounded-[4px]" />
          </div>
        </div>
      </div>
    </div>

    <button type="button" class="btn-ghost mt-8" @click="flipped = !flipped">
      <RotateCw class="w-4 h-4" />
      <span>{{ flipped ? '翻回正面' : '翻到背面' }}</span>
    </button>
  </section>
</template>
