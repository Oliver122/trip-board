import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { create, type Font } from 'fontkit'
import { fontsDir } from '../db/paths.js'

export type PdfDoc = PDFKit.PDFDocument

/** Writes paragraphs in fonts that cover every script of R-77-01. */
export type PdfWriter = {
  bold: (size: number, text: string) => void
  regular: (size: number, text: string) => void
  gap: (lines: number) => void
}

type Run = { text: string; cjk: boolean }

const MISSING = '□'
/** Outline width that makes the one CJK weight look bold, per point of size. */
const BOLD_STROKE = 0.03

const files = new Map<string, Buffer>()

/**
 * The bytes stay in memory, the parsed font does not: fontkit keeps every
 * glyph it has seen, so a shared font would grow with each export.
 */
function openFont(name: string): Font {
  const bytes = files.get(name) ?? readFileSync(join(fontsDir, name))
  files.set(name, bytes)
  return create(bytes) as Font
}

function lazyFont(name: string): () => Font {
  let font: Font | undefined
  return () => (font ??= openFont(name))
}

export function pdfWriter(doc: PdfDoc): PdfWriter {
  const regular = lazyFont('NotoSans-Regular.ttf')
  const bold = lazyFont('NotoSans-Bold.ttf')
  // 12 MB, so only opened for a text that needs it.
  const cjk = lazyFont('NotoSansCJKjp-Regular.ttf')

  function write(size: number, value: string, isBold: boolean): void {
    const latin = isBold ? bold() : regular()
    doc.fontSize(size).lineWidth(size * BOLD_STROKE)
    // Line by line: pdfkit misplaces a run that follows a line break.
    for (const line of printable(value).split('\n')) {
      const runs = fontRuns(line, latin, cjk)
      runs.forEach((run, index) => {
        useFont(doc, run.cjk ? cjk() : latin)
        doc.text(run.text, {
          continued: index < runs.length - 1,
          fill: true,
          stroke: isBold && run.cjk,
        })
      })
    }
  }

  return {
    bold: (size, text) => write(size, text, true),
    regular: (size, text) => write(size, text, false),
    gap: (lines) => void doc.moveDown(lines),
  }
}

/** pdfkit accepts an opened fontkit font; its types do not say so. */
function useFont(doc: PdfDoc, font: Font): void {
  doc.font(font as unknown as PDFKit.Mixins.PDFFontSource)
}

/** Splits one line where the font changes. An empty line keeps its height. */
function fontRuns(line: string, latin: Font, cjk: () => Font): Run[] {
  const runs: Run[] = []
  for (const char of line || ' ') {
    const last = runs.at(-1)
    const code = char.codePointAt(0)!
    let run: Run
    if (char === ' ' && last) run = { text: char, cjk: last.cjk }
    else if (latin.hasGlyphForCodePoint(code)) run = { text: char, cjk: false }
    else if (cjk().hasGlyphForCodePoint(code)) run = { text: char, cjk: true }
    else run = { text: MISSING, cjk: true }
    if (last?.cjk === run.cjk) last.text += run.text
    else runs.push(run)
  }
  return runs
}

/** Drops what has no picture of its own, such as emoji variation selectors. */
export function printable(value: string): string {
  return (
    value
      .replace(/\r\n?|[\u2028\u2029]/g, '\n')
      .replace(/\t/g, ' ')
      // The CJK font has no rules to join split Hangul or kana (macOS names).
      .replace(/[\u1100-\u11ff]+|[\u3040-\u30ff][\u3099\u309a]/g, (part) =>
        part.normalize('NFC'),
      )
      .replace(/(?!\n)[\p{Cc}\p{Default_Ignorable_Code_Point}]/gu, '')
  )
}
