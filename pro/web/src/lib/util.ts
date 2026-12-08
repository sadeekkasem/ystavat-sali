import type { Hours, Lang } from './types'

/* ---------- safe storage (private mode / blocked storage never breaks the app) ---------- */
export const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key)
      return v == null ? fallback : (JSON.parse(v) as T)
    } catch {
      return fallback
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* ignore */
    }
  },
}

/* ---------- dates (salon-local dates are plain YYYY-MM-DD strings) ---------- */
export const pad = (n: number) => String(n).padStart(2, '0')
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}
/** 0 = Monday … 6 = Sunday, matching the hours array */
export function weekdayIndex(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
}
export function dayDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12))
}
export const LOCALE: Record<Lang, string> = { ar: 'ar-u-nu-latn', fi: 'fi-FI', en: 'en-GB' }
export function fmtDay(day: string, lang: Lang, opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) {
  return dayDate(day).toLocaleDateString(LOCALE[lang], { ...opts, timeZone: 'UTC' })
}
export const isClosed = (hours: Hours[], day: string) => !!hours[weekdayIndex(day)]?.x

export const eur = (n: number | null | undefined) =>
  `${(Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace(/\.00$/, '')} €`

/* ---------- WhatsApp: only digits ever reach the URL ---------- */
export function waNumber(phone: string | null | undefined): string {
  let d = String(phone ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  else if (d.startsWith('0')) d = '358' + d.slice(1)
  return d.length >= 8 && d.length <= 15 ? d : ''
}
export function waLink(phone: string | null | undefined, text: string): string | null {
  const n = waNumber(phone)
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null
}

/* ---------- calendar file for an appointment (no network, generated locally) ---------- */
export function icsUrl(title: string, day: string, time: string, minutes: number, location: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  const start = `${y}${pad(m)}${pad(d)}T${pad(hh)}${pad(mm)}00`
  const endM = hh * 60 + mm + minutes
  const end = `${y}${pad(m)}${pad(d)}T${pad(Math.floor(endM / 60))}${pad(endM % 60)}00`
  const esc = (s: string) => s.replace(/[\\;,]/g, (c) => '\\' + c).replace(/\r?\n/g, ' ')
  const body = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//salon//booking//EN', 'BEGIN:VEVENT',
    `UID:${start}-${Math.random().toString(36).slice(2)}@salon`, `DTSTART:${start}`, `DTEND:${end}`,
    `SUMMARY:${esc(title)}`, `LOCATION:${esc(location)}`, 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n')
  return URL.createObjectURL(new Blob([body], { type: 'text/calendar' }))
}

/* ---------- images: re-encode through a canvas (drops metadata and any embedded content) ---------- */
export async function imageToDataUrl(file: File, maxSide = 256): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('type')
  if (file.size > 8 * 1024 * 1024) throw new Error('size')
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale)
  c.height = Math.round(bmp.height * scale)
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const url = c.toDataURL('image/webp', 0.85)
  return url.startsWith('data:image/webp') ? url : c.toDataURL('image/png')
}

/* ---------- visibility-aware polling ---------- */
export function poll(fn: () => void, ms: number): () => void {
  let t: number | undefined
  const tick = () => {
    if (document.visibilityState === 'visible') fn()
    t = window.setTimeout(tick, ms)
  }
  const onVis = () => {
    if (document.visibilityState === 'visible') fn()
  }
  document.addEventListener('visibilitychange', onVis)
  t = window.setTimeout(tick, ms)
  return () => {
    window.clearTimeout(t)
    document.removeEventListener('visibilitychange', onVis)
  }
}
