import { render } from 'preact'
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks'
import type { SupabaseClient } from '@supabase/supabase-js'
import '../styles/app.css'
import { errorCode } from '../lib/config'
import { applyDir, fill, lang, t } from '../lib/i18n'
import { plan } from '../lib/eta'
import type { AppointmentRow, BarberRow, PublicQueue, PublicSalon, StaffMe, TicketRow } from '../lib/types'
import { addDays, eur, fmtDay, poll, waLink, weekdayIndex } from '../lib/util'
import { ErrorBox, Spinner, toast } from '../ui/common'
import { Shell, StaffGate } from '../ui/auth'

const TICKET_COLS = 'id,day,num,pos,customer_name,phone,service_id,minutes,barber_pref,source,status,lang,started_at,ended_at,served_by,pay,price'
const BARBER_COLS = 'id,name,user_id,pay_model,pct,rent,active,on_duty,current_ticket,speed,sort'
const APPT_COLS = 'id,day,start_time,minutes,service_id,barber_id,customer_name,phone,lang,status'

function App() {
  return (
    <StaffGate title={t().staffTitle}>
      {({ db, me }) => <Dashboard db={db} me={me} />}
    </StaffGate>
  )
}

function Dashboard({ db, me }: { db: SupabaseClient; me: StaffMe }) {
  const T = t()
  const [tab, setTab] = useState<'work' | 'earn'>('work')
  const [salon, setSalon] = useState<PublicSalon | null>(null)
  const [queue, setQueue] = useState<PublicQueue | null>(null)
  const [barbers, setBarbers] = useState<BarberRow[]>([])
  const [tickets, setTickets] = useState<TicketRow[]>([])
  const [appts, setAppts] = useState<AppointmentRow[]>([])
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [s, q] = await Promise.all([db.rpc('public_salon'), db.rpc('public_queue')]) // public_queue also runs the queue housekeeping
    if (s.error || !s.data) return setErr(T.err.network)
    const ps = s.data as PublicSalon
    const [b, k, a] = await Promise.all([
      db.from('barbers').select(BARBER_COLS).eq('active', true).order('sort'),
      db.from('tickets').select(TICKET_COLS).eq('day', ps.today).order('pos'),
      db.from('appointments').select(APPT_COLS).gte('day', ps.today).lte('day', addDays(ps.today, ps.book_days))
        .eq('status', 'booked').order('day').order('start_time'),
    ])
    if (b.error || k.error || a.error) return setErr(T.err.network)
    setErr(null)
    setSalon(ps)
    if (q.data) setQueue(q.data as PublicQueue)
    setBarbers(b.data as BarberRow[])
    setTickets(k.data as TicketRow[])
    setAppts(a.data as AppointmentRow[])
  }, [db, T])

  useEffect(() => {
    void load()
    return poll(load, 8000)
  }, [load])

  async function act(fn: string, args: Record<string, unknown>) {
    const { error } = await db.rpc(fn, args)
    if (error) toast(T.err[errorCode(error)])
    await load()
  }

  const myChairs = barbers.filter((b) => me.owner || b.id === me.barber)

  return (
    <Shell title={salon?.name ?? T.staffTitle} db={db} email={me.email}
      nav={me.owner ? <a class="btn sm" href="./settings.html">⚙ {T.settingsTitle}</a> : undefined}>
      <div class="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'work'} onClick={() => setTab('work')}>{T.queue}</button>
        <button role="tab" aria-selected={tab === 'earn'} onClick={() => setTab('earn')}>{T.earnings}</button>
      </div>
      {err && <ErrorBox msg={err} onRetry={load} />}
      {!salon ? <Spinner /> : tab === 'work' ? (
        <Work salon={salon} queue={queue} me={me} chairs={myChairs} barbers={barbers} tickets={tickets} appts={appts} act={act} />
      ) : (
        <Earnings db={db} salon={salon} me={me} barbers={barbers} />
      )}
    </Shell>
  )
}

/* ------------------------------------------------------------------ */
type Act = (fn: string, args: Record<string, unknown>) => Promise<void>

