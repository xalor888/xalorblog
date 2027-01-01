<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowUpRight } from 'lucide-vue-next';
import { safeHttpUrl } from '@/utils/format';

export interface ProjectItem {
  id: number;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  tech_stack: string[];
  cover: string;
  demo_url: string;
  repo_url: string;
  highlights: string[];
}

const props = defineProps<{ projects: ProjectItem[] }>();
const activeIdx = ref(0);
const current = computed(() => props.projects[activeIdx.value] || props.projects[0] || null);
</script>

<template>
  <div v-if="projects.length" class="grid lg:grid-cols-12 gap-10 lg:gap-16 items-start">
    <!-- 左栏：极简索引目录 -->
    <div class="lg:col-span-5 divide-y divide-[var(--obsidian-rule)] border-y border-[var(--obsidian-rule)]">
      <button
        v-for="(proj, idx) in projects"
        :key="proj.id"
        type="button"
        class="w-full text-left py-6 sm:py-7 px-1 transition-all cursor-pointer bg-transparent border-0 group"
        :aria-pressed="activeIdx === idx"
        @click="activeIdx = idx"
      >
        <div class="flex items-baseline justify-between gap-4">
          <h3
            class="font-display text-2xl sm:text-[1.7rem] font-normal transition-colors m-0"
            :style="{ color: activeIdx === idx ? 'var(--obsidian-ink)' : 'var(--obsidian-muted)' }"
          >
            {{ proj.title }}
          </h3>
          <span
            class="w-2 h-2 rounded-full shrink-0 transition-transform duration-300"
            :class="activeIdx === idx ? 'scale-100' : 'scale-0'"
            style="background: var(--seal);"
          />
        </div>
        <p class="mt-2 text-sm text-[var(--obsidian-soft)] m-0 leading-relaxed opacity-80 group-hover:opacity-100 transition-opacity">
          {{ proj.tagline }}
        </p>
      </button>
    </div>

    <!-- 右栏：暗房建筑感展板 + 清晰排版 -->
    <div v-if="current" class="lg:col-span-7 lg:sticky lg:top-28">
      <Transition
        mode="out-in"
        enter-active-class="transition-all duration-400 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]"
        leave-active-class="transition-all duration-200 ease-in"
        enter-from-class="opacity-0 translate-y-3"
        leave-to-class="opacity-0 -translate-y-2"
      >
        <div :key="current.id" class="space-y-7">
          <!-- 视觉海报展板：有封面图展示大图，无封面图展示克制的深海琥珀微光排版板 -->
          <div class="relative overflow-hidden rounded-[var(--r-lg)] aspect-[16/8.2] bg-[var(--obsidian-raised)] ring-1 ring-[var(--obsidian-rule)] flex flex-col justify-between p-7 sm:p-9">
            <img
              v-if="current.cover"
              :src="current.cover"
              :alt="current.title"
              class="absolute inset-0 w-full h-full object-cover"
              loading="lazy"
            />
            <template v-else>
              <!-- 画廊版画角标定位线（极简留白构图，零装饰性网格） -->
              <span aria-hidden="true" class="pointer-events-none absolute top-4 left-4 w-3 h-3 border-t border-l border-white/15" />
              <span aria-hidden="true" class="pointer-events-none absolute top-4 right-4 w-3 h-3 border-t border-r border-white/15" />
              <span aria-hidden="true" class="pointer-events-none absolute bottom-4 left-4 w-3 h-3 border-b border-l border-white/15" />
              <span aria-hidden="true" class="pointer-events-none absolute bottom-4 right-4 w-3 h-3 border-b border-r border-white/15" />
              <div
                aria-hidden="true"
                class="pointer-events-none absolute -right-16 -top-16 w-72 h-72 rounded-full opacity-22 blur-3xl"
                style="background: radial-gradient(circle, var(--seal), transparent 70%);"
              />
              <div
                aria-hidden="true"
                class="pointer-events-none absolute -left-20 -bottom-24 w-72 h-72 rounded-full opacity-18 blur-3xl"
                style="background: radial-gradient(circle, #4f6b8f, transparent 70%);"
              />
              <div class="relative z-10 flex items-center justify-between text-[11px] font-data text-[var(--obsidian-muted)]">
                <span>{{ current.slug }}</span>
                <span>{{ String(activeIdx + 1).padStart(2, '0') }} / {{ String(projects.length).padStart(2, '0') }}</span>
              </div>
              <div class="relative z-10">
                <div class="font-display text-[clamp(1.75rem,3.4vw,2.75rem)] leading-tight text-[var(--obsidian-ink)]">
                  {{ current.title }}
                </div>
                <div class="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs font-data text-[var(--obsidian-soft)] opacity-80">
                  <span v-for="tech in current.tech_stack" :key="tech">{{ tech }}</span>
                </div>
              </div>
            </template>
          </div>

          <p class="font-editorial text-base sm:text-lg leading-relaxed text-[var(--obsidian-soft)] max-w-[60ch] m-0">
            {{ current.description || current.tagline }}
          </p>

          <ul v-if="current.highlights?.length" class="space-y-2.5 pt-5 border-t border-[var(--obsidian-rule)] text-sm text-[var(--obsidian-soft)] list-none pl-0 pr-0 pb-0 m-0">
            <li v-for="hl in current.highlights" :key="hl" class="flex items-start gap-2.5">
              <span class="w-1.5 h-1.5 rounded-full bg-[var(--seal)] mt-2 shrink-0" />
              <span>{{ hl }}</span>
            </li>
          </ul>

          <div class="pt-2 flex flex-wrap items-center gap-5">
            <a
              v-if="safeHttpUrl(current.demo_url)"
              :href="safeHttpUrl(current.demo_url)"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[var(--obsidian-ink)] text-[var(--obsidian)] text-sm font-medium no-underline hover:opacity-90 transition-opacity"
            >
              <span>访问演示</span>
              <ArrowUpRight class="w-4 h-4" />
            </a>
            <a
              v-if="safeHttpUrl(current.repo_url)"
              :href="safeHttpUrl(current.repo_url)"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 text-sm text-[var(--obsidian-ink)] underline underline-offset-4 hover:opacity-70 transition-opacity"
            >
              <span>源码仓库</span>
              <ArrowUpRight class="w-4 h-4" />
            </a>
          </div>
        </div>
      </Transition>
    </div>
  </div>
</template>
