<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ECharts } from './echartsSetup';
import { useThemeStore } from '@/stores/theme';

const props = defineProps<{
  series: Array<{ day: string; pv: number; uv: number }>;
}>();

const theme = useThemeStore();
const elRef = ref<HTMLElement | null>(null);
let chart: ECharts | null = null;
let resizeObs: ResizeObserver | null = null;
let disposed = false;

async function render() {
  if (!elRef.value || disposed) return;
  if (!props.series.length) {
    chart?.clear();
    return;
  }
  if (!chart) {
    const { init } = await import('./echartsSetup');
    if (disposed || !elRef.value) return;
    chart = init(elRef.value);
  }
  const instance = chart;
  const dark = theme.isDark;
  const textCol = dark ? '#8a94a6' : '#5f6775';
  const gridCol = dark ? 'rgba(241,243,247,0.08)' : 'rgba(17,19,24,0.07)';
  const seal = dark ? '#e27856' : '#b84426';
  const ink = dark ? '#f1f3f7' : '#111318';

  instance.setOption({
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      backgroundColor: dark ? '#131823' : '#ffffff',
      borderColor: dark ? 'rgba(241,243,247,0.14)' : 'rgba(17,19,24,0.1)',
      textStyle: { color: ink, fontSize: 12 },
      axisPointer: { type: 'line', lineStyle: { color: gridCol, width: 1 } },
    },
    legend: {
      data: ['PV', 'UV'],
      top: 0,
      right: 0,
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { color: textCol, fontSize: 12 },
    },
    grid: { left: 42, right: 14, top: 38, bottom: 26 },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: props.series.map((s) => s.day.slice(5)),
      axisLine: { lineStyle: { color: gridCol } },
      axisTick: { show: false },
      axisLabel: { color: textCol, fontSize: 11, margin: 10 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: gridCol, type: 'dashed' } },
      axisLabel: { color: textCol, fontSize: 11 },
    },
    series: [
      {
        name: 'PV',
        type: 'line',
        smooth: 0.35,
        showSymbol: false,
        symbolSize: 6,
        data: props.series.map((s) => s.pv),
        itemStyle: { color: seal },
        lineStyle: { color: seal, width: 2.2 },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: dark ? 'rgba(226,120,86,0.22)' : 'rgba(184,68,38,0.14)' },
              { offset: 1, color: 'rgba(184,68,38,0.00)' },
            ],
          },
        },
      },
      {
        name: 'UV',
        type: 'line',
        smooth: 0.35,
        showSymbol: false,
        symbolSize: 5,
        data: props.series.map((s) => s.uv),
        itemStyle: { color: ink },
        lineStyle: { color: ink, width: 1.6, type: 'dashed' },
      },
    ],
  });
}

onMounted(() => {
  void render();
  if (elRef.value) {
    resizeObs = new ResizeObserver(() => chart?.resize());
    resizeObs.observe(elRef.value);
  }
});
watch([() => props.series, () => theme.isDark], render, { deep: true });
onBeforeUnmount(() => {
  disposed = true;
  resizeObs?.disconnect();
  chart?.dispose();
  chart = null;
});
</script>

<template>
  <div class="relative w-full h-[270px]">
    <div v-if="!series.length" class="flex items-center justify-center h-full text-sm text-[var(--ink-muted)]">
      暂无访问趋势数据
    </div>
    <div ref="elRef" class="w-full h-full" :class="{ hidden: !series.length }" aria-label="访问趋势折线图" />
  </div>
</template>
