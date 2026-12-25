import { spotFiltersActive, type PlanEntry, type Spot } from '@tripboard/shared'
import PDFDocumentFactory from 'pdfkit'
import { exportLabels, formatExportDate, type ExportLocale } from './labels.js'
import {
  pdfWriter,
  printable,
  type PdfDoc,
  type PdfWriter,
} from './pdf-text.js'
import type { ExportData } from './store.js'

type DaySpot = { spot: Spot; time: string | null }

type DayBlock = { entry: PlanEntry; spots: DaySpot[] }

export function renderPdf(data: ExportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const Factory = PDFDocumentFactory as unknown as new (
      options: PDFKit.PDFDocumentOptions,
    ) => PdfDoc
    const doc = new Factory({
      size: 'A4',
      margin: 48,
      info: { Title: printable(data.trip.name) },
      // Without this pdfkit starts with its built-in Helvetica.
      font: null as unknown as string,
    })
    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    writePdf(pdfWriter(doc), data)
    doc.end()
  })
}

function writePdf(pdf: PdfWriter, data: ExportData): void {
  const labels = exportLabels(data.locale)
  pdf.bold(18, data.trip.name)
  pdf.gap(0.3)
  const dates = dateLine(data, data.locale)
  if (dates) pdf.regular(11, dates)
  if (data.members.length > 0) {
    pdf.regular(
      11,
      data.members
        .map((member) => `${member.name} (${labels.role[member.role]})`)
        .join(', '),
    )
  }

  const days = itineraryDays(data)
  if (days.length > 0) {
    pdf.gap(0.8)
    pdf.bold(14, labels.schedule)
    for (const day of days) {
      pdf.gap(0.5)
      pdf.bold(12, formatExportDate(day.date, data.locale))
      for (const block of day.blocks) writeBlock(pdf, block, labels.home)
    }
  }

  const planned = new Set(data.visits.map((visit) => visit.spotId))
  const unscheduled = data.spots.filter((spot) => !planned.has(spot.id))
  if (unscheduled.length === 0) return
  pdf.gap(0.8)
  pdf.bold(14, labels.unscheduled)
  // A spot with two kinds is listed once, under its primary kind (the first).
  const groups: { title: string; spots: Spot[] }[] = data.kinds.map((kind) => ({
    title: labels.kind(kind),
    spots: unscheduled.filter(
      (spot) =>
        spot.displayCategory === 'kind' && spot.kinds[0]?.id === kind.id,
    ),
  }))
  groups.push(
    {
      title: labels.category.planned,
      spots: unscheduled.filter((spot) => spot.displayCategory === 'planned'),
    },
    {
      title: labels.category.home,
      spots: unscheduled.filter((spot) => spot.displayCategory === 'home'),
    },
  )
  for (const group of groups) {
    if (group.spots.length === 0) continue
    pdf.gap(0.4)
    pdf.bold(12, group.title)
    for (const spot of group.spots) writeSpot(pdf, spot, null)
  }
}

function writeBlock(pdf: PdfWriter, block: DayBlock, homeLabel: string): void {
  pdf.gap(0.3)
  pdf.bold(11, block.entry.title)
  if (block.entry.type === 'single' && block.entry.startTime) {
    pdf.regular(10, block.entry.startTime)
  }
  if (block.entry.home) {
    pdf.regular(10, `${homeLabel}: ${block.entry.home.title}`)
  }
  if (block.entry.info) pdf.regular(10, block.entry.info)
  for (const item of block.spots) writeSpot(pdf, item.spot, item.time)
}

function writeSpot(pdf: PdfWriter, spot: Spot, time: string | null): void {
  pdf.gap(0.2)
  pdf.bold(11, spot.title)
  if (time) pdf.regular(10, time)
  if (spot.address) pdf.regular(10, spot.address)
  if (spot.info) pdf.regular(10, spot.info)
}

function dateLine(data: ExportData, locale: ExportLocale): string | null {
  if (!data.trip.startDate) return null
  const start = formatExportDate(data.trip.startDate, locale)
  if (!data.trip.endDate) return start
  return `${start} - ${formatExportDate(data.trip.endDate, locale)}`
}

function itineraryDays(
  data: ExportData,
): { date: string; blocks: DayBlock[] }[] {
  const filtersOn = spotFiltersActive(data.filters)
  const spots = new Map(data.spots.map((spot) => [spot.id, spot]))
  const byDay = new Map<string, DayBlock[]>()
  for (const entry of data.entries) {
    if (data.filters.entry && entry.id !== data.filters.entry) continue
    const links = entry.spots.filter((link) => spots.has(link.spotId))
    if (filtersOn && links.length === 0) continue
    const start = entry.startDate
    const end = entry.endDate ?? start
    for (const date of eachDate(start, end)) {
      const dayLinks = links.filter(
        (link) => (link.visitDate ?? start) === date,
      )
      if (filtersOn && dayLinks.length === 0) continue
      const blocks = byDay.get(date) ?? []
      blocks.push({
        entry,
        spots: dayLinks.map((link) => ({
          spot: spots.get(link.spotId)!,
          time: link.visitTime,
        })),
      })
      byDay.set(date, blocks)
    }
  }
  return [...byDay.keys()]
    .sort()
    .map((date) => ({ date, blocks: byDay.get(date) ?? [] }))
}

function eachDate(start: string, end: string): string[] {
  const days: string[] = []
  let cursor = start
  while (cursor <= end && days.length < 3660) {
    days.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return days
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, day!))
  date.setUTCDate(date.getUTCDate() + days)
  const nextMonth = String(date.getUTCMonth() + 1).padStart(2, '0')
  const nextDay = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${nextMonth}-${nextDay}`
}
