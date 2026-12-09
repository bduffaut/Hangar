<script setup lang="ts">
import type { ChartData, ChartOptions } from '../../charts/index.ts'
import { computed } from 'vue'
import { BaseChart, baseOptions, chartColors, fade } from '../../charts/index.ts'
import { cssVar } from '../../theme/css.ts'
import { clockTime } from '../../lib/series.ts'

// One measure over time: a thin line with a soft fill, one y axis, clock times below, a crosshair
// tooltip. `limit` draws a dashed line for a ceiling (a memory limit) with its own label.
const props = withDefaults(
  defineProps<{
    points: { at: number; value: number | null }[]
    /** What the chart shows, for screen readers. */
    label: string
    /** How a value reads, with its unit: "12%", "84 MB". */
    format: (value: number) => string
    color?: string
    min?: number
    suggestedMax?: number
    limit?: { value: number; label: string } | null
    height?: string
  }>(),
  { color: '--hg-series-0', min: 0, suggestedMax: undefined, limit: null, height: '9rem' },
)

const build = computed(() => () => {
  const c = chartColors()
  const stroke = cssVar(props.color) || c.accent
  const base = baseOptions<'line'>()
  const data: ChartData<'line'> = {
    labels: props.points.map((p) => clockTime(p.at)),
    datasets: [
      {
        label: props.label,
        data: props.points.map((p) => p.value),
        borderColor: stroke,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHoverBackgroundColor: stroke,
        pointHoverBorderColor: c.panel,
        pointHoverBorderWidth: 2,
        tension: 0.25,
        fill: true,
        spanGaps: false,
        backgroundColor: (ctx) => fade(ctx.chart.ctx, stroke, ctx.chart.height),
      },
      ...(props.limit
        ? [
            {
              label: props.limit.label,
              data: props.points.map(() => props.limit!.value),
              borderColor: c.muted,
              borderWidth: 1,
              borderDash: [4, 4],
              pointRadius: 0,
              pointHoverRadius: 0,
              fill: false,
            },
          ]
        : []),
    ],
  }
  const options: ChartOptions<'line'> = {
    ...base,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      ...base.plugins,
      tooltip: {
        ...base.plugins?.tooltip,
        filter: (item) => item.datasetIndex === 0,
        callbacks: {
          label: (item) => (item.parsed.y === null ? 'No reading' : props.format(item.parsed.y)),
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { color: c.line },
        ticks: { color: c.muted, maxTicksLimit: 7, maxRotation: 0, autoSkipPadding: 16 },
      },
      y: {
        min: props.min,
        suggestedMax: props.suggestedMax,
        grid: { color: c.line },
        border: { display: false },
        ticks: { color: c.muted, maxTicksLimit: 4, callback: (v) => props.format(Number(v)) },
      },
    },
  }
  return { data, options }
})
</script>

<template>
  <BaseChart type="line" :build="build" :label="label" :height="height" />
</template>