function Work(p: {
  salon: PublicSalon; queue: PublicQueue | null; me: StaffMe; chairs: BarberRow[]; barbers: BarberRow[]
  tickets: TicketRow[]; appts: AppointmentRow[]; act: Act
}) {
  const T = t()
  const svc = (id: string) => {
    const s = p.salon.services.find((x) => x.id === id)
    return s ? s[lang.value] || s.ar : '—'
  }
  const bname = (id: string | null) => (id ? p.barbers.find((b) => b.id === id)?.name ?? '' : '')
  const waiting = p.tickets.filter((k) => k.status === 'waiting')
  const eta = p.queue ? plan(p.queue).eta : new Map<number, number | null>()
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, fn: string, args: Record<string, unknown>) => {
    setBusy(key)
    await p.act(fn, args)
    setBusy(null)
  }
  const wa = (k: { customer_name: string; phone: string | null }) =>
    waLink(k.phone, fill(T.waTurnSoon, { name: k.customer_name, salon: p.salon.name }))

  return (
    <div class="stack">
      <div class="grid2">
        {p.chairs.map((b) => {
          const cur = p.tickets.find((k) => k.id === b.current_ticket && k.status === 'serving')
          return (
            <section key={b.id} class={`chair ${b.on_duty ? '' : 'off'}`}>
              <div class="row between">
                <h2 style="margin:0">{b.name}</h2>
                <label class="check small">
                  <input type="checkbox" checked={b.on_duty} disabled={busy !== null}
                    onChange={(e) => run('duty' + b.id, 'staff_set_duty', { p_barber: b.id, p_on: e.currentTarget.checked })} />
                  <span>{b.on_duty ? T.onDuty : T.offDuty}</span>
                </label>
              </div>
              <div class="now">
                {cur ? (
                  <>
                    <span class="ticket num">{cur.num}</span>
                    <div style="flex:1;min-width:0">
                      <b>{cur.customer_name}</b>
                      <div class="small muted">{svc(cur.service_id)} · {T.src[cur.source]}</div>
                    </div>
                    <div class="seg" role="group" aria-label="pay">
                      {(['card', 'cash'] as const).map((m) => (
                        <button type="button" key={m} aria-pressed={(cur.pay ?? 'card') === m}
                          onClick={() => run('pay' + b.id, 'staff_set_pay', { p_barber: b.id, p_pay: m })}>{T[m]}</button>
                      ))}
                    </div>
                  </>
                ) : <span class="muted">{T.nobody}</span>}
              </div>
              <div class="row">
                <button type="button" class="btn primary" style="flex:1" disabled={busy !== null || (!b.on_duty && !cur)}
                  onClick={() => run('next' + b.id, 'staff_next', { p_barber: b.id, p_no_show: false })}>
                  {cur ? T.callNext : T.next} ▸
                </button>
                {cur && (
                  <button type="button" class="btn danger" disabled={busy !== null}
                    onClick={() => run('ns' + b.id, 'staff_next', { p_barber: b.id, p_no_show: true })}>{T.noShowBtn}</button>
                )}
              </div>
            </section>
          )
        })}
      </div>

      <section class="card">
        <div class="row between"><h2>{T.queue} <span class="badge num">{waiting.length}</span></h2></div>
        {waiting.length === 0 ? <p class="muted">{T.queueEmpty}</p> : (
          <ul class="list">
            {waiting.map((k, i) => {
              const link = wa(k)
              const e = eta.get(k.num)
              return (
                <li key={k.id}>
                  <span class="ticket num">{k.num}</span>
                  <div style="flex:1;min-width:0">
                    <b>{k.customer_name}</b>
                    <div class="small muted">
                      {svc(k.service_id)}{k.barber_pref ? ` · ${bname(k.barber_pref)}` : ''} · <span class="badge">{T.src[k.source]}</span>
                      {e != null && <> · ~{e} {T.min}</>}
                    </div>
                  </div>
                  {link && <a class="btn sm" href={link} target="_blank" rel="noopener noreferrer" aria-label={T.whatsapp}>💬</a>}
                  <button type="button" class="btn sm" aria-label={T.up} disabled={i === 0 || busy !== null} onClick={() => run('mv' + k.id, 'staff_move', { p_ticket: k.id, p_up: true })}>▲</button>
                  <button type="button" class="btn sm" aria-label={T.down} disabled={i === waiting.length - 1 || busy !== null} onClick={() => run('mv' + k.id, 'staff_move', { p_ticket: k.id, p_up: false })}>▼</button>
                  <button type="button" class="btn sm danger" aria-label={T.remove} disabled={busy !== null}
                    onClick={() => confirm(`${T.remove} #${k.num}?`) && run('rm' + k.id, 'staff_cancel', { p_ticket: k.id })}>✕</button>
                </li>
              )
            })}
          </ul>
        )}
        <WalkIn salon={p.salon} barbers={p.barbers} act={p.act} />
      </section>

      <section class="card">
        <h2>{T.appointments}</h2>
        {p.appts.length === 0 ? <p class="muted">—</p> : (
          <ul class="list">
            {p.appts.map((a) => {
              const link = waLink(a.phone, `${a.customer_name} – ${p.salon.name}: ${fmtDay(a.day, a.lang)} ${a.start_time.slice(0, 5)}`)
              return (
                <li key={a.id}>
                  <div class="num ltr" style="min-width:4.2em"><b>{a.start_time.slice(0, 5)}</b><div class="small muted">{a.day === p.salon.today ? T.today : `${Number(a.day.slice(8))}.${Number(a.day.slice(5, 7))}.`}</div></div>
                  <div style="flex:1;min-width:0">
                    <b>{a.customer_name}</b>
                    <div class="small muted">{svc(a.service_id)} · {bname(a.barber_id)}</div>
                  </div>
                  {link && <a class="btn sm" href={link} target="_blank" rel="noopener noreferrer" aria-label={T.whatsapp}>💬</a>}
                  <button type="button" class="btn sm danger" aria-label={T.cancel}
                    onClick={() => confirm(`${T.cancelVisit}: ${a.customer_name}?`) && run('ca' + a.id, 'staff_cancel_appointment', { p_id: a.id })}>✕</button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

function WalkIn({ salon, barbers, act }: { salon: PublicSalon; barbers: BarberRow[]; act: Act }) {
  const T = t()
  const [name, setName] = useState('')
  const [service, setService] = useState(salon.services[0]?.id ?? '')
  const [barber, setBarber] = useState('')
  return (
    <form class="row" style="margin-top:14px;align-items:flex-end"
      onSubmit={async (e) => {
        e.preventDefault()
        await act('staff_add_walkin', { p_name: name.trim(), p_service: service, p_barber: barber || null })
        setName('')
      }}>
      <label class="field" style="flex:2;min-width:140px"><span>{T.walkin}</span>
        <input value={name} maxLength={40} placeholder={T.name} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <label class="field" style="flex:2;min-width:140px"><span>{T.service}</span>
        <select value={service} onChange={(e) => setService(e.currentTarget.value)}>
          {salon.services.map((s) => <option key={s.id} value={s.id}>{s[lang.value] || s.ar}</option>)}
        </select>
      </label>
      <label class="field" style="flex:1;min-width:120px"><span>{T.barber}</span>
        <select value={barber} onChange={(e) => setBarber(e.currentTarget.value)}>
          <option value="">{T.any}</option>
          {barbers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <button class="btn primary" disabled={!service}>+ {T.add}</button>
    </form>
  )
}

/* ------------------------------------------------------------------ */
function Earnings({ db, salon, me, barbers }: { db: SupabaseClient; salon: PublicSalon; me: StaffMe; barbers: BarberRow[] }) {
  const T = t()
  const today = salon.today
  const weekStart = addDays(today, -weekdayIndex(today))
  const monthStart = today.slice(0, 8) + '01'
  const [from, setFrom] = useState(monthStart)
  const [to, setTo] = useState(today)
  const [rows, setRows] = useState<TicketRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setRows(null)
    setErr(null)
    ;(async () => {
      const all: TicketRow[] = []
      for (let off = 0; off < 20000; off += 1000) {
        const { data, error } = await db.from('tickets').select(TICKET_COLS).eq('status', 'done')
          .gte('day', from).lte('day', to).order('ended_at').range(off, off + 999)
        if (error) return live && setErr(T.err.network)
        all.push(...(data as TicketRow[]))
        if (data.length < 1000) break
      }
      if (live) setRows(all)
    })()
    return () => { live = false }
  }, [db, from, to, T])

  const shown = barbers.filter((b) => me.owner || b.id === me.barber)
  const sum = useMemo(() => {
    const m = new Map<string, { n: number; rev: number; card: number; cash: number }>()
    for (const k of rows ?? []) {
      if (!k.served_by) continue
      const r = m.get(k.served_by) ?? { n: 0, rev: 0, card: 0, cash: 0 }
      const price = Number(k.price) || 0
      r.n++
      r.rev += price
      if (k.pay === 'cash') r.cash += price
      else r.card += price
      m.set(k.served_by, r)
    }
    return m
  }, [rows])
  const shareOf = (b: BarberRow, rev: number) =>
    b.pay_model === 'pct' ? (rev * Number(b.pct)) / 100 : b.pay_model === 'rent' ? rev : 0
  const preset = (f: string) => { setFrom(f); setTo(today) }
  const tot = shown.reduce((a, b) => {
    const r = sum.get(b.id)
    return { n: a.n + (r?.n ?? 0), rev: a.rev + (r?.rev ?? 0), share: a.share + shareOf(b, r?.rev ?? 0) }
  }, { n: 0, rev: 0, share: 0 })
  const svcName = (id: string) => { const s = salon.services.find((x) => x.id === id); return s ? s[lang.value] || s.ar : '' }

  return (
    <div class="stack">
      <div class="card no-print">
        <div class="row">
          <div class="chips">
            <button type="button" class="chip" aria-pressed={from === today && to === today} onClick={() => preset(today)}>{T.day}</button>
            <button type="button" class="chip" aria-pressed={from === weekStart && to === today} onClick={() => preset(weekStart)}>{T.week}</button>
            <button type="button" class="chip" aria-pressed={from === monthStart && to === today} onClick={() => preset(monthStart)}>{T.month}</button>
          </div>
          <label class="field" style="width:auto"><span>{T.from}</span><input type="date" class="ltr" value={from} max={to} onChange={(e) => e.currentTarget.value && setFrom(e.currentTarget.value)} /></label>
          <label class="field" style="width:auto"><span>{T.to}</span><input type="date" class="ltr" value={to} min={from} onChange={(e) => e.currentTarget.value && setTo(e.currentTarget.value)} /></label>
          <button type="button" class="btn sm" onClick={() => print()}>🖨 {T.printReport}</button>
        </div>
      </div>
      <h2 class="print-only">{salon.name} — {T.earnings}: {from} → {to}</h2>
      {err && <ErrorBox msg={err} />}
      {!rows ? <Spinner /> : (
        <section class="card" style="overflow-x:auto">
          <table>
            <thead>
              <tr>
                <th>{T.barber}</th><th class="n">{T.clients}</th><th class="n">{T.revenue}</th>
                <th class="n">{T.card}</th><th class="n">{T.cash}</th><th class="n">{T.share}</th><th class="n">{T.salonShare}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((b) => {
                const r = sum.get(b.id) ?? { n: 0, rev: 0, card: 0, cash: 0 }
                const share = shareOf(b, r.rev)
                return (
                  <tr key={b.id}>
                    <td>{b.name}<div class="small muted">
                      {b.pay_model === 'pct' ? `${T.pct} ${b.pct}` : b.pay_model === 'rent' ? `${T.rent} ${eur(b.rent)}` : T.ownerChair}
                    </div></td>
                    <td class="n">{r.n}</td><td class="n">{eur(r.rev)}</td><td class="n">{eur(r.card)}</td><td class="n">{eur(r.cash)}</td>
                    <td class="n">{eur(share)}</td><td class="n">{eur(r.rev - share)}</td>
                  </tr>
                )
              })}
            </tbody>
            {shown.length > 1 && (
              <tfoot><tr><td>{T.total}</td><td class="n">{tot.n}</td><td class="n">{eur(tot.rev)}</td><td /><td /><td class="n">{eur(tot.share)}</td><td class="n">{eur(tot.rev - tot.share)}</td></tr></tfoot>
            )}
          </table>
          {shown.some((b) => b.pay_model === 'rent') && <p class="small muted">* {T.rentNote}</p>}
        </section>
      )}
      {rows && rows.length > 0 && (
        <section class="card" style="overflow-x:auto">
          <h2>{T.history}</h2>
          <table>
            <thead><tr><th>{T.day}</th><th>#</th><th>{T.name}</th><th>{T.service}</th>{shown.length > 1 && <th>{T.barber}</th>}<th class="n">{T.price}</th></tr></thead>
            <tbody>
              {[...rows].reverse().slice(0, 500).map((k) => (
                <tr key={k.id}>
                  <td class="ltr num small">{k.day.slice(5)} {k.ended_at ? new Date(k.ended_at).toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit', timeZone: salon.timezone }) : ''}</td>
                  <td class="num">{k.num}</td><td>{k.customer_name}</td><td class="small">{svcName(k.service_id)}</td>
                  {shown.length > 1 && <td class="small">{barbers.find((b) => b.id === k.served_by)?.name ?? ''}</td>}
                  <td class="n">{eur(k.price)} <span class="small muted">{k.pay === 'cash' ? T.cash : T.card}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {rows && rows.length === 0 && <p class="muted center">{T.noData}</p>}
    </div>
  )
}

applyDir()
render(<App />, document.getElementById('app')!)
