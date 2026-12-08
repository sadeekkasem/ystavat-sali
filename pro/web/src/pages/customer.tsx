import { render } from 'preact'
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks'
import type { SupabaseClient } from '@supabase/supabase-js'
import '../styles/app.css'
import { errorCode, getClient } from '../lib/config'
import { applyDir, fill, lang, t } from '../lib/i18n'
import { plan } from '../lib/eta'
import type { Hours, MySub, PublicPlan, PublicQueue, PublicSalon, Service, Visit } from '../lib/types'
import { addDays, eur, fmtDay, icsUrl, isClosed, poll, store, weekdayIndex } from '../lib/util'
import { ErrorBox, InstallButton, Logo, NotConfigured, Spinner, Toast, TopBar, registerSW, toast } from '../ui/common'

type Page = 'join' | 'book' | 'prices' | 'plans' | 'info'
type View = { v: 'home' } | { v: Page } | { v: 'visit'; token: string } | { v: 'sub'; token: string }
const PAGES: Page[] = ['join', 'book', 'prices', 'plans', 'info']

const TOKEN_RE = /^[0-9a-f]{32}$/
const SHOP_KEY = 'shopCode'

/* the in-salon QR adds ?k=<code>; remember it for 4 hours, then strip it from the address bar */
function captureShopCode(): string | null {
  const p = new URLSearchParams(location.search)
  const k = p.get('k')
  if (k && TOKEN_RE.test(k)) {
    store.set(SHOP_KEY, { k, exp: Date.now() + 4 * 3600e3 })
    p.delete('k')
    history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : ''))
  }
  const s = store.get<{ k: string; exp: number } | null>(SHOP_KEY, null)
  return s && s.exp > Date.now() && TOKEN_RE.test(s.k) ? s.k : null
}

function readView(): View {
  const p = new URLSearchParams(location.search)
  const token = p.get('v')
  if (token && TOKEN_RE.test(token)) return { v: 'visit', token }
  const sub = p.get('s')
  if (sub && TOKEN_RE.test(sub)) {
    rememberSub(sub)
    return { v: 'sub', token: sub }
  }
  const go = p.get('go') as Page | null
  if (go && PAGES.includes(go)) return { v: go }
  return { v: 'home' }
}
function go(view: View) {
  const q = view.v === 'visit' ? `?v=${view.token}` : view.v === 'sub' ? `?s=${view.token}` : view.v === 'home' ? '' : `?go=${view.v}`
  history.pushState(null, '', location.pathname + q)
  window.dispatchEvent(new Event('popstate'))
  window.scrollTo(0, 0)
}

const svcName = (s: Service | undefined) => (s ? s[lang.value] || s.ar || s.fi || s.en : '')
const myVisits = () => store.get<string[]>('visits', []).filter((x) => TOKEN_RE.test(x))
const rememberVisit = (tok: string) => store.set('visits', [tok, ...myVisits().filter((x) => x !== tok)].slice(0, 5))
const mySubs = () => store.get<string[]>('subs', []).filter((x) => TOKEN_RE.test(x))
function rememberSub(tok: string) { store.set('subs', [tok, ...mySubs().filter((x) => x !== tok)].slice(0, 3)) }
const planName = (p: { ar: string; fi: string; en: string }) => p[lang.value] || p.ar || p.fi || p.en

