/**
 * Utilidad de exportación de reportes a CSV compatible con Microsoft Excel / Google Sheets.
 * Incluye BOM UTF-8 (\uFEFF) para preservar tildes, eñes y símbolos en español,
 * y escapa comillas/separadores conforme a RFC 4180.
 */

export type CsvCellValue = string | number | boolean | null | undefined

function escapeCsvCell(val: CsvCellValue, separator: string): string {
  if (val === null || val === undefined) return ''
  let str: string
  if (typeof val === 'number') {
    // Con separador ';' (Excel en español) el decimal es la coma: 1.5 se leería como fecha o miles
    str = separator === ';' ? String(val).replace('.', ',') : String(val)
  } else {
    str = String(val).replace(/\r?\n/g, ' ')
    // Evita que Excel ejecute como fórmula un texto escrito por un usuario
    if (/^[=+\-@\t]/.test(str)) str = `'${str}`
  }
  if (str.includes('"') || str.includes(separator)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export interface DownloadCsvOptions {
  filename: string
  headers: string[]
  rows: CsvCellValue[][]
  /** ';' por defecto: es el separador de columnas de Excel en configuración regional es-CO. */
  separator?: ',' | ';'
}

export function downloadCsvReport({
  filename,
  headers,
  rows,
  separator = ';',
}: DownloadCsvOptions): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return

  const headerLine = headers.map((h) => escapeCsvCell(h, separator)).join(separator)
  const bodyLines = rows.map((row) =>
    row.map((cell) => escapeCsvCell(cell, separator)).join(separator)
  )

  // \uFEFF = UTF-8 BOM para que Excel en Windows y macOS detecte UTF-8 automáticamente
  const csvContent = '\uFEFF' + [headerLine, ...bodyLines].join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)

  const safeFilename = filename.endsWith('.csv') ? filename : `${filename}.csv`
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', safeFilename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function getFechaArchivoStamp(): string {
  const now = new Date()
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const hh = String(now.getHours()).padStart(2, '0')
  const mi = String(now.getMinutes()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}_${hh}${mi}`
}
