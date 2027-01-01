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
  const textCol = dark ? '#a7b0bf' : '#5f6775';
  const gridCol = dark ? 'rgba(241,243,247,0.09)' : 'rgba(17,19,24,0.08)';
  const seal = dark ? '#e27856' : '#b84426';
  const ink = dark ? '#f1f3f7' : '#111318';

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
        areaStyle: { color: dark ? 'rgba(226,120,86,0.16)' : 'rgba(184,68,38,0.10)' },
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
