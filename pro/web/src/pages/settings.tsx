import { render } from 'preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import type { SupabaseClient } from '@supabase/supabase-js'
import '../styles/app.css'
import { errorCode } from '../lib/config'
import { applyDir, t } from '../lib/i18n'
import type { BarberRow, Hours, PayModel, PlanRow, SalonRow, ServiceRow, StaffMe } from '../lib/types'
import { eur, imageToDataUrl } from '../lib/util'
import { ErrorBox, Logo, QR, Spinner, toast } from '../ui/common'
import { SALON_COLS, Shell, StaffGate } from '../ui/auth'

const SERVICE_COLS = 'id,name_ar,name_fi,name_en,minutes,price,active,sort'
const BARBER_COLS = 'id,name,user_id,pay_model,pct,rent,active,on_duty,current_ticket,speed,sort'
type Tab = 'salon' | 'hours' | 'services' | 'plans' | 'barbers' | 'booking'
const PLAN_COLS = 'id,name_ar,name_fi,name_en,period,visits_per_month,price,service_ids,active,sort'

function App() {
  return (
    <StaffGate title={t().settingsTitle}>
      {({ db, me }) => (me.owner ? <Settings db={db} me={me} /> : (
        <Shell title={t().settingsTitle} db={db} email={me.email}><div class="card">{t().ownerOnly}</div></Shell>
      ))}
    </StaffGate>
  )
}

function Settings({ db, me }: { db: SupabaseClient; me: StaffMe }) {
  const T = t()
  const [tab, setTab] = useState<Tab>('salon')
  const [salon, setSalon] = useState<SalonRow | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await db.from('salon').select(SALON_COLS).eq('id', 1).single()
    if (error) return setErr(T.err.network)
    setSalon(data as SalonRow)
  }, [db, T])
  useEffect(() => void load(), [load])

  async function saveSalon(patch: Partial<SalonRow>) {
    const { error } = await db.from('salon').update(patch).eq('id', 1)
    if (error) return toast(error.message.includes('check') ? T.badImage : T.err[errorCode(error)])
    toast('✓ ' + T.saved)
    await load()
  }

  const tabs: [Tab, string][] = [['salon', T.tabSalon], ['hours', T.tabHours], ['services', T.tabServices], ['plans', T.tabPlans], ['barbers', T.tabBarbers], ['booking', T.tabBooking]]
  return (
    <Shell title={T.settingsTitle} db={db} email={me.email} nav={<a class="btn sm" href="./staff.html">✂ {T.staffTitle}</a>}>
      <div class="tabs" role="tablist">
        {tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {err && <ErrorBox msg={err} onRetry={load} />}
      {!salon ? <Spinner /> : (
        <div style="max-width:760px">
          {tab === 'salon' && <SalonForm salon={salon} save={saveSalon} />}
          {tab === 'hours' && <HoursForm hours={salon.hours} save={(hours) => saveSalon({ hours })} />}
          {tab === 'services' && <Services db={db} />}
          {tab === 'plans' && <Plans db={db} />}
          {tab === 'barbers' && <Barbers db={db} />}
          {tab === 'booking' && <Booking db={db} salon={salon} save={saveSalon} />}
        </div>
      )}
    </Shell>
  )
}

