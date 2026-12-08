import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { encode } from 'uqr'
import { lang, setLang, t } from '../lib/i18n'
import type { Lang } from '../lib/types'

/* ---------- refuse to run inside a frame (GitHub Pages cannot send frame-ancestors headers) ---------- */
if (window.top !== window.self) {
  document.documentElement.textContent = ''
  throw new Error('framed')
}

/* ---------- toast ---------- */
const toastMsg = signal<string | null>(null)
let toastTimer: number | undefined
export function toast(msg: string) {
  toastMsg.value = msg
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toastMsg.value = null), 3500)
}
export function Toast() {
  return toastMsg.value ? (
    <div class="toast" role="status" aria-live="polite">
      {toastMsg.value}
    </div>
  ) : null
}

export const Spinner = () => <div class="spinner" role="progressbar" aria-label={t().loading} />

export function LangSwitch() {
  const opts: [Lang, string][] = [['ar', 'ع'], ['fi', 'FI'], ['en', 'EN']]
  return (
    <div class="seg" role="group" aria-label="Language">
      {opts.map(([l, label]) => (
        <button type="button" key={l} aria-pressed={lang.value === l} onClick={() => setLang(l)} lang={l}>
          {label}
        </button>
      ))}
    </div>
  )
}

export function Logo({ name, logo }: { name: string; logo: string }) {
  // logo is validated server-side to be '' or a data:image/ URL
  if (logo && logo.startsWith('data:image/')) return <img class="logo" src={logo} alt="" />
  const initial = (name.trim()[0] || '✂').toUpperCase()
  return <span class="mono" aria-hidden="true">{initial}</span>
}

export function TopBar({ name, logo, children }: { name: string; logo: string; children?: ComponentChildren }) {
  return (
    <header class="top">
      <div class="brand">
        <Logo name={name} logo={logo} />
        <span>{name}</span>
      </div>
      <div class="grow" />
      {children}
      <LangSwitch />
    </header>
  )
}

export function NotConfigured() {
  return (
    <div class="wrap">
      <div class="card stack">
        <h1>⚙️</h1>
        <p>{t().notConfigured}</p>
        <p class="muted small">{t().notConfiguredHint}</p>
      </div>
    </div>
  )
}

export function ErrorBox({ msg, onRetry }: { msg: string; onRetry?: () => void }) {
  return (
    <div class="alert bad" role="alert">
      <div>{msg}</div>
      {onRetry && (
        <button type="button" class="btn sm" style="margin-top:8px" onClick={onRetry}>
          {t().retry}
        </button>
      )}
    </div>
  )
}

/** QR code as inline SVG built from vector rectangles (no images, no innerHTML). */
export function QR({ text, label }: { text: string; label?: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 2 })
  const rects: string[] = []
  for (let y = 0; y < size; y++) {
    let x = 0
    while (x < size) {
      if (data[y][x]) {
        let w = 1
        while (x + w < size && data[y][x + w]) w++
        rects.push(`M${x} ${y}h${w}v1h-${w}z`)
        x += w
      } else x++
    }
  }
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label ?? text} shape-rendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={rects.join('')} fill="#000" />
    </svg>
  )
}

/* ---------- install-as-app button ---------- */
interface BIPEvent extends Event { prompt: () => Promise<void> }
let deferred: BIPEvent | null = null
const canInstall = signal(false)
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferred = e as BIPEvent
  canInstall.value = true
})
window.addEventListener('appinstalled', () => (canInstall.value = false))

export function InstallButton() {
  if (!canInstall.value) return null
  return (
    <button
      type="button"
      class="btn sm"
      onClick={async () => {
        await deferred?.prompt()
        deferred = null
        canInstall.value = false
      }}
    >
      ⬇ {t().install}
    </button>
  )
}

/** Live clock that re-renders once per `ms`. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(id)
  }, [ms])
  return now
}

export function registerSW() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {})
  }
}
