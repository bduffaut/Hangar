<script setup lang="ts">
import { computed } from 'vue'
import {
  BaseChart,
  baseOptions,
  type ChartData,
  chartColors,
  type ChartOptions,
} from '../../charts/index.ts'
import { cssVar } from '../../theme/css.ts'
import { count } from '../../lib/watch.ts'

// Counts over time as stacked bars, with a legend above when there is more than one part. The
// tooltip reads the whole column.
const props = defineProps<{
  labels: string[]
  parts: { name: string; color: string; values: number[] }[]
  /** What the chart shows, for screen readers. */
  label: string
  height?: string
}>()

const build = computed(() => () => {
  const c = chartColors()
  const base = baseOptions<'bar'>()
  const data: ChartData<'bar'> = {
    labels: props.labels,
    datasets: props.parts.map((p) => ({
      label: p.name,
      data: p.values,
      backgroundColor: cssVar(p.color),
      borderColor: c.panel,
      borderWidth: props.parts.length > 1 ? { top: 1 } : 0,
      borderRadius: 2,
      maxBarThickness: 18,
      categoryPercentage: 0.9,
      barPercentage: 0.85,
    })),
  }
  const options: ChartOptions<'bar'> = {
    ...base,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      ...base.plugins,
      tooltip: {
        ...base.plugins?.tooltip,
        displayColors: props.parts.length > 1,
        callbacks: { label: (i) => `${i.dataset.label}: ${count(i.parsed.y ?? 0)}` },
      },
    },
    scales: {
      x: {
        stacked: true,
        grid: { display: false },
        border: { color: c.line },
        ticks: { color: c.muted, maxTicksLimit: 7, maxRotation: 0, autoSkipPadding: 16 },
      },
      y: {
        stacked: true,
        min: 0,
        suggestedMax: 4,
        grid: { color: c.line },
        border: { display: false },
        ticks: { color: c.muted, maxTicksLimit: 4, precision: 0 },
      },
    },
  }
  return { data, options }
})
</script>

<template>
  <ul v-if="parts.length > 1" class="hg-watch-legend">
    <li v-for="p in parts" :key="p.name">
      <span :style="{ background: `var(${p.color})` }" aria-hidden="true" />{{ p.name }}
    </li>
  </ul>
  <BaseChart type="bar" :build="build" :label="label" :height="height ?? '10rem'" />
</template>
