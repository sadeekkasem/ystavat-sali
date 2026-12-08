import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { getClient } from '../lib/config'
import { t } from '../lib/i18n'
import type { StaffMe } from '../lib/types'
import { ErrorBox, LangSwitch, NotConfigured, Spinner, Toast } from './common'

export const SALON_COLS =
  'name,owner_name,address,city,phone,email,instagram,welcome,logo,timezone,hours,booking_mode,remote_limit,auto_call,book_days'

interface Ctx { db: SupabaseClient; me: StaffMe; session: Session }

/** Wraps a staff page: handles config, login, sign-up, password reset and role lookup. */
export function StaffGate({ title, children }: { title: string; children: (ctx: Ctx) => ComponentChildren }) {
  const [db, setDb] = useState<SupabaseClient | null | undefined>(undefined)
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [me, setMe] = useState<StaffMe | null>(null)
  const [recovery, setRecovery] = useState(false)

  useEffect(() => void getClient().then(setDb), [])
  useEffect(() => {
    if (!db) return
    void db.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = db.auth.onAuthStateChange((ev, s) => {
      if (ev === 'PASSWORD_RECOVERY') setRecovery(true)
      setSession(s)
    })
    return () => data.subscription.unsubscribe()
  }, [db])
  useEffect(() => {
    setMe(null)
    if (!db || !session) return
    void db.rpc('staff_me').then(({ data }) => setMe((data as StaffMe) ?? { owner: false, barber: null, email: null }))
  }, [db, session?.user.id])

  if (db === undefined || (db && session === undefined)) return <Spinner />
  if (db === null) return <NotConfigured />
  if (recovery && session) return <NewPassword db={db} done={() => setRecovery(false)} />
  if (!session) return <Login db={db} title={title} />
  if (!me) return <Spinner />
  if (!me.owner && !me.barber) {
    return (
      <Shell title={title} db={db} email={me.email}>
        <div class="card stack"><p>{t().notLinked}</p><p class="muted ltr">{me.email}</p></div>
      </Shell>
    )
  }
  return <>{children({ db, me, session })}</>
}

export function Shell({ title, db, email, children, nav }: { title: string; db: SupabaseClient; email: string | null; children: ComponentChildren; nav?: ComponentChildren }) {
  return (
    <>
      <header class="top">
        <div class="brand"><span class="mono" aria-hidden="true">✂</span><span>{title}</span></div>
        <div class="grow" />
        {nav}
        <LangSwitch />
        <button type="button" class="btn sm" title={email ?? ''} onClick={() => db.auth.signOut()}>{t().logout}</button>
      </header>
      <main class="wrap wide">{children}</main>
      <Toast />
    </>
  )
}

function Login({ db, title }: { db: SupabaseClient; title: string }) {
  const T = t()
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const here = location.origin + location.pathname

  async function submit(e: Event) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      if (mode === 'in') {
        const { error } = await db.auth.signInWithPassword({ email: email.trim(), password: pw })
        if (error) setMsg({ ok: false, text: T.loginFail })
      } else if (mode === 'up') {
        if (pw.length < 10) return setMsg({ ok: false, text: T.weakPassword })
        const { error } = await db.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: here } })
        // same message whether or not the address exists, so the form cannot be used to probe accounts
        setMsg(error && error.status !== 400 && error.status !== 422 ? { ok: false, text: T.err.network } : { ok: true, text: T.checkEmail })
      } else {
        await db.auth.resetPasswordForEmail(email.trim(), { redirectTo: here })
        setMsg({ ok: true, text: T.resetSent })
      }
    } catch {
      setMsg({ ok: false, text: T.err.network })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header class="top"><div class="brand"><span class="mono" aria-hidden="true">✂</span><span>{title}</span></div><div class="grow" /><LangSwitch /></header>
      <main class="wrap" style="max-width:420px">
        <form class="card stack" onSubmit={submit}>
          <h1>{mode === 'in' ? T.login : mode === 'up' ? T.signup : T.forgot}</h1>
          <label class="field"><span>{T.email}</span>
            <input type="email" class="ltr" autocomplete="username" required value={email} onInput={(e) => setEmail(e.currentTarget.value)} />
          </label>
          {mode !== 'reset' && (
            <label class="field"><span>{T.password}</span>
              <input type="password" class="ltr" required minLength={mode === 'up' ? 10 : 6}
                autocomplete={mode === 'up' ? 'new-password' : 'current-password'} value={pw} onInput={(e) => setPw(e.currentTarget.value)} />
            </label>
          )}
          {msg && (msg.ok ? <div class="alert ok">{msg.text}</div> : <ErrorBox msg={msg.text} />)}
          <button class="btn primary block" disabled={busy}>{mode === 'in' ? T.login : mode === 'up' ? T.signup : T.confirm}</button>
          <div class="row between small">
            {mode !== 'in' && <button type="button" class="btn ghost sm" onClick={() => setMode('in')}>{T.haveAccount}</button>}
            {mode !== 'up' && <button type="button" class="btn ghost sm" onClick={() => setMode('up')}>{T.noAccount}</button>}
            {mode === 'in' && <button type="button" class="btn ghost sm" onClick={() => setMode('reset')}>{T.forgot}</button>}
          </div>
        </form>
      </main>
    </>
  )
}

function NewPassword({ db, done }: { db: SupabaseClient; done: () => void }) {
  const T = t()
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<string | null>(null)
  return (
    <main class="wrap" style="max-width:420px">
      <form
        class="card stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (pw.length < 10) return setErr(T.weakPassword)
          const { error } = await db.auth.updateUser({ password: pw })
          if (error) return setErr(T.err.network)
          done()
        }}
      >
        <h1>{T.newPassword}</h1>
        <input type="password" class="ltr" autocomplete="new-password" minLength={10} required value={pw} onInput={(e) => setPw(e.currentTarget.value)} />
        {err && <ErrorBox msg={err} />}
        <button class="btn primary block">{T.setPassword}</button>
      </form>
    </main>
  )
}