/* ------------------------------------------------------------------ */
function SalonForm({ salon, save }: { salon: SalonRow; save: (p: Partial<SalonRow>) => Promise<void> }) {
  const T = t()
  const [f, setF] = useState(salon)
  const set = <K extends keyof SalonRow>(k: K, v: SalonRow[K]) => setF({ ...f, [k]: v })
  const text = (k: 'name' | 'owner_name' | 'address' | 'city' | 'phone' | 'email' | 'instagram', label: string, max = 80, ltr = false) => (
    <label class="field"><span>{label}</span>
      <input value={f[k]} maxLength={max} class={ltr ? 'ltr' : ''} onInput={(e) => set(k, e.currentTarget.value)} />
    </label>
  )
  return (
    <form class="card stack" onSubmit={(e) => { e.preventDefault(); void save({
      name: f.name.trim(), owner_name: f.owner_name.trim(), address: f.address.trim(), city: f.city.trim(), phone: f.phone.trim(),
      email: f.email.trim(), instagram: f.instagram.trim(), welcome: f.welcome.trim(), logo: f.logo, timezone: f.timezone,
    }) }}>
      <div class="row">
        <Logo name={f.name} logo={f.logo} />
        <label class="btn sm">{T.logoPick}
          <input type="file" accept="image/png,image/jpeg,image/webp" class="sr"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (!file) return
              try { set('logo', await imageToDataUrl(file)) } catch { toast(T.badImage) }
            }} />
        </label>
        {f.logo && <button type="button" class="btn sm ghost" onClick={() => set('logo', '')}>{T.logoRemove}</button>}
      </div>
      <div class="grid2">
        {text('name', T.salonName, 60)}
        {text('owner_name', T.ownerName, 60)}
        {text('address', T.address, 120)}
        {text('city', T.city, 60)}
        {text('phone', T.salonPhone, 25, true)}
        {text('email', T.email, 120, true)}
        {text('instagram', T.instagram, 40, true)}
        <label class="field"><span>{T.timezone}</span>
          <select value={f.timezone} onChange={(e) => set('timezone', e.currentTarget.value)}>
            {['Europe/Helsinki', 'Europe/Stockholm', 'Europe/Berlin', 'Europe/London', 'Asia/Riyadh', 'Asia/Dubai'].map((z) => <option key={z}>{z}</option>)}
          </select>
        </label>
      </div>
      <label class="field"><span>{T.welcome}</span>
        <textarea maxLength={300} value={f.welcome} onInput={(e) => set('welcome', e.currentTarget.value)} />
      </label>
      <button class="btn primary">{T.save}</button>
    </form>
  )
}