function App() {
  const [db, setDb] = useState<SupabaseClient | null | undefined>(undefined)
  const [salon, setSalon] = useState<PublicSalon | null>(null)
  const [queue, setQueue] = useState<PublicQueue | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [view, setView] = useState<View>(readView)
  const shopCode = useMemo(captureShopCode, [])

  useEffect(() => {
    const on = () => setView(readView())
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  useEffect(() => void getClient().then(setDb), [])

  const loadSalon = useCallback(async () => {
    if (!db) return
    setErr(null)
    const { data, error } = await db.rpc('public_salon')
    if (error || !data) return setErr(t().err.network)
    setSalon(data as PublicSalon)
    document.title = (data as PublicSalon).name
  }, [db])
  const loadQueue = useCallback(async () => {
    if (!db) return
    const { data } = await db.rpc('public_queue')
    if (data) setQueue(data as PublicQueue)
  }, [db])

  useEffect(() => {
    if (!db) return
    void loadSalon()
    void loadQueue()
    return poll(loadQueue, 15000)
  }, [db, loadSalon, loadQueue])

  if (db === undefined) return <Spinner />
  if (db === null) return <NotConfigured />
  if (err) return <div class="wrap"><ErrorBox msg={err} onRetry={loadSalon} /></div>
  if (!salon) return <Spinner />

  return (
    <>
      <TopBar name={salon.name} logo={salon.logo}><InstallButton /></TopBar>
      <main class="wrap page" key={view.v}>
        {view.v === 'home' && <Home salon={salon} queue={queue} inShop={!!shopCode} />}
        {view.v === 'prices' && <Prices salon={salon} />}
        {view.v === 'plans' && <PlansPage salon={salon} />}
        {view.v === 'info' && <Info salon={salon} />}
        {view.v === 'join' && <Join db={db} salon={salon} queue={queue} shopCode={shopCode} />}
        {view.v === 'book' && <Book db={db} salon={salon} />}
        {view.v === 'visit' && <VisitView db={db} salon={salon} queue={queue} token={view.token} />}
        {view.v === 'sub' && <SubView db={db} salon={salon} token={view.token} />}
      </main>
      <Toast />
    </>
  )
}

/* ------------------------------------------------------------------ */
/** Group consecutive weekdays with the same hours: «الإثنين – الجمعة 10:00 – 18:00». */
function hourGroups(hours: Hours[]) {
  const T = t()
  const out: { label: string; value: string; has: (i: number) => boolean }[] = []
  let i = 0
  while (i < 7) {
    let j = i
    const same = (x: Hours, y: Hours) => x.x === y.x && (x.x || (x.o === y.o && x.c === y.c))
    while (j + 1 < 7 && same(hours[j + 1], hours[i])) j++
    const from = i, to = j
    out.push({
      label: from === to ? T.days[from] : `${T.days[from]} – ${T.days[to]}`,
      value: hours[i].x ? T.closed : `${hours[i].o} – ${hours[i].c}`,
      has: (k: number) => k >= from && k <= to,
    })
    i = j + 1
  }
  return out
}

function PageHead({ title, onBack }: { title: string; onBack?: () => void }) {
  const T = t()
  return (
    <div class="phead">
      <button type="button" class="iconbtn" aria-label={T.back} onClick={onBack ?? (() => go({ v: 'home' }))}>
        <span aria-hidden="true" class="chev back" />
      </button>
      <h1>{title}</h1>
    </div>
  )
}

function NavRow({ icon, title, sub, onClick }: { icon: string; title: string; sub?: string; onClick: () => void }) {
  return (
    <button type="button" class="navrow" onClick={onClick}>
      <span class="ico" aria-hidden="true">{icon}</span>
      <span class="txt"><b>{title}</b>{sub && <small class="muted">{sub}</small>}</span>
      <span aria-hidden="true" class="chev" />
    </button>
  )
}

function Home({ salon, queue, inShop }: { salon: PublicSalon; queue: PublicQueue | null; inShop: boolean }) {
  const T = t()
  const p = queue ? plan(queue) : null
  const serving = queue?.barbers.filter((b) => b.on_duty && b.num != null) ?? []
  const visits = myVisits()
  const subs = mySubs()
  const remoteOk = inShop || salon.booking_mode !== 'shop'
  const todayIdx = weekdayIndex(salon.today)
  const th = salon.hours[todayIdx]
  const todayTxt = th ? (th.x ? T.closedToday : `${T.todayHours} ${th.o} – ${th.c}`) : ''
  return (
    <div class="stack">
      <section class="hero2">
        <div class="hero2-top">
          <Logo name={salon.name} logo={salon.logo} />
          <div style="min-width:0">
            <h1>{salon.name}</h1>
            {todayTxt && <div class={`pill ${th?.x ? 'off' : 'on'}`}><span class="dot" />{todayTxt}</div>}
          </div>
        </div>
        {salon.welcome && <p class="hero2-welcome">{salon.welcome}</p>}
        <div class="hero2-stats">
          <div><b class="num">{serving.length ? serving.map((b) => b.num).join(' · ') : '—'}</b><small>{T.nowServing}</small></div>
          <div><b class="num">{queue ? queue.waiting.length : '…'}</b><small>{T.waitingCount}</small></div>
          <div><b class="num">{p?.newWait != null ? `~${p.newWait}` : '—'}</b><small>{T.waitNow} ({T.min})</small></div>
        </div>
      </section>

      {inShop && <div class="alert ok">✓ {T.inShop}</div>}

      <div class="tiles">
        {remoteOk && (
          <button type="button" class="tile primary" onClick={() => go({ v: 'join' })}>
            <span class="tile-ico" aria-hidden="true">🎟️</span>
            <b>{T.joinQueue}</b>
            <small>{T.joinSub}</small>
          </button>
        )}
        <button type="button" class="tile" onClick={() => go({ v: 'book' })}>
          <span class="tile-ico" aria-hidden="true">📅</span>
          <b>{T.bookTime}</b>
          <small>{T.bookSub}</small>
        </button>
      </div>
      {!remoteOk && <p class="muted small center">{T.err.shop_only}</p>}

      {(visits.length > 0 || subs.length > 0) && (
        <div class="chips">
          {visits.map((v, i) => <button type="button" class="chip" key={v} onClick={() => go({ v: 'visit', token: v })}>🎫 {T.myVisit}{visits.length > 1 ? ` ${i + 1}` : ''}</button>)}
          {subs.length > 0 && <button type="button" class="chip" onClick={() => go({ v: 'sub', token: subs[0] })}>⭐ {T.mySub}</button>}
        </div>
      )}

      <nav class="navlist">
        <NavRow icon="✂️" title={T.pricesTitle} sub={fill(T.servicesCount, { n: String(salon.services.length) })} onClick={() => go({ v: 'prices' })} />
        {salon.plans.length > 0 && <NavRow icon="⭐" title={T.plans} sub={`${salon.plans.length}`} onClick={() => go({ v: 'plans' })} />}
        <NavRow icon="🕘" title={T.infoTitle} sub={todayTxt} onClick={() => go({ v: 'info' })} />
      </nav>
    </div>
  )
}

function Prices({ salon }: { salon: PublicSalon }) {
  const T = t()
  return (
    <div class="stack">
      <PageHead title={T.pricesTitle} />
      <section class="card">
        <ul class="list">
          {salon.services.map((s) => (
            <li key={s.id}>
              <span style="flex:1;min-width:0">{svcName(s)}<small class="muted" style="display:block">{s.minutes} {T.min}</small></span>
              <b class="num price">{eur(s.price)}</b>
            </li>
          ))}
        </ul>
      </section>
      <button type="button" class="btn primary block big" onClick={() => go({ v: 'book' })}>📅 {T.bookTime}</button>
    </div>
  )
}

function Info({ salon }: { salon: PublicSalon }) {
  const T = t()
  const todayIdx = weekdayIndex(salon.today)
  return (
    <div class="stack">
      <PageHead title={T.infoTitle} />
      <section class="card">
        <h2>{T.hours}</h2>
        <table>
          <tbody>
            {hourGroups(salon.hours).map((g) => (
              <tr key={g.label} class={g.has(todayIdx) ? 'today' : ''}>
                <td>{g.label}</td>
                <td class="n ltr">{g.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {(salon.address || salon.phone || salon.instagram) && (
        <section class="card stack">
          {salon.address && <p style="margin:0">📍 {salon.address}{salon.city ? `، ${salon.city}` : ''}</p>}
          <div class="row">
            {salon.address && (
              <a class="btn sm" target="_blank" rel="noopener noreferrer"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${salon.address} ${salon.city}`)}`}>
                🧭 {T.directions}
              </a>
            )}
            {salon.phone && <a class="btn sm ltr" href={`tel:${salon.phone.replace(/[^+0-9]/g, '')}`}>📞 {salon.phone}</a>}
            {salon.instagram && (
              <a class="btn sm" target="_blank" rel="noopener noreferrer"
                href={`https://instagram.com/${encodeURIComponent(salon.instagram.replace(/^@/, '').replace(/[^\w.]/g, ''))}`}>
                Instagram
              </a>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
function planCovers(salon: PublicSalon, p: PublicPlan) {
  const T = t()
  if (!p.services.length) return T.allServices
  return p.services.map((id) => svcName(salon.services.find((s) => s.id === id))).filter(Boolean).join('، ')
}

function PlansPage({ salon }: { salon: PublicSalon }) {
  const T = t()
  const [id, setId] = useState(salon.plans[0]?.id ?? '')
  const p = salon.plans.find((x) => x.id === id)
  return (
    <div class="stack">
      <PageHead title={T.plans} />
      <section class="card stack">
        <label class="field"><span>{T.pickPlan}</span>
          <select value={id} onChange={(e) => setId(e.currentTarget.value)}>
            {salon.plans.map((x) => (
              <option key={x.id} value={x.id}>{planName(x)} · {eur(x.price)} {x.period === 'year' ? T.perYear : T.perMonth}</option>
            ))}
          </select>
        </label>
        {p && (
          <div class="plancard">
            <div class="row between">
              <b>{planName(p)}</b>
              <span class="badge">{p.period === 'year' ? T.yearly : T.monthly}</span>
            </div>
            <div class="plancard-price num">{eur(p.price)} <small>{p.period === 'year' ? T.perYear : T.perMonth}</small></div>
            <ul class="ticks">
              <li>{p.visits ? fill(T.visitsPM, { n: String(p.visits) }) : T.oncePerDay}</li>
              <li>{planCovers(salon, p)}</li>
            </ul>
          </div>
        )}
        <p class="muted small" style="margin:0">{T.plansHint}</p>
      </section>
    </div>
  )
}

function SubView({ db, salon, token }: { db: SupabaseClient; salon: PublicSalon; token: string }) {
  const T = t()
  const [sub, setSub] = useState<MySub | null | undefined>(undefined)
  useEffect(() => {
    void db.rpc('my_subscription', { p_token: token }).then(({ data, error }) => setSub(error ? null : ((data as MySub | null) ?? null)))
  }, [db, token])
  if (sub === undefined) return <Spinner />
  if (sub === null) return <div class="card"><p>{T.subNotFound}</p><button type="button" class="btn" onClick={() => go({ v: 'home' })}>{T.back}</button></div>
  const ok = sub.valid
  return (
    <div class="stack">
      <section class={`card center ${ok ? 'hero' : ''}`}>
        <div class="muted">{planName(sub.plan)} · {sub.plan.period === 'year' ? T.yearly : T.monthly}</div>
        <h2 style="margin:.4em 0 0">{sub.name}</h2>
        <div class="muted small" style="margin-top:12px">{T.memberCode}</div>
        <div class="stat ltr" style="font-size:2.6rem;letter-spacing:.15em">{sub.code}</div>
        <p class="small muted">{T.showCode}</p>
        {sub.status === 'cancelled' ? <p class="badge bad">{T.subCancelled}</p> : !ok ? <p class="badge bad">{T.subExpired}</p> : null}
      </section>
      <section class="card">
        <table>
          <tbody>
            <tr><td>{T.validUntil}</td><td class="n">{fmtDay(sub.end_date, lang.value, { day: 'numeric', month: 'long', year: 'numeric' })}</td></tr>
            <tr><td>{T.remainingThisMonth}</td><td class="n">{sub.remaining == null ? T.oncePerDay : `${sub.remaining} / ${sub.limit}`}</td></tr>
            {sub.used_today && <tr><td colSpan={2}><span class="badge ok">✓ {T.subUsedToday}</span></td></tr>}
          </tbody>
        </table>
      </section>
      <p class="muted small center">{salon.name}</p>
      <button type="button" class="btn ghost block" onClick={() => go({ v: 'home' })}>{T.back}</button>
    </div>
  )
}

function ServicePicker({ salon, value, onChange }: { salon: PublicSalon; value: string; onChange: (id: string) => void }) {
  const T = t()
  return (
    <label class="field"><span>{T.service}</span>
      <select value={value} onChange={(e) => onChange(e.currentTarget.value)}>
        {salon.services.map((s) => (
          <option key={s.id} value={s.id}>{svcName(s)} · {s.minutes} {T.min} · {eur(s.price)}</option>
        ))}
      </select>
    </label>
  )
}

function Steps({ labels, at }: { labels: string[]; at: number }) {
  return (
    <ol class="steps" aria-label="steps">
      {labels.map((l, i) => (
        <li key={l} class={i < at ? 'done' : i === at ? 'cur' : ''} aria-current={i === at ? 'step' : undefined}>
          <span class="n num">{i < at ? '✓' : i + 1}</span><span class="l">{l}</span>
        </li>
      ))}
    </ol>
  )
}

function Summary({ rows }: { rows: [string, string][] }) {
  return (
    <div class="summary">
      {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} class="row between"><span class="muted">{k}</span><b>{v}</b></div>)}
    </div>
  )
}

function ContactFields(p: {
  name: string; setName: (v: string) => void; phone: string; setPhone: (v: string) => void; consent: boolean; setConsent: (v: boolean) => void
}) {
  const T = t()
  return (
    <>
      <label class="field"><span>{T.name}</span>
        <input value={p.name} onInput={(e) => p.setName(e.currentTarget.value)} maxLength={40} autocomplete="given-name" required />
      </label>
      <label class="field"><span>{T.phone}</span>
        <input value={p.phone} onInput={(e) => p.setPhone(e.currentTarget.value)} maxLength={20} type="tel" inputMode="tel" autocomplete="tel" class="ltr" />
      </label>
      <label class="check small">
        <input type="checkbox" checked={p.consent} onChange={(e) => p.setConsent(e.currentTarget.checked)} />
        <span>{T.consent}</span>
      </label>
    </>
  )
}

function useContact() {
  const saved = store.get<{ name: string; phone: string }>('me', { name: '', phone: '' })
  const [name, setName] = useState(saved.name)
  const [phone, setPhone] = useState(saved.phone)
  const [consent, setConsent] = useState(false)
  const remember = () => store.set('me', { name: name.trim(), phone: phone.trim() })
  return { name, setName, phone, setPhone, consent, setConsent, remember }
}

function BarberChips({ salon, value, onChange, waits }: {
  salon: PublicSalon; value: string | null; onChange: (id: string | null) => void; waits?: { any: number | null; of: (id: string) => number | null | undefined }
}) {
  const T = t()
  return (
    <div class="field"><span>{T.barber}</span>
      <div class="chips">
        <button type="button" class="chip" aria-pressed={value === null} onClick={() => onChange(null)}>
          {T.any}{waits?.any != null ? ` · ~${waits.any} ${T.min}` : ''}
        </button>
        {salon.barbers.map((b) => {
          const w = waits?.of(b.id)
          const off = waits && w == null
          return (
            <button type="button" class="chip" key={b.id} aria-pressed={value === b.id} disabled={!!off} onClick={() => onChange(b.id)}>
              {b.name}{waits ? (w != null ? ` · ~${w} ${T.min}` : ` · ${T.notOnDuty}`) : ''}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Join({ db, salon, queue, shopCode }: { db: SupabaseClient; salon: PublicSalon; queue: PublicQueue | null; shopCode: string | null }) {
  const T = t()
  const [step, setStep] = useState(0)
  const [service, setService] = useState(salon.services[0]?.id ?? '')
  const [barber, setBarber] = useState<string | null>(null)
  const c = useContact()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const p = queue ? plan(queue) : null
  const svc = salon.services.find((s) => s.id === service)
  const wait = barber ? p?.barberWait.get(barber) : p?.newWait

  async function submit(e: Event) {
    e.preventDefault()
    if (!c.consent) return setErr(T.err.consent_required)
    setBusy(true)
    setErr(null)
    const { data, error } = await db.rpc('join_queue', {
      p_service: service, p_barber: barber, p_name: c.name.trim(), p_phone: c.phone.trim() || null,
      p_lang: lang.value, p_consent: true, p_shop_code: shopCode,
    })
    setBusy(false)
    if (error || !data) return setErr(T.err[errorCode(error)])
    c.remember()
    rememberVisit((data as { token: string }).token)
    go({ v: 'visit', token: (data as { token: string }).token })
  }

  return (
    <div class="stack">
      <PageHead title={T.joinQueue} onBack={step ? () => setStep(step - 1) : undefined} />
      <Steps labels={[T.stepService, T.stepYou]} at={step} />
      {step === 0 ? (
        <section class="card stack">
          <ServicePicker salon={salon} value={service} onChange={setService} />
          <BarberChips salon={salon} value={barber} onChange={setBarber}
            waits={{ any: p?.newWait ?? null, of: (id) => p?.barberWait.get(id) ?? undefined }} />
          <button type="button" class="btn primary block big" disabled={!service} onClick={() => setStep(1)}>{T.continueBtn}</button>
        </section>
      ) : (
        <form class="card stack" onSubmit={submit}>
          <Summary rows={[
            [T.service, svcName(svc)],
            [T.barber, barber ? salon.barbers.find((b) => b.id === barber)?.name ?? '' : T.any],
            [T.estWait, wait != null ? `~${wait} ${T.min}` : ''],
          ]} />
          <ContactFields {...c} />
          {err && <ErrorBox msg={err} />}
          <button class="btn primary block big" disabled={busy || !service || c.name.trim().length < 2}>{T.confirm}</button>
        </form>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
function Book({ db, salon }: { db: SupabaseClient; salon: PublicSalon }) {
  const T = t()
  const [step, setStep] = useState(0)
  const [service, setService] = useState(salon.services[0]?.id ?? '')
  const [barber, setBarber] = useState<string | null>(null)
  const days = useMemo(() => Array.from({ length: salon.book_days + 1 }, (_, i) => addDays(salon.today, i)), [salon])
  const [day, setDay] = useState(() => days.find((d) => !isClosed(salon.hours, d)) ?? days[0])
  const [slots, setSlots] = useState<string[] | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const c = useContact()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const svc = salon.services.find((s) => s.id === service)

  const loadSlots = useCallback(async () => {
    setSlots(null)
    setTime(null)
    if (!service) return setSlots([])
    const { data, error } = await db.rpc('public_slots', { p_day: day, p_service: service, p_barber: barber })
    setSlots(error ? [] : ((data as string[] | null) ?? []))
  }, [db, day, service, barber])
  useEffect(() => { if (step === 1) void loadSlots() }, [loadSlots, step])

  async function submit(e: Event) {
    e.preventDefault()
    if (!time) return
    if (!c.consent) return setErr(T.err.consent_required)
    setBusy(true)
    setErr(null)
    const { data, error } = await db.rpc('book_appointment', {
      p_day: day, p_time: time, p_service: service, p_barber: barber, p_name: c.name.trim(),
      p_phone: c.phone.trim() || null, p_lang: lang.value, p_consent: true,
    })
    setBusy(false)
    if (error || !data) {
      const code = errorCode(error)
      setErr(T.err[code])
      if (code === 'slot_taken') { setStep(1); void loadSlots() }
      return
    }
    c.remember()
    rememberVisit((data as { token: string }).token)
    go({ v: 'visit', token: (data as { token: string }).token })
  }

  return (
    <div class="stack">
      <PageHead title={T.bookTime} onBack={step ? () => setStep(step - 1) : undefined} />
      <Steps labels={[T.stepService, T.stepTime, T.stepYou]} at={step} />
      {step === 0 && (
        <section class="card stack">
          <ServicePicker salon={salon} value={service} onChange={setService} />
          <BarberChips salon={salon} value={barber} onChange={setBarber} />
          <button type="button" class="btn primary block big" disabled={!service} onClick={() => setStep(1)}>{T.continueBtn}</button>
        </section>
      )}
      {step === 1 && (
        <section class="card stack">
          <div class="field"><span>{T.pickDay}</span>
            <div class="days">
              {days.map((d, i) => (
                <button type="button" key={d} aria-pressed={d === day} disabled={isClosed(salon.hours, d)} onClick={() => setDay(d)}>
                  <small>{i === 0 ? T.today : i === 1 ? T.tomorrow : fmtDay(d, lang.value, { weekday: 'short' })}</small>
                  <b class="num">{Number(d.slice(8))}</b>
                  <small>{fmtDay(d, lang.value, { month: 'short' })}</small>
                </button>
              ))}
            </div>
          </div>
          <div class="field"><span>{T.pickTime} — {fmtDay(day, lang.value)}</span>
            {slots === null ? <Spinner /> : slots.length === 0 ? <p class="muted">{T.noSlots}</p> : (
              <div class="slots">
                {slots.map((s) => <button type="button" key={s} class="num" aria-pressed={time === s} onClick={() => setTime(s)}>{s}</button>)}
              </div>
            )}
          </div>
          {err && <ErrorBox msg={err} />}
          <button type="button" class="btn primary block big" disabled={!time} onClick={() => { setErr(null); setStep(2) }}>
            {T.continueBtn}{time ? ` · ${time}` : ''}
          </button>
        </section>
      )}
      {step === 2 && time && (
        <form class="card stack" onSubmit={submit}>
          <Summary rows={[
            [T.service, svc ? `${svcName(svc)} · ${eur(svc.price)}` : ''],
            [T.barber, barber ? salon.barbers.find((b) => b.id === barber)?.name ?? '' : T.any],
            [T.stepTime, `${fmtDay(day, lang.value)} · ${time}`],
          ]} />
          <ContactFields {...c} />
          {err && <ErrorBox msg={err} />}
          <button class="btn primary block big" disabled={busy || c.name.trim().length < 2}>{T.confirm} · {time}</button>
        </form>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
function VisitView({ db, salon, queue, token }: { db: SupabaseClient; salon: PublicSalon; queue: PublicQueue | null; token: string }) {
  const T = t()
  const [visit, setVisit] = useState<Visit | null | undefined>(undefined)
  const [confirmCancel, setConfirmCancel] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await db.rpc('my_visit', { p_token: token })
    if (!error) setVisit((data as Visit | null) ?? null)
  }, [db, token])
  useEffect(() => {
    void load()
    return poll(load, 10000)
  }, [load])

  // alert once when the customer is called
  const status = visit?.ticket?.status
  useEffect(() => {
    if (status !== 'serving') return
    const key = `called:${token}`
    if (store.get(key, false)) return
    store.set(key, true)
    try { navigator.vibrate?.([300, 150, 300, 150, 600]) } catch { /* ignore */ }
    toast(T.yourTurn)
  }, [status, token, T.yourTurn])

  if (visit === undefined) return <Spinner />
  if (visit === null) return <div class="card"><p>{T.visitNotFound}</p><button type="button" class="btn" onClick={() => go({ v: 'home' })}>{T.back}</button></div>

  const { appointment: a, ticket: k } = visit
  const svc = salon.services.find((s) => s.id === (k?.service ?? a?.service))
  const eta = k && queue ? plan(queue).eta.get(k.num) : undefined
  const canCancel = (k?.status === 'waiting') || (!k && a?.status === 'booked')

  async function cancel() {
    const { data } = await db.rpc('cancel_visit', { p_token: token })
    setConfirmCancel(false)
    if (data) toast(T.visitCancelled)
    void load()
  }
  async function postpone() {
    const { data } = await db.rpc('postpone_visit', { p_token: token })
    if (data) toast('✓')
    void load()
  }

  return (
    <div class="stack">
      {k ? (
        <section class={`card ${k.status === 'serving' ? 'hero' : ''} center`}>
          <div class="muted">{T.yourNumber}</div>
          <div class="stat num" style="font-size:4rem">{k.num}</div>
          {k.status === 'waiting' && (
            <>
              <p>{T.ahead}: <b class="num">{k.ahead}</b> {T.people}</p>
              {eta != null && <p>{T.estWait}: <b class="num">~{eta}</b> {T.minutes}</p>}
              <p class="muted small">{T.keepPage}</p>
            </>
          )}
          {k.status === 'serving' && <p><b>{T.yourTurn}</b>{k.served_by ? ` — ${T.servedBy} ${k.served_by}` : ''}</p>}
          {k.status === 'done' && <p>{T.visitDone}</p>}
          {k.status === 'cancelled' && <p class="muted">{T.visitCancelled}</p>}
          {k.status === 'noshow' && <p class="muted">{T.noShow}</p>}
          <p class="muted small">{svcName(svc)}</p>
        </section>
      ) : a && (
        <section class="card center">
          <div class="muted">{T.apptAt}</div>
          <div class="stat num ltr">{a.time}</div>
          <p>{fmtDay(a.day, lang.value)}</p>
          <p class="muted">{svcName(svc)} · {a.barber}</p>
          {a.status === 'cancelled' && <p class="badge bad">{T.visitCancelled}</p>}
          {a.status === 'booked' && svc && (
            <a class="btn sm" download="appointment.ics"
              href={icsUrl(`${svcName(svc)} – ${salon.name}`, a.day, a.time, svc.minutes, `${salon.address} ${salon.city}`.trim())}>
              🗓 {T.addCal}
            </a>
          )}
        </section>
      )}
      {k && a && <p class="muted small center">{T.apptQueued} ({a.time})</p>}

      {canCancel && (
        <div class="grid2">
          {k?.status === 'waiting' && k.ahead >= 0 && <button type="button" class="btn" onClick={postpone}>↓ {T.postpone}</button>}
          {!confirmCancel ? (
            <button type="button" class="btn danger" onClick={() => setConfirmCancel(true)}>{T.cancelVisit}</button>
          ) : (
            <div class="row">
              <span>{T.cancelAsk}</span>
              <button type="button" class="btn danger sm" onClick={cancel}>{T.yes}</button>
              <button type="button" class="btn sm" onClick={() => setConfirmCancel(false)}>{T.no}</button>
            </div>
          )}
        </div>
      )}
      <button type="button" class="btn ghost block" onClick={() => go({ v: 'home' })}>{T.back}</button>
    </div>
  )
}

applyDir()
registerSW()
render(<App />, document.getElementById('app')!)
