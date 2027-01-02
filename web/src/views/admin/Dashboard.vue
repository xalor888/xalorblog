<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { formatNumber } from '@xalor/shared';
import {
  FileText,
  Feather,
  MessageSquare,
  Mail,
  Link2,
  Eye,
  Plus,
  ArrowUpRight,
} from 'lucide-vue-next';
import { articleApi, statsApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import { adminHref } from '@/utils/adminPath';
import { formatShortDate } from '@/utils/format';
import TrafficChart from '@/components/admin/TrafficChart.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const data = ref<Record<string, unknown> | null>(null);
const recentArticles = ref<Array<Record<string, unknown>>>([]);
const days = ref('14');
const loading = ref(true);
const error = ref('');
let reqId = 0;

const rangeTabs = [
  { value: '7', label: '近 7 天' },
  { value: '14', label: '近 14 天' },
  { value: '30', label: '近 30 天' },
];

const totalPending = computed(() => {
  const p = (data.value?.pending || {}) as Record<string, number>;
  return Number(p.comments || 0) + Number(p.messages || 0) + Number(p.links || 0);
});

const series = computed(() =>
  ((data.value?.visits || data.value?.trend || []) as Array<{ day: string; pv: number; uv: number }>),
);

const periodPv = computed(() => series.value.reduce((s, r) => s + Number(r.pv || 0), 0));
const periodUv = computed(() => series.value.reduce((s, r) => s + Number(r.uv || 0), 0));

async function load() {
  const current = ++reqId;
  loading.value = true;
  error.value = '';
  try {
    const [dash, arts] = await Promise.all([
      statsApi.dashboard(Number(days.value)),
      articleApi.adminList({ page: 1, pageSize: 5 }).catch(() => ({ items: [] })),
    ]);
    if (current !== reqId) return;
    data.value = dash;
    recentArticles.value = Array.isArray(arts?.items) ? arts.items : [];
  } catch (e) {
    if (current !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || '仪表盘数据加载失败';
    data.value = null;
  } finally {
    if (current === reqId) loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">工作台概览</h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <router-link :to="adminHref('notes/new')" class="no-underline">
          <UiButton variant="outline" size="sm"><Feather class="w-3.5 h-3.5" /> 写手记</UiButton>
        </router-link>
        <router-link :to="adminHref('articles/new')" class="no-underline">
          <UiButton size="sm"><Plus class="w-3.5 h-3.5" /> 写文章</UiButton>
        </router-link>
      </div>
    </div>

    <XSkeleton v-if="loading && !data" :rows="3" height="88px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else-if="data">
      <!-- 4 枚 KPI 指标卡 -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <router-link
          :to="adminHref('articles')"
          class="group p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] hover:border-[var(--rule-strong)] no-underline transition-colors"
        >
          <div class="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>已发布文章</span>
            <FileText class="w-4 h-4 opacity-60 group-hover:text-[var(--seal)] transition-colors" />
          </div>
          <div class="mt-3 font-display text-3xl font-normal text-[var(--ink)] tabular-nums">
            {{ formatNumber((data.totals as any)?.articles ?? data.articles ?? 0) }}
          </div>
        </router-link>

        <router-link
          :to="adminHref('notes')"
          class="group p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] hover:border-[var(--rule-strong)] no-underline transition-colors"
        >
          <div class="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>已发布手记</span>
            <Feather class="w-4 h-4 opacity-60 group-hover:text-[var(--seal)] transition-colors" />
          </div>
          <div class="mt-3 font-display text-3xl font-normal text-[var(--ink)] tabular-nums">
            {{ formatNumber((data.totals as any)?.notes ?? data.notes ?? 0) }}
          </div>
        </router-link>

        <router-link
          :to="adminHref('comments')"
          class="group p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] hover:border-[var(--rule-strong)] no-underline transition-colors"
        >
          <div class="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>待审核事项</span>
            <MessageSquare class="w-4 h-4 opacity-60 group-hover:text-[var(--seal)] transition-colors" />
          </div>
          <div class="mt-3 flex items-baseline gap-2">
            <span class="font-display text-3xl font-normal text-[var(--ink)] tabular-nums">{{ formatNumber(totalPending) }}</span>
            <UiBadge v-if="totalPending > 0" variant="warn">待处理</UiBadge>
          </div>
        </router-link>

        <div class="p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]">
          <div class="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>近 {{ days }} 天浏览</span>
            <Eye class="w-4 h-4 opacity-60" />
          </div>
          <div class="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span class="font-display text-3xl font-normal text-[var(--ink)] tabular-nums">{{ formatNumber(periodPv) }}</span>
            <span class="text-xs font-data text-[var(--ink-muted)] whitespace-nowrap">UV {{ formatNumber(periodUv) }}</span>
          </div>
        </div>
      </div>

      <!-- 趋势折线图 -->
      <section class="p-5 sm:p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 class="font-display text-lg font-normal m-0">访问趋势</h2>
          </div>
          <UiTabs v-model="days" :items="rangeTabs" @update:model-value="load" />
        </div>
        <TrafficChart :series="series" />
      </section>

      <!-- 下方双栏工作台：最近文章 + 待审队列 -->
      <div class="grid lg:grid-cols-12 gap-5">
        <section class="lg:col-span-7 p-5 sm:p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]">
          <div class="flex items-center justify-between pb-3 border-b border-[var(--rule)]">
            <h2 class="font-display text-lg font-normal m-0">最近文章</h2>
            <router-link :to="adminHref('articles')" class="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] hover:text-[var(--seal)] no-underline">
              全部 <ArrowUpRight class="w-3.5 h-3.5" />
            </router-link>
          </div>
          <ul v-if="recentArticles.length" class="divide-y divide-[var(--rule)] p-0 m-0 list-none">
            <li v-for="a in recentArticles" :key="String(a.id)">
              <router-link
                :to="adminHref(`articles/${a.id}`)"
                class="flex items-center justify-between gap-4 py-3 no-underline group"
              >
                <div class="min-w-0">
                  <div class="text-sm font-medium text-[var(--ink)] group-hover:text-[var(--seal)] truncate transition-colors">{{ a.title }}</div>
                  <div class="text-xs font-data text-[var(--ink-muted)] mt-0.5">{{ formatShortDate((a.published_at || a.created_at) as string) }} · {{ formatNumber(a.views || 0) }} 浏览</div>
                </div>
                <UiBadge :variant="a.status === 'published' ? 'ok' : 'neutral'">
                  {{ a.status === 'published' ? '已发布' : '草稿' }}
                </UiBadge>
              </router-link>
            </li>
          </ul>
          <p v-else class="text-sm text-[var(--ink-muted)] py-8 text-center m-0">暂无文章</p>
        </section>

        <section class="lg:col-span-5 p-5 sm:p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]">
          <div class="pb-3 border-b border-[var(--rule)]">
            <h2 class="font-display text-lg font-normal m-0">审核队列</h2>
          </div>
          <div class="divide-y divide-[var(--rule)]">
            <router-link :to="adminHref('comments')" class="flex items-center justify-between py-3.5 no-underline group">
              <span class="flex items-center gap-2.5 text-sm text-[var(--ink-soft)] group-hover:text-[var(--ink)]">
                <MessageSquare class="w-4 h-4 text-[var(--ink-muted)]" /> 评论审核
              </span>
              <UiBadge :variant="Number((data.pending as any)?.comments || 0) > 0 ? 'warn' : 'ok'">
                {{ (data.pending as any)?.comments ?? 0 }} 待审
              </UiBadge>
            </router-link>
            <router-link :to="adminHref('messages')" class="flex items-center justify-between py-3.5 no-underline group">
              <span class="flex items-center gap-2.5 text-sm text-[var(--ink-soft)] group-hover:text-[var(--ink)]">
                <Mail class="w-4 h-4 text-[var(--ink-muted)]" /> 留言审核
              </span>
              <UiBadge :variant="Number((data.pending as any)?.messages || 0) > 0 ? 'warn' : 'ok'">
                {{ (data.pending as any)?.messages ?? 0 }} 待审
              </UiBadge>
            </router-link>
            <router-link :to="adminHref('links')" class="flex items-center justify-between py-3.5 no-underline group">
              <span class="flex items-center gap-2.5 text-sm text-[var(--ink-soft)] group-hover:text-[var(--ink)]">
                <Link2 class="w-4 h-4 text-[var(--ink-muted)]" /> 友链申请
              </span>
              <UiBadge :variant="Number((data.pending as any)?.links || 0) > 0 ? 'warn' : 'ok'">
                {{ (data.pending as any)?.links ?? 0 }} 待审
              </UiBadge>
            </router-link>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