function HoursForm({ hours, save }: { hours: Hours[]; save: (h: Hours[]) => Promise<void> }) {
  const T = t()
  const [h, setH] = useState<Hours[]>(hours)
  const upd = (i: number, p: Partial<Hours>) => setH(h.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const bad = h.some((x) => !x.x && x.o >= x.c)
  return (
    <form class="card" onSubmit={(e) => { e.preventDefault(); if (!bad) void save(h) }}>
      <table>
        <thead><tr><th>{T.day}</th><th>{T.opens}</th><th>{T.closes}</th><th>{T.closed}</th></tr></thead>
        <tbody>
          {h.map((x, i) => (
            <tr key={i}>
              <td>{T.days[i]}</td>
              <td><input type="time" class="ltr" step={900} value={x.o} disabled={x.x} onChange={(e) => upd(i, { o: e.currentTarget.value })} /></td>
              <td><input type="time" class="ltr" step={900} value={x.c} disabled={x.x} onChange={(e) => upd(i, { c: e.currentTarget.value })} /></td>
              <td><input type="checkbox" checked={x.x} aria-label={T.closed} onChange={(e) => upd(i, { x: e.currentTarget.checked })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button class="btn primary" style="margin-top:12px" disabled={bad}>{T.save}</button>
    </form>
  )
}

/* ------------------------------------------------------------------ */
function Services({ db }: { db: SupabaseClient }) {
  const T = t()
  const [rows, setRows] = useState<ServiceRow[] | null>(null)
  const load = useCallback(async () => {
    const { data } = await db.from('services').select(SERVICE_COLS).order('sort').order('name_ar')
    setRows((data as ServiceRow[]) ?? [])
  }, [db])
  useEffect(() => void load(), [load])

  async function save(s: ServiceRow) {
    const body = {
      name_ar: s.name_ar.trim(), name_fi: s.name_fi.trim(), name_en: s.name_en.trim(),
      minutes: Math.round(s.minutes), price: Math.round(s.price * 100) / 100, active: s.active, sort: s.sort,
    }
    const { error } = s.id ? await db.from('services').update(body).eq('id', s.id) : await db.from('services').insert(body)
    if (error) return toast(T.err.network)
    toast('✓ ' + T.saved)
    await load()
  }
  async function remove(id: string) {
    if (!confirm(T.deleteAsk)) return
    const { error } = await db.from('services').delete().eq('id', id)
    if (error) return toast(error.code === '23503' ? T.inUse : T.err.network)
    await load()
  }

  if (!rows) return <Spinner />
  const blank: ServiceRow = { id: '', name_ar: '', name_fi: '', name_en: '', minutes: 30, price: 20, active: true, sort: rows.length + 1 }
  return (
    <div class="stack">
      {[...rows, blank].map((s) => <ServiceEditor key={s.id || 'new'} s={s} save={save} remove={remove} />)}
    </div>
  )
}

function ServiceEditor({ s, save, remove }: { s: ServiceRow; save: (s: ServiceRow) => Promise<void>; remove: (id: string) => Promise<void> }) {
  const T = t()
  const [f, setF] = useState(s)
  useEffect(() => setF(s), [s])
  const set = <K extends keyof ServiceRow>(k: K, v: ServiceRow[K]) => setF({ ...f, [k]: v })
  const ok = (f.name_ar.trim() || f.name_fi.trim() || f.name_en.trim()) && f.minutes >= 5 && f.minutes <= 240 && f.price >= 0
  return (
    <form class="card" onSubmit={async (e) => { e.preventDefault(); if (!ok) return; await save(f); if (!s.id) setF(s) }}>
      {!s.id && <h3>+ {T.add}</h3>}
      <div class="grid2">
        <label class="field"><span>{T.nameAr}</span><input dir="rtl" maxLength={60} value={f.name_ar} onInput={(e) => set('name_ar', e.currentTarget.value)} /></label>
        <label class="field"><span>{T.nameFi}</span><input dir="ltr" maxLength={60} value={f.name_fi} onInput={(e) => set('name_fi', e.currentTarget.value)} /></label>
        <label class="field"><span>{T.nameEn}</span><input dir="ltr" maxLength={60} value={f.name_en} onInput={(e) => set('name_en', e.currentTarget.value)} /></label>
        <label class="field"><span>{T.duration}</span><input type="number" min={5} max={240} step={5} class="ltr" value={f.minutes} onInput={(e) => set('minutes', Number(e.currentTarget.value))} /></label>
        <label class="field"><span>{T.price}</span><input type="number" min={0} max={9999} step={0.5} class="ltr" value={f.price} onInput={(e) => set('price', Number(e.currentTarget.value))} /></label>
        <label class="check" style="align-self:end;padding-bottom:12px"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.currentTarget.checked)} /><span>{T.active}</span></label>
      </div>
      <div class="row" style="margin-top:10px">
        <button class="btn primary sm" disabled={!ok}>{s.id ? T.save : T.add}</button>
        {s.id && <button type="button" class="btn sm danger" onClick={() => remove(s.id)}>{T.delete}</button>}
      </div>
    </form>
  )
}

/* ------------------------------------------------------------------ */
function Plans({ db }: { db: SupabaseClient }) {
  const T = t()
  const [rows, setRows] = useState<PlanRow[] | null>(null)
  const [services, setServices] = useState<ServiceRow[]>([])
  const load = useCallback(async () => {
    const [p, s] = await Promise.all([
      db.from('plans').select(PLAN_COLS).order('sort').order('price'),
      db.from('services').select(SERVICE_COLS).order('sort'),
    ])
    setRows((p.data as PlanRow[]) ?? [])
    setServices((s.data as ServiceRow[]) ?? [])
  }, [db])
  useEffect(() => void load(), [load])

  async function save(p: PlanRow) {
    const body = {
      name_ar: p.name_ar.trim(), name_fi: p.name_fi.trim(), name_en: p.name_en.trim(), period: p.period,
      visits_per_month: p.visits_per_month && p.visits_per_month > 0 ? Math.min(31, Math.round(p.visits_per_month)) : null,
      price: Math.round(p.price * 100) / 100, service_ids: p.service_ids, active: p.active, sort: p.sort,
    }
    const { error } = p.id ? await db.from('plans').update(body).eq('id', p.id) : await db.from('plans').insert(body)
    if (error) return toast(T.err.network)
    toast('✓ ' + T.saved)
    await load()
  }
  async function remove(id: string) {
    if (!confirm(T.deleteAsk)) return
    const { error } = await db.from('plans').delete().eq('id', id)
    if (error) return toast(error.code === '23503' ? T.inUse : T.err.network)
    await load()
  }
  if (!rows) return <Spinner />
  const blank: PlanRow = { id: '', name_ar: '', name_fi: '', name_en: '', period: 'month', visits_per_month: 2, price: 45, service_ids: [], active: true, sort: rows.length + 1 }
  return <div class="stack">{[...rows, blank].map((p) => <PlanEditor key={p.id || 'new'} p={p} services={services} save={save} remove={remove} />)}</div>
}

function PlanEditor({ p, services, save, remove }: { p: PlanRow; services: ServiceRow[]; save: (p: PlanRow) => Promise<void>; remove: (id: string) => Promise<void> }) {
  const T = t()
  const [f, setF] = useState(p)
  useEffect(() => setF(p), [p])
  const set = <K extends keyof PlanRow>(k: K, v: PlanRow[K]) => setF({ ...f, [k]: v })
  const toggle = (id: string) => set('service_ids', f.service_ids.includes(id) ? f.service_ids.filter((x) => x !== id) : [...f.service_ids, id])
  const ok = (f.name_ar.trim() || f.name_fi.trim() || f.name_en.trim()) && f.price >= 0
  return (
    <form class="card stack" onSubmit={async (e) => { e.preventDefault(); if (!ok) return; await save(f); if (!p.id) setF(p) }}>
      {!p.id && <h3>+ {T.add}</h3>}
      <div class="grid2">
        <label class="field"><span>{T.nameAr}</span><input dir="rtl" maxLength={60} value={f.name_ar} onInput={(e) => set('name_ar', e.currentTarget.value)} /></label>
        <label class="field"><span>{T.nameFi}</span><input dir="ltr" maxLength={60} value={f.name_fi} onInput={(e) => set('name_fi', e.currentTarget.value)} /></label>
        <label class="field"><span>{T.nameEn}</span><input dir="ltr" maxLength={60} value={f.name_en} onInput={(e) => set('name_en', e.currentTarget.value)} /></label>
        <label class="field"><span>{T.planPeriod}</span>
          <select value={f.period} onChange={(e) => set('period', e.currentTarget.value as 'month' | 'year')}>
            <option value="month">{T.monthly}</option><option value="year">{T.yearly}</option>
          </select>
        </label>
        <label class="field"><span>{T.visitsField}</span>
          <input type="number" min={1} max={31} class="ltr" value={f.visits_per_month ?? ''}
            onInput={(e) => set('visits_per_month', e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} />
        </label>
        <label class="field"><span>{T.price} ({f.period === 'year' ? T.perYear : T.perMonth})</span>
          <input type="number" min={0} step={1} class="ltr" value={f.price} onInput={(e) => set('price', Number(e.currentTarget.value))} />
        </label>
      </div>
      <div>
        <div class="small muted" style="margin-bottom:6px">{T.covered}</div>
        <div class="chips">
          {services.map((s) => (
            <button type="button" class="chip" key={s.id} aria-pressed={f.service_ids.includes(s.id)} onClick={() => toggle(s.id)}>
              {s.name_ar || s.name_fi} · {eur(s.price)}
            </button>
          ))}
        </div>
      </div>
      <label class="check"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.currentTarget.checked)} /><span>{T.active}</span></label>
      <div class="row">
        <button class="btn primary sm" disabled={!ok}>{p.id ? T.save : T.add}</button>
        {p.id && <button type="button" class="btn sm danger" onClick={() => remove(p.id)}>{T.delete}</button>}
      </div>
    </form>
  )
}

/* ------------------------------------------------------------------ */
function Barbers({ db }: { db: SupabaseClient }) {
  const T = t()
  const [rows, setRows] = useState<BarberRow[] | null>(null)
  const [emails, setEmails] = useState<Record<string, string>>({})
  const load = useCallback(async () => {
    const [b, e] = await Promise.all([
      db.from('barbers').select(BARBER_COLS).order('sort').order('name'),
      db.rpc('owner_linked_emails'),
    ])
    setRows((b.data as BarberRow[]) ?? [])
    setEmails((e.data as Record<string, string>) ?? {})
  }, [db])
  useEffect(() => void load(), [load])

  async function save(b: BarberRow) {
    const body = {
      name: b.name.trim(), pay_model: b.pay_model, pct: Math.min(100, Math.max(0, b.pct)),
      rent: Math.max(0, b.rent), active: b.active, sort: b.sort,
    }
    const { error } = b.id ? await db.from('barbers').update(body).eq('id', b.id) : await db.from('barbers').insert(body)
    if (error) return toast(T.err.network)
    toast('✓ ' + T.saved)
    await load()
  }
  async function remove(id: string) {
    if (!confirm(T.deleteAsk)) return
    const { error } = await db.from('barbers').delete().eq('id', id)
    if (error) return toast(error.code === '23503' ? T.inUse : T.err.network)
    await load()
  }
  async function link(id: string, email: string) {
    const { error } = await db.rpc('owner_link_barber', { p_barber: id, p_email: email })
    if (error) return toast(T.err[errorCode(error)])
    toast('✓ ' + T.saved)
    await load()
  }

  if (!rows) return <Spinner />
  const blank: BarberRow = { id: '', name: '', user_id: null, pay_model: 'pct', pct: 50, rent: 0, active: true, on_duty: false, current_ticket: null, speed: 1, sort: rows.length + 1 }
  return (
    <div class="stack">
      {[...rows, blank].map((b) => <BarberEditor key={b.id || 'new'} b={b} email={emails[b.id] ?? ''} save={save} remove={remove} link={link} />)}
    </div>
  )
}

function BarberEditor(p: { b: BarberRow; email: string; save: (b: BarberRow) => Promise<void>; remove: (id: string) => Promise<void>; link: (id: string, email: string) => Promise<void> }) {
  const T = t()
  const [f, setF] = useState(p.b)
  const [email, setEmail] = useState('')
  useEffect(() => setF(p.b), [p.b])
  const set = <K extends keyof BarberRow>(k: K, v: BarberRow[K]) => setF({ ...f, [k]: v })
  const models: [PayModel, string][] = [['pct', T.pct], ['rent', T.rentM], ['owner', T.ownerChair]]
  return (
    <div class="card stack">
      <form class="stack" onSubmit={async (e) => { e.preventDefault(); if (f.name.trim().length < 1) return; await p.save(f); if (!p.b.id) setF(p.b) }}>
        {!p.b.id && <h3>+ {T.add}</h3>}
        <div class="grid2">
          <label class="field"><span>{T.name}</span><input maxLength={40} required value={f.name} onInput={(e) => set('name', e.currentTarget.value)} /></label>
          <label class="field"><span>{T.payModel}</span>
            <select value={f.pay_model} onChange={(e) => set('pay_model', e.currentTarget.value as PayModel)}>
              {models.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {f.pay_model === 'pct' && <label class="field"><span>{T.pctVal}</span><input type="number" min={0} max={100} class="ltr" value={f.pct} onInput={(e) => set('pct', Number(e.currentTarget.value))} /></label>}
          {f.pay_model === 'rent' && <label class="field"><span>{T.rentVal}</span><input type="number" min={0} step={10} class="ltr" value={f.rent} onInput={(e) => set('rent', Number(e.currentTarget.value))} /></label>}
          <label class="check" style="align-self:end;padding-bottom:12px"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.currentTarget.checked)} /><span>{T.active}</span></label>
        </div>
        <div class="row">
          <button class="btn primary sm">{p.b.id ? T.save : T.add}</button>
          {p.b.id && <button type="button" class="btn sm danger" onClick={() => p.remove(p.b.id)}>{T.delete}</button>}
        </div>
      </form>
      {p.b.id && (
        <form class="row" style="align-items:flex-end;border-top:1px solid var(--line);padding-top:12px"
          onSubmit={async (e) => { e.preventDefault(); if (email.trim()) { await p.link(p.b.id, email.trim()); setEmail('') } }}>
          {p.email ? (
            <>
              <span class="small">{T.linked} <b class="ltr">{p.email}</b></span>
              <button type="button" class="btn sm" onClick={() => p.link(p.b.id, '')}>{T.unlink}</button>
            </>
          ) : (
            <>
              <label class="field" style="flex:1"><span>{T.linkEmail}</span><input type="email" class="ltr" value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></label>
              <button class="btn sm">{T.link}</button>
            </>
          )}
        </form>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
function Booking({ db, salon, save }: { db: SupabaseClient; salon: SalonRow; save: (p: Partial<SalonRow>) => Promise<void> }) {
  const T = t()
  const [f, setF] = useState(salon)
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => void db.rpc('owner_shop_code').then(({ data }) => setCode((data as string) ?? null)), [db])
  const set = <K extends keyof SalonRow>(k: K, v: SalonRow[K]) => setF({ ...f, [k]: v })

  const base = new URL('./', location.href)
  const customerUrl = base.toString()
  const shopUrl = code ? `${customerUrl}?k=${code}&go=join` : ''
  const screenUrl = new URL('./screen.html', base).toString() + (code ? `#k=${code}` : '')
  const staffUrl = new URL('./staff.html', base).toString()

  async function rotate() {
    if (!confirm(T.newCodeAsk)) return
    const { data, error } = await db.rpc('owner_new_shop_code')
    if (error) return toast(T.err[errorCode(error)])
    setCode(data as string)
  }
  const copy = async (s: string) => {
    try { await navigator.clipboard.writeText(s); toast(T.copied) } catch { /* ignore */ }
  }

  return (
    <div class="stack">
      <form class="card stack no-print" onSubmit={(e) => { e.preventDefault(); void save({
        booking_mode: f.booking_mode, remote_limit: Math.max(0, Math.round(f.remote_limit)), auto_call: f.auto_call,
        book_days: Math.min(60, Math.max(0, Math.round(f.book_days))),
      }) }}>
        <h3>{T.bookingMode}</h3>
        {([['open', T.modeOpen], ['shop', T.modeShop], ['limit', T.modeLimit]] as const).map(([k, l]) => (
          <label class="check" key={k}><input type="radio" name="mode" checked={f.booking_mode === k} onChange={() => set('booking_mode', k)} /><span>{l}</span></label>
        ))}
        {f.booking_mode === 'limit' && (
          <label class="field"><span>{T.remoteLimit}</span><input type="number" min={0} max={50} class="ltr" value={f.remote_limit} onInput={(e) => set('remote_limit', Number(e.currentTarget.value))} /></label>
        )}
        <label class="field"><span>{T.bookDays}</span><input type="number" min={0} max={60} class="ltr" value={f.book_days} onInput={(e) => set('book_days', Number(e.currentTarget.value))} /></label>
        <label class="check"><input type="checkbox" checked={f.auto_call} onChange={(e) => set('auto_call', e.currentTarget.checked)} /><span>{T.autoCall}</span></label>
        <button class="btn primary">{T.save}</button>
      </form>

      <section class="card no-print">
        <h3>{T.links}</h3>
        <ul class="list">
          {([[T.linkCustomer, customerUrl], [T.linkScreen, screenUrl], [T.linkStaff, staffUrl]] as const).map(([l, u]) => (
            <li key={l}>
              <span style="flex:1">{l}</span>
              <a class="btn sm" href={u} target="_blank" rel="noopener">↗</a>
              <button type="button" class="btn sm" onClick={() => copy(u)}>{T.copy}</button>
            </li>
          ))}
        </ul>
      </section>

      {code && (
        <section class="card">
          <div class="no-print">
            <h3>{T.shopQr}</h3>
            <p class="muted small">{T.shopQrHint}</p>
          </div>
          <div class="qrprint" style="max-width:260px;margin:auto">
            <div>
              <h2 class="print-only">{salon.name}</h2>
              <QR text={shopUrl} label={T.scanToJoin} />
              <p class="print-only" style="font-size:24px">{T.scanToJoin}</p>
            </div>
          </div>
          <div class="row no-print" style="justify-content:center">
            <button type="button" class="btn sm" onClick={() => print()}>🖨 {T.print}</button>
            <button type="button" class="btn sm danger" onClick={rotate}>{T.newCode}</button>
          </div>
        </section>
      )}
    </div>
  )
}

applyDir()
render(<App />, document.getElementById('app')!)
