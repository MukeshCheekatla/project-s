import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { cn } from '@/components/ui/utils'
import { formatPercent } from './aggregate'

/**
 * Small hand-drawn SVG charts for the dashboard: no chart library, semantic
 * tokens only, and a screen-reader table behind every visual. A bar with a
 * `link` drills through to the filtered table rows it was computed from.
 */

export type DrillTarget = {
  to: '/submissions' | '/interviews'
  search?: Record<string, string | number>
}

export type ChartTone = 'primary' | 'success' | 'warning' | 'destructive' | 'muted'

const TONE_TEXT: Record<ChartTone, string> = {
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
  muted: 'text-muted-foreground',
}

const TONE_BG: Record<ChartTone, string> = {
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  muted: 'bg-muted-foreground',
}

function ChartEmpty({ label, message }: { label: string; message: string }) {
  return (
    <figure className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed p-4 text-center">
      <figcaption className="text-sm font-medium">{label}</figcaption>
      <p className="text-sm text-muted-foreground">{message}</p>
    </figure>
  )
}

type ChartTableRow = { key: string; cells: Array<string | number>; link?: DrillTarget }

/** The accessible equivalent of a chart: the same numbers as text, in a table. */
function ChartTable({
  caption,
  columns,
  rows,
}: {
  caption: string
  columns: string[]
  rows: ChartTableRow[]
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            {row.cells.map((cell, index) =>
              index === 0 ? (
                <th key={index} scope="row">
                  {row.link ? <DrillLink target={row.link}>{cell}</DrillLink> : cell}
                </th>
              ) : (
                <td key={index}>{cell}</td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * Drill-down link. The target route's validateSearch fills every field this
 * partial does not pass, but the router's Link type only accepts the full
 * validated shape, so the cast lives here once.
 */
function DrillLink({
  target,
  className,
  children,
}: {
  target: DrillTarget
  className?: string
  children: ReactNode
}) {
  return (
    <Link to={target.to} search={target.search as never} className={className}>
      {children}
    </Link>
  )
}

function ChartLink({
  link,
  children,
}: {
  link?: DrillTarget
  children: ReactNode
}) {
  if (!link) return <>{children}</>
  return (
    <DrillLink
      target={link}
      className="-mx-1 block rounded-md px-1 py-0.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted/60"
    >
      {children}
    </DrillLink>
  )
}

export type ChartItem = {
  key: string
  label: string
  value: number
  detail?: string
  link?: DrillTarget
  tone?: ChartTone
}

/** Horizontal bar list: one bar per row, width relative to the largest value. */
export function BarChart({
  label,
  items,
  valueLabel,
  emptyLabel = 'No data for this period.',
}: {
  label: string
  items: ChartItem[]
  valueLabel?: string
  emptyLabel?: string
}) {
  if (items.length === 0) return <ChartEmpty label={label} message={emptyLabel} />
  const max = Math.max(1, ...items.map((item) => item.value))
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="sr-only">{label}</figcaption>
      <ul className="flex flex-col gap-2.5">
        {items.map((item) => (
          <li key={item.key}>
            <ChartLink link={item.link}>
              <span className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{item.label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {item.value}
                    {valueLabel ? ' ' + valueLabel : ''}
                  </span>
                </span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 6"
                  preserveAspectRatio="none"
                  className={cn('h-1.5 w-full', TONE_TEXT[item.tone ?? 'primary'])}
                >
                  <rect x="0" y="0" width="100" height="6" rx="3" fill="currentColor" className="opacity-20" />
                  <rect x="0" y="0" width={(item.value / max) * 100} height="6" rx="3" fill="currentColor" />
                </svg>
                {item.detail ? (
                  <span className="text-xs text-muted-foreground">{item.detail}</span>
                ) : null}
              </span>
            </ChartLink>
          </li>
        ))}
      </ul>
      <ChartTable
        caption={label}
        columns={['Row', 'Count']}
        rows={items.map((item) => ({
          key: item.key,
          cells: [item.label, item.value],
          link: item.link,
        }))}
      />
    </figure>
  )
}

export type TrendSeries = { key: string; label: string; tone?: ChartTone }
export type TrendBucket = {
  key: string
  label: string
  values: Record<string, number>
  link?: DrillTarget
}

const TREND_WIDTH = 100
const TREND_HEIGHT = 40
const TREND_PAD = 2

/** Multi-series line chart over month buckets. */
export function TrendChart({
  label,
  series,
  buckets,
  emptyLabel = 'No activity in this range.',
}: {
  label: string
  series: TrendSeries[]
  buckets: TrendBucket[]
  emptyLabel?: string
}) {
  if (buckets.length === 0) return <ChartEmpty label={label} message={emptyLabel} />

  const max = Math.max(
    1,
    ...buckets.flatMap((bucket) => series.map((entry) => bucket.values[entry.key] ?? 0)),
  )
  const step = buckets.length > 1 ? TREND_WIDTH / (buckets.length - 1) : 0
  const yOf = (value: number) =>
    TREND_HEIGHT - (value / max) * (TREND_HEIGHT - TREND_PAD * 2) - TREND_PAD

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="sr-only">{label}</figcaption>
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {series.map((entry) => (
          <span key={entry.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-2 rounded-full', TONE_BG[entry.tone ?? 'primary'])} />
            {entry.label}
          </span>
        ))}
      </div>
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${TREND_WIDTH} ${TREND_HEIGHT}`}
        preserveAspectRatio="none"
        className="h-40 w-full overflow-visible"
      >
        {[0.25, 0.5, 0.75, 1].map((fraction) => (
          <line
            key={fraction}
            x1="0"
            x2={TREND_WIDTH}
            y1={yOf(max * fraction)}
            y2={yOf(max * fraction)}
            className="text-border"
            stroke="currentColor"
            strokeWidth="0.3"
          />
        ))}
        {series.map((entry) => (
          <g
            key={entry.key}
            className={TONE_TEXT[entry.tone ?? 'primary']}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline
              vectorEffect="non-scaling-stroke"
              points={buckets
                .map((bucket, index) => `${index * step},${yOf(bucket.values[entry.key] ?? 0)}`)
                .join(' ')}
            />
            {buckets.map((bucket, index) => (
              <circle
                key={bucket.key}
                cx={index * step}
                cy={yOf(bucket.values[entry.key] ?? 0)}
                r="0.9"
                fill="currentColor"
                stroke="none"
              />
            ))}
          </g>
        ))}
      </svg>
      <ol className="flex justify-between gap-1 text-xs text-muted-foreground">
        {buckets.map((bucket) => (
          <li key={bucket.key}>
            {bucket.link ? (
              <DrillLink
                target={bucket.link}
                className="rounded-sm underline-offset-4 hover:text-foreground hover:underline"
              >
                {bucket.label}
              </DrillLink>
            ) : (
              bucket.label
            )}
          </li>
        ))}
      </ol>
      <ChartTable
        caption={label}
        columns={['Month', ...series.map((entry) => entry.label)]}
        rows={buckets.map((bucket) => ({
          key: bucket.key,
          cells: [bucket.label, ...series.map((entry) => bucket.values[entry.key] ?? 0)],
          link: bucket.link,
        }))}
      />
    </figure>
  )
}

export type FunnelStage = {
  key: string
  label: string
  value: number
  detail?: string
  link?: DrillTarget
  tone?: ChartTone
}

/** Stage bars with share of the first stage, for a conversion funnel. */
export function FunnelBars({
  label,
  stages,
  emptyLabel = 'No pipeline data for this period.',
}: {
  label: string
  stages: FunnelStage[]
  emptyLabel?: string
}) {
  if (stages.length === 0) return <ChartEmpty label={label} message={emptyLabel} />
  const max = Math.max(1, ...stages.map((stage) => stage.value))
  const top = stages[0]?.value ?? 0
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="sr-only">{label}</figcaption>
      <ul className="flex flex-col gap-2.5">
        {stages.map((stage) => (
          <li key={stage.key}>
            <ChartLink link={stage.link}>
              <span className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{stage.label}</span>
                  <span className="shrink-0 tabular-nums">
                    {stage.value}
                    {top > 0 ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {formatPercent(stage.value / top)}
                      </span>
                    ) : null}
                  </span>
                </span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 8"
                  preserveAspectRatio="none"
                  className={cn('h-2 w-full', TONE_TEXT[stage.tone ?? 'primary'])}
                >
                  <rect x="0" y="0" width="100" height="8" rx="4" fill="currentColor" className="opacity-20" />
                  <rect x="0" y="0" width={(stage.value / max) * 100} height="8" rx="4" fill="currentColor" />
                </svg>
                {stage.detail ? (
                  <span className="text-xs text-muted-foreground">{stage.detail}</span>
                ) : null}
              </span>
            </ChartLink>
          </li>
        ))}
      </ul>
      <ChartTable
        caption={label}
        columns={['Stage', 'Count']}
        rows={stages.map((stage) => ({
          key: stage.key,
          cells: [stage.label, stage.value],
          link: stage.link,
        }))}
      />
    </figure>
  )
}

/** Tiny inline bar for table cells. */
export function Meter({
  value,
  max,
  tone = 'primary',
}: {
  value: number
  max: number
  tone?: ChartTone
}) {
  const width = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      className={cn('h-1.5 w-16', TONE_TEXT[tone])}
    >
      <rect width="100" height="4" rx="2" fill="currentColor" className="opacity-20" />
      <rect width={width} height="4" rx="2" fill="currentColor" />
    </svg>
  )
}

/** Month-over-month change, colored by direction. */
export function Delta({
  value,
  label,
  className,
}: {
  value: number
  label?: string
  className?: string
}) {
  const tone =
    value > 0 ? 'text-success' : value < 0 ? 'text-destructive' : 'text-muted-foreground'
  return (
    <span className={cn('text-xs tabular-nums', tone, className)}>
      {value > 0 ? '+' : ''}
      {value}
      {label ? ' ' + label : ''}
      <span className="sr-only"> versus last month</span>
    </span>
  )
}
