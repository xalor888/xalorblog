<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ECharts } from 'echarts';
import { useThemeStore } from '@/stores/theme';

const props = defineProps<{
  series: Array<{ day: string; pv: number; uv: number }>;
}>();

const theme = useThemeStore();
const elRef = ref<HTMLElement | null>(null);
let chart: ECharts | null = null;
let resizeObs: ResizeObserver | null = null;

async function render() {
  if (!elRef.value) return;
  if (!chart) {
    const echarts = await import('echarts');
    chart = echarts.init(elRef.value);
  }
  const dark = theme.isDark;
  const textCol = dark ? '#bfb8ab' : '#4e4a43';
  const gridCol = dark ? 'rgba(237,233,225,0.1)' : 'rgba(23,22,20,0.08)';
  const seal = dark ? '#df6b56' : '#b83b2a';
  const ink = dark ? '#ede9e1' : '#171614';

  chart.setOption({
    backgroundColor: 'transparent',
    tooltip: { trigger: 'axis' },
    legend: {
      data: ['PV', 'UV'],
      top: 0,
      textStyle: { color: textCol, fontSize: 12 },
    },
    grid: { left: 42, right: 16, top: 36, bottom: 26 },
    xAxis: {
      type: 'category',
      data: props.series.map((s) => s.day.slice(5)),
      axisLine: { lineStyle: { color: gridCol } },
      axisLabel: { color: textCol, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: gridCol } },
      axisLabel: { color: textCol, fontSize: 11 },
    },
    series: [
      {
        name: 'PV',
        type: 'line',
        smooth: true,
        data: props.series.map((s) => s.pv),
        itemStyle: { color: seal },
        lineStyle: { color: seal, width: 2 },
        areaStyle: { color: dark ? 'rgba(223,107,86,0.16)' : 'rgba(184,59,42,0.10)' },
      },
      {
        name: 'UV',
        type: 'line',
        smooth: true,
        data: props.series.map((s) => s.uv),
        itemStyle: { color: ink },
        lineStyle: { color: ink, width: 1.75, type: 'dashed' },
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
  resizeObs?.disconnect();
  chart?.dispose();
  chart = null;
});
</script>

<template>
  <div ref="elRef" class="w-full h-[260px]" aria-label="访问趋势折线图" />
</template>
