import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { SupabaseClient } from '@supabase/supabase-js'
import '../styles/app.css'
import { getClient } from '../lib/config'
import { applyDir, lang, t } from '../lib/i18n'
import { plan } from '../lib/eta'
import type { PublicQueue, PublicSalon } from '../lib/types'
import { LOCALE, poll } from '../lib/util'
import { Logo, NotConfigured, QR, Spinner, useNow } from '../ui/common'

document.documentElement.classList.add('tv')

/* The owner opens this page from Settings with the in-salon code in the URL fragment (#k=…).
   Fragments are never sent to any server; the QR then marks scanners as "in the salon". */
function shopCodeFromHash(): string | null {
  const k = new URLSearchParams(location.hash.slice(1)).get('k')
  return k && /^[0-9a-f]{32}$/.test(k) ? k : null
}

let audio: AudioContext | null = null
function chime() {
  if (!audio) return
  const now = audio.currentTime
  for (const [i, f] of [660, 880].entries()) {
    const o = audio.createOscillator()
    const g = audio.createGain()
    o.frequency.value = f
    g.gain.setValueAtTime(0.0001, now + i * 0.25)
    g.gain.exponentialRampToValueAtTime(0.3, now + i * 0.25 + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.25 + 0.6)
    o.connect(g).connect(audio.destination)
    o.start(now + i * 0.25)
    o.stop(now + i * 0.25 + 0.65)
  }
}

function App() {
  const [db, setDb] = useState<SupabaseClient | null | undefined>(undefined)
  const [salon, setSalon] = useState<PublicSalon | null>(null)
  const [queue, setQueue] = useState<PublicQueue | null>(null)
  const [online, setOnline] = useState(true)
  const [flash, setFlash] = useState<Set<string>>(new Set())
  const [soundOn, setSoundOn] = useState(false)
  const prev = useRef<Map<string, number | null>>(new Map())
  const now = useNow(15000)
  const code = shopCodeFromHash()

  useEffect(() => void getClient().then(setDb), [])
  useEffect(() => {
    if (!db) return
    const loadSalon = async () => {
      const { data } = await db.rpc('public_salon')
      if (data) setSalon(data as PublicSalon)
    }
    const loadQueue = async () => {
      const { data, error } = await db.rpc('public_queue')
      setOnline(!error)
      if (!data) return
      const q = data as PublicQueue
      const changed = new Set<string>()
      for (const b of q.barbers) {
        if (b.num != null && prev.current.has(b.id) && prev.current.get(b.id) !== b.num) changed.add(b.id)
        prev.current.set(b.id, b.num)
      }
      if (changed.size) {
        setFlash(changed)
        chime()
        window.setTimeout(() => setFlash(new Set()), 4000)
      }
      setQueue(q)
    }
    void loadSalon()
    void loadQueue()
    const stopQ = poll(loadQueue, 5000)
    const stopS = poll(loadSalon, 5 * 60000)
    // keep the TV awake where supported
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {})
    return () => {
      stopQ()
      stopS()
      void lock?.release()
    }
  }, [db])

  if (db === undefined) return <Spinner />
  if (db === null) return <NotConfigured />
  if (!salon || !queue) return <Spinner />

  const T = t()
  const p = plan(queue)
  const chairs = queue.barbers.filter((b) => b.on_duty)
  const joinUrl = new URL('./', location.href)
  if (code) joinUrl.searchParams.set('k', code)
  joinUrl.searchParams.set('go', 'join')

  return (
    <div
      class="tvwrap"
      onClick={() => {
        if (!soundOn) {
          audio = new AudioContext()
          setSoundOn(true)
        }
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {})
      }}
    >
      <header class="tvhead">
        <Logo name={salon.name} logo={salon.logo} />
        <h1>{salon.name}</h1>
        <div class="clock" lang={lang.value}>
          {new Date(now).toLocaleTimeString(LOCALE[lang.value], { hour: '2-digit', minute: '2-digit', timeZone: salon.timezone })}
        </div>
      </header>

      <main class="tvbody">
        <section class="tvchairs" aria-live="polite">
          {chairs.map((b) => (
            <div key={b.id} class={`tvchair ${flash.has(b.id) ? 'flash' : ''}`}>
              <div class="who">{b.name}</div>
              {b.num != null ? <div class="tn num">{b.num}</div> : <div class="tn free">{T.free}</div>}
            </div>
          ))}
        </section>
        <aside class="tvside">
          <div class="tvnext">
            <h2>{T.next}</h2>
            {queue.waiting.length === 0 ? (
              <p style="font-size:3vh;color:#a59d90">{T.queueEmpty}</p>
            ) : (
              <ol>
                {queue.waiting.slice(0, 7).map((w) => {
                  const e = p.eta.get(w.num)
                  const who = w.barber ? queue.barbers.find((b) => b.id === w.barber)?.name : null
                  return (
                    <li key={w.num}>
                      <span class="num">{w.num}{who && <small> · {who}</small>}</span>
                      <small class="num">{e != null ? `~${e} ${T.min}` : '—'}</small>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
          {(code || salon.booking_mode !== 'shop') && (
            <div class="tvqr">
              <QR text={joinUrl.toString()} label={T.scanToJoin} />
              <div>
                <b>{T.scanToJoin}</b>
                <div style="font-size:2.6vh;margin-top:1vh">{T.estWait}: <b class="num">{p.newWait != null ? `~${p.newWait} ${T.min}` : '—'}</b></div>
              </div>
            </div>
          )}
        </aside>
      </main>

      <footer class="tvfoot">
        <span>{T.waitingCount}: <b class="num">{queue.waiting.length}</b></span>
        <span>{!online ? '⚠ offline' : !soundOn ? '🔇' : '🔔'}</span>
      </footer>
    </div>
  )
}

applyDir()
render(<App />, document.getElementById('app')!)
