import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { rpc, store, baseUrl, notify, pushSupported, enablePush, syncPush } from './api.js'

/* ------------------------------------------------------------------ */
/* utils                                                               */
/* ------------------------------------------------------------------ */
const CURRENCIES = ['CLP', 'USD', 'MXN', 'ARS', 'COP', 'PEN', 'BRL', 'UYU', 'EUR']

function money(amount, currency) {
  if (amount == null || amount === '') return 'Sin monto definido'
  try {
    return new Intl.NumberFormat('es', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
  } catch {
    return `${amount} ${currency}`
  }
}

function budgetText(g) {
  const min = g.budget_min, max = g.budget
  if (min != null && max != null && Number(min) !== Number(max)) {
    return `${new Intl.NumberFormat('es').format(min)} – ${money(max, g.currency)}`
  }
  return money(max ?? min, g.currency)
}

const WA_RE = /^https:\/\/(chat\.whatsapp\.com|wa\.me)\//i
const numOrNull = (v) => (v === '' || v == null ? null : Number(v))

function BudgetFields({ min, setMin, max, setMax, currency, setCurrency }) {
  const digits = (f) => (e) => f(e.target.value.replace(/[^\d]/g, ''))
  return (
    <>
      <div className="grid3">
        <label className="field"><span>Monto mínimo</span><input inputMode="numeric" value={min} onChange={digits(setMin)} placeholder="15000" /></label>
        <label className="field"><span>Monto máximo</span><input inputMode="numeric" value={max} onChange={digits(setMax)} placeholder="20000" /></label>
        <label className="field"><span>Moneda</span><select value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      {(min !== '' || max !== '') && <p className="hint budget-preview">💰 Regalo de {budgetText({ budget_min: numOrNull(min), budget: numOrNull(max), currency })}</p>}
    </>
  )
}

function WhatsAppField({ value, setValue }) {
  return (
    <label className="field">
      <span>Link del grupo de WhatsApp <em>(opcional)</em></span>
      <input value={value} onChange={(e) => setValue(e.target.value.trim())} placeholder="https://chat.whatsapp.com/…" inputMode="url" maxLength={200} />
      <small className="hint">En WhatsApp: abre el grupo → Info del grupo → Invitar mediante enlace → Copiar.</small>
    </label>
  )
}

function WhatsAppGroupButton({ url }) {
  if (!url) return null
  return <a className="btn wa full" href={url} target="_blank" rel="noreferrer">💬 Ir al grupo de WhatsApp</a>
}

function defaultReveal() {
  const now = new Date()
  let y = now.getFullYear()
  if (now > new Date(y, 11, 24, 21, 0)) y += 1
  return `${y}-12-24T21:00`
}

function toLocalInput(iso) {
  const d = new Date(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

function fmtDate(iso) {
  return new Date(iso).toLocaleString('es', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
}

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const on = () => { setHash(window.location.hash); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const parts = hash.replace(/^#\/?/, '').split('/')
  return { view: parts[0] || '', arg: parts[1] || '' }
}

const go = (h) => { window.location.hash = h }

function useCountdown(target) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const diff = Math.max(0, new Date(target).getTime() - now)
  const d = Math.floor(diff / 86400000)
  const h = Math.floor((diff % 86400000) / 3600000)
  const m = Math.floor((diff % 3600000) / 60000)
  const s = Math.floor((diff % 60000) / 1000)
  return { done: diff === 0, d, h, m, s }
}

function contactLinks(contact, text) {
  if (!contact) return {}
  if (contact.includes('@')) {
    return { email: `mailto:${contact}?subject=${encodeURIComponent('🎁 Tu Amigo Secreto')}&body=${encodeURIComponent(text)}` }
  }
  const digits = contact.replace(/[^\d]/g, '')
  if (digits.length >= 8) return { whatsapp: `https://api.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(text)}` }
  return {}
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone

/* ------------------------------------------------------------------ */
/* small UI pieces                                                     */
/* ------------------------------------------------------------------ */
function Snow() {
  const flakes = useMemo(() => Array.from({ length: 28 }, (_, i) => ({
    left: Math.random() * 100, size: 2 + Math.random() * 4, dur: 9 + Math.random() * 14, delay: -Math.random() * 20, op: 0.15 + Math.random() * 0.4, key: i,
  })), [])
  return (
    <div className="snow" aria-hidden>
      {flakes.map((f) => (
        <span key={f.key} style={{ left: `${f.left}%`, width: f.size, height: f.size, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, opacity: f.op }} />
      ))}
    </div>
  )
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 90 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.6, dur: 2.2 + Math.random() * 1.8, rot: Math.random() * 360,
    color: ['#ff4d5e', '#ffc857', '#7be0ad', '#ffffff', '#8ab4ff'][i % 5], key: i, w: 6 + Math.random() * 6,
  })), [])
  return createPortal(
    <div className="confetti" aria-hidden>
      {bits.map((b) => (
        <i key={b.key} style={{ left: `${b.left}%`, background: b.color, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`, transform: `rotate(${b.rot}deg)`, width: b.w, height: b.w * 0.45 }} />
      ))}
    </div>,
    document.body,
  )
}

function Toast({ msg }) {
  if (!msg) return null
  return <div className="toast">{msg}</div>
}

function useToast() {
  const [msg, setMsg] = useState('')
  const t = useRef()
  const show = useCallback((m) => {
    setMsg(m); clearTimeout(t.current); t.current = setTimeout(() => setMsg(''), 2400)
  }, [])
  return [msg, show]
}

function Countdown({ target, compact }) {
  const c = useCountdown(target)
  if (c.done) return <div className="countdown done">🎉 ¡Llegó la revelación!</div>
  return (
    <div className={`countdown ${compact ? 'compact' : ''}`}>
      {[['d', 'días'], ['h', 'horas'], ['m', 'min'], ['s', 'seg']].map(([k, l]) => (
        <div key={k} className="cd-cell"><b>{String(c[k]).padStart(2, '0')}</b><span>{l}</span></div>
      ))}
    </div>
  )
}

function Spinner() {
  return <div className="center-screen"><div className="spinner" /></div>
}

function ErrorBox({ text }) {
  if (!text) return null
  return <div className="error">{text}</div>
}

function InstallHint() {
  const [hidden, setHidden] = useState(() => isStandalone() || localStorage.getItem('as:hideInstall') === '1')
  if (hidden) return null
  return (
    <div className="install">
      <div className="install-ico">📲</div>
      <div>
        <b>Instálala como app</b>
        <p>{isIOS()
          ? <>En Safari toca <b>Compartir</b> <span className="ios-share">⬆︎</span> y luego <b>“Agregar a inicio”</b>.</>
          : <>En el menú del navegador toca <b>“Instalar app”</b> o <b>“Agregar a pantalla principal”</b>.</>}</p>
      </div>
      <button className="x" onClick={() => { localStorage.setItem('as:hideInstall', '1'); setHidden(true) }} aria-label="Cerrar">×</button>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */
function Home() {
  const saved = store.groups()
  return (
    <div className="page">
      <header className="hero">
        <div className="hero-gift">🎁</div>
        <h1>Amigo Secreto</h1>
        <p className="lead">Sortea en segundos, comparte tu lista de deseos y escríbele a tu amigo secreto sin que sepa quién eres… hasta la noche de la revelación.</p>
        <button className="btn primary big" onClick={() => go('#/nuevo')}>Crear un grupo</button>
      </header>

      <section className="features">
        {[
          ['🎲', 'Sorteo 100% al azar', 'Nadie se saca a sí mismo y el sorteo se hace solo, sin que nadie lo vea.'],
          ['🔗', 'Un solo link', 'Lo compartes en el grupo de WhatsApp y cada uno entra tocando su nombre.'],
          ['📝', 'Lista de deseos', 'Cada uno carga sus ideas de regalo y su amigo secreto las ve.'],
          ['💬', 'Chat anónimo', 'Escríbele a tu amigo secreto sin revelar tu identidad.'],
          ['🌟', 'Gran revelación', 'El 24 en la noche se descubre quién era el amigo secreto de cada uno.'],
        ].map(([i, t, d]) => (
          <div key={t} className="feature"><span>{i}</span><div><b>{t}</b><p>{d}</p></div></div>
        ))}
      </section>

      {saved.length > 0 && (
        <section className="card">
          <h3>Mis grupos en este dispositivo</h3>
          <div className="list">
            {saved.map((g) => (
              <button key={g.type + g.token} className="row link" onClick={() => go(g.type === 'admin' ? `#/admin/${g.token}` : `#/p/${g.token}`)}>
                <span className="row-ico">{g.type === 'admin' ? '👑' : g.emoji || '🎁'}</span>
                <span className="row-main"><b>{g.group}</b><small>{g.type === 'admin' ? 'Organizador' : `Participante · ${g.name}`}</small></span>
                <span className="chev">›</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <InstallHint />
      <footer className="foot">Hecho con ❤️ para jugar entre amigos</footer>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Create group                                                        */
/* ------------------------------------------------------------------ */
function CreateGroup() {
  const [name, setName] = useState('')
  const [budgetMin, setBudgetMin] = useState('15000')
  const [budget, setBudget] = useState('20000')
  const [currency, setCurrency] = useState('CLP')
  const [reveal, setReveal] = useState(defaultReveal())
  const [note, setNote] = useState('')
  const [waUrl, setWaUrl] = useState('')
  const [rules, setRules] = useState([])
  const [people, setPeople] = useState([{ name: '', contact: '' }, { name: '', contact: '' }, { name: '', contact: '' }])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const valid = people.filter((p) => p.name.trim())
  const update = (i, k, v) => setPeople((ps) => ps.map((p, j) => (j === i ? { ...p, [k]: v } : p)))

  async function submit(e) {
    e.preventDefault()
    setErr('')
    if (!name.trim()) return setErr('Ponle un nombre al grupo.')
    if (valid.length < 3) return setErr('Se necesitan al menos 3 participantes.')
    const names = valid.map((p) => p.name.trim().toLowerCase())
    if (new Set(names).size !== names.length) return setErr('Hay nombres repetidos. Agrega un apellido o inicial para distinguirlos.')
    if (budgetMin !== '' && budget !== '' && Number(budgetMin) > Number(budget)) return setErr('El monto mínimo no puede ser mayor que el máximo.')
    if (waUrl && !WA_RE.test(waUrl)) return setErr('El link de WhatsApp debe empezar con https://chat.whatsapp.com/')
    const exclusions = []
    for (const r of rules) {
      if (!r.a && !r.b) continue
      const a = valid.findIndex((p) => p.name.trim() === r.a)
      const b = valid.findIndex((p) => p.name.trim() === r.b)
      if (a < 0 || b < 0) return setErr('Completa las reglas eligiendo dos participantes.')
      if (a === b) return setErr('Una regla debe tener dos personas distintas.')
      exclusions.push({ a, b })
    }
    setBusy(true)
    try {
      const r = await rpc('create_group', {
        p_name: name, p_budget_min: numOrNull(budgetMin), p_budget: numOrNull(budget), p_currency: currency,
        p_reveal_at: new Date(reveal).toISOString(), p_event_note: note, p_whatsapp_url: waUrl, p_participants: valid, p_exclusions: exclusions,
      })
      store.remember({ type: 'admin', token: r.admin_token, group: name.trim() })
      go(`#/admin/${r.admin_token}?nuevo`)
    } catch (e2) {
      setErr(e2.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <TopBar title="Nuevo grupo" />
      <form onSubmit={submit} className="stack">
        <section className="card">
          <label className="field">
            <span>Nombre del grupo</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Navidad familia 2026" maxLength={60} />
          </label>
          <BudgetFields min={budgetMin} setMin={setBudgetMin} max={budget} setMax={setBudget} currency={currency} setCurrency={setCurrency} />
          <label className="field">
            <span>Revelación (cuándo se descubre todo)</span>
            <input type="datetime-local" value={reveal} onChange={(e) => setReveal(e.target.value)} />
          </label>
          <label className="field">
            <span>Detalles del evento <em>(opcional)</em></span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej: Cena en casa de la abuela, 20:00" maxLength={140} />
          </label>
          <WhatsAppField value={waUrl} setValue={setWaUrl} />
        </section>

        <section className="card">
          <div className="card-head">
            <h3>Participantes <span className="pill">{valid.length}</span></h3>
            <small>Inclúyete si también juegas 😉</small>
          </div>
          <div className="people">
            {people.map((p, i) => (
              <div key={i} className="person-row">
                <span className="num">{i + 1}</span>
                <div className="person-fields">
                  <input value={p.name} onChange={(e) => update(i, 'name', e.target.value)} placeholder="Nombre" maxLength={40} />
                  <input value={p.contact} onChange={(e) => update(i, 'contact', e.target.value)} placeholder="WhatsApp o correo (opcional)" inputMode="email" maxLength={80} />
                </div>
                {people.length > 3 && (
                  <button type="button" className="icon-btn" onClick={() => setPeople((ps) => ps.filter((_, j) => j !== i))} aria-label="Quitar">✕</button>
                )}
              </div>
            ))}
          </div>
          <button type="button" className="btn ghost full" onClick={() => setPeople((ps) => [...ps, { name: '', contact: '' }])}>+ Agregar participante</button>
        </section>

        <section className="card">
          <div className="card-head">
            <h3>Reglas del sorteo <em className="small">(opcional)</em></h3>
          </div>
          <p className="muted small">Personas que no se pueden tocar entre sí (ej: parejas o hermanos). Ninguno le regala al otro.</p>
          {rules.map((r, i) => {
            const names = valid.map((p) => p.name.trim())
            const setR = (k, v) => setRules((rs) => rs.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
            return (
              <div key={i} className="rule-row">
                <select value={r.a} onChange={(e) => setR('a', e.target.value)}>
                  <option value="">Elegir…</option>
                  {names.map((n) => <option key={n}>{n}</option>)}
                </select>
                <span className="rule-x">🚫</span>
                <select value={r.b} onChange={(e) => setR('b', e.target.value)}>
                  <option value="">Elegir…</option>
                  {names.filter((n) => n !== r.a).map((n) => <option key={n}>{n}</option>)}
                </select>
                <button type="button" className="icon-btn" onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))} aria-label="Quitar regla">✕</button>
              </div>
            )
          })}
          <button type="button" className="btn ghost full" disabled={valid.length < 2} onClick={() => setRules((rs) => [...rs, { a: '', b: '' }])}>+ Agregar regla</button>
        </section>

        <ErrorBox text={err} />
        <button className="btn primary big full" disabled={busy}>{busy ? 'Sorteando…' : '🎲 Sortear amigos secretos'}</button>
        <p className="hint center">El sorteo ocurre en el servidor y al azar. Luego compartes un solo link y cada uno entra con su nombre.</p>
      </form>
    </div>
  )
}

function TopBar({ title, right }) {
  return (
    <div className="topbar">
      <button className="back" onClick={() => go('#/')} aria-label="Inicio">‹</button>
      <h2>{title}</h2>
      <div className="topbar-right">{right}</div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */
function Admin({ token }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [edit, setEdit] = useState(false)
  const [toast, showToast] = useToast()
  const isNew = window.location.hash.includes('?nuevo')
  const adminToken = token.split('?')[0]

  const load = useCallback(async () => {
    try {
      const r = await rpc('admin_get_group', { p_admin: adminToken })
      if (r.error) setErr('No encontramos este grupo.')
      else { setData(r); store.remember({ type: 'admin', token: adminToken, group: r.group.name }) }
    } catch (e) { setErr(e.message) }
  }, [adminToken])

  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t) }, [load])

  if (err) return <div className="page"><TopBar title="Organizador" /><ErrorBox text={err} /></div>
  if (!data) return <Spinner />

  const g = data.group
  const adminUrl = `${baseUrl()}#/admin/${adminToken}`
  const claimed = data.participants.filter((p) => p.claimed).length

  const groupUrl = `${baseUrl()}#/g/${g.code}`
  async function release(p) {
    if (!confirm(`¿Liberar el nombre de ${p.name}?\n\nÚsalo solo si ${p.name} cambió de celular o alguien tocó su nombre por error. Su nombre volverá a quedar disponible en la lista.`)) return
    await rpc('admin_release', { p_admin: adminToken, p_participant: p.id })
    showToast(`${p.name} liberado`); load()
  }
  const inviteText = (p) =>
    `🎁 ${p ? `¡Hola ${p.name}! Estás` : '¡Ya está el sorteo! Estamos'} en el Amigo Secreto "${g.name}".\n\n` +
    `💰 Monto del regalo: ${budgetText(g)}\n` +
    `🌟 Revelación: ${fmtDate(g.reveal_at)}\n` +
    (g.event_note ? `📍 ${g.event_note}\n` : '') +
    `\nEntra, toca tu nombre y descubre a quién le regalas 🤫:\n${groupUrl}` +
    (g.whatsapp_url && p ? `\n\n💬 Grupo de WhatsApp: ${g.whatsapp_url}` : '')

  return (
    <div className="page">
      <TopBar title="Panel del organizador" right={<button className="chip" onClick={() => setEdit(!edit)}>{edit ? 'Cerrar' : 'Editar'}</button>} />

      {isNew && (
        <section className="card success">
          <h3>✅ ¡Sorteo listo!</h3>
          <p>Guarda el link de este panel para volver cuando quieras:</p>
          <div className="copy-line">
            <code>{adminUrl}</code>
            <button className="btn small" onClick={async () => showToast((await copy(adminUrl)) ? 'Link copiado' : 'No se pudo copiar')}>Copiar</button>
          </div>
        </section>
      )}

      {edit ? <EditGroup g={g} adminToken={adminToken} onDone={() => { setEdit(false); load(); showToast('Cambios guardados') }} /> : (
        <section className="card group-card">
          <h1 className="group-title">{g.name}</h1>
          <div className="stats">
            <div><span>💰</span><b>{budgetText(g)}</b><small>{g.budget_min != null && g.budget != null && Number(g.budget_min) !== Number(g.budget) ? 'rango del regalo' : 'por regalo'}</small></div>
            <div><span>👥</span><b>{data.participants.length}</b><small>participantes</small></div>
            <div><span>✅</span><b>{claimed}/{data.participants.length}</b><small>ya entraron</small></div>
          </div>
          {g.event_note && <p className="note">📍 {g.event_note}</p>}
          {data.rules?.length > 0 && (
            <div className="rules-list">
              <small className="muted">Reglas del sorteo</small>
              {data.rules.map((r) => <span key={r.a + r.b} className="chip static">{r.a} 🚫 {r.b}</span>)}
            </div>
          )}
          <p className="muted small">Revelación: {fmtDate(g.reveal_at)}</p>
          <Countdown target={g.reveal_at} compact />
        </section>
      )}

      <section className="card share-card">
        <h3>🔗 Link del grupo</h3>
        <p className="muted small">Compártelo en el grupo de WhatsApp. Cada uno entra y toca su nombre.</p>
        <div className="copy-line"><code>{groupUrl}</code></div>
        <div className="p-actions no-pad">
          <a className="btn wa" href={`https://api.whatsapp.com/send?text=${encodeURIComponent(inviteText(null))}`} target="_blank" rel="noreferrer">Compartir por WhatsApp</a>
          <button className="btn ghost" onClick={async () => showToast((await copy(inviteText(null))) ? 'Invitación copiada' : 'No se pudo copiar')}>Copiar</button>
        </div>
        {g.whatsapp_url
          ? <p className="muted small">✓ El link del grupo de WhatsApp aparece en la app de todos.</p>
          : <p className="muted small">💡 Toca <b>Editar</b> para agregar el link de tu grupo de WhatsApp y que aparezca en la app.</p>}
        <div className="secret-tip">🤫 <span>Para mantener la sorpresa, pide que cada uno toque solo su propio nombre.</span></div>
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Participantes</h3>
          <small>Quién ya entró</small>
        </div>
        <div className="list">
          {data.participants.map((p) => {
            const links = contactLinks(p.contact, inviteText(p))
            return (
              <div key={p.id} className="participant">
                <div className="p-top">
                  <span className="avatar">{p.emoji}</span>
                  <div className="row-main">
                    <b>{p.name}</b>
                    <small>{p.contact || 'Sin contacto'}</small>
                  </div>
                  <span className={`status ${p.claimed ? 'ok' : ''}`}>{p.claimed ? `✓ Entró${p.wishes ? ` · ${p.wishes} 🎁` : ''}` : 'Pendiente'}</span>
                </div>
                {(links.whatsapp || links.email || p.claimed) && (
                  <div className="p-actions">
                    {links.whatsapp && <a className="btn small wa" href={links.whatsapp} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>}
                    {links.email && <a className="btn small mail" href={links.email}>Enviar por correo</a>}
                    {p.claimed && <button className="btn small ghost" onClick={() => release(p)}>🔓 Liberar nombre</button>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>
      <InstallHint />
      <Toast msg={toast} />
    </div>
  )
}

function EditGroup({ g, adminToken, onDone }) {
  const [name, setName] = useState(g.name)
  const [budgetMin, setBudgetMin] = useState(g.budget_min ?? '')
  const [budget, setBudget] = useState(g.budget ?? '')
  const [currency, setCurrency] = useState(g.currency)
  const [reveal, setReveal] = useState(toLocalInput(g.reveal_at))
  const [note, setNote] = useState(g.event_note || '')
  const [waUrl, setWaUrl] = useState(g.whatsapp_url || '')
  const [err, setErr] = useState('')
  async function save(e) {
    e.preventDefault()
    if (waUrl && !WA_RE.test(waUrl)) return setErr('El link de WhatsApp debe empezar con https://chat.whatsapp.com/')
    try {
      const r = await rpc('admin_update_group', {
        p_admin: adminToken, p_name: name, p_budget_min: numOrNull(budgetMin), p_budget: numOrNull(budget), p_currency: currency,
        p_reveal_at: new Date(reveal).toISOString(), p_event_note: note, p_whatsapp_url: waUrl,
      })
      if (r.error) return setErr(r.error)
      onDone()
    } catch (e2) { setErr(e2.message) }
  }
  return (
    <form className="card" onSubmit={save}>
      <label className="field"><span>Nombre del grupo</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <BudgetFields min={budgetMin} setMin={setBudgetMin} max={budget} setMax={setBudget} currency={currency} setCurrency={setCurrency} />
      <label className="field"><span>Revelación</span><input type="datetime-local" value={reveal} onChange={(e) => setReveal(e.target.value)} /></label>
      <label className="field"><span>Detalles del evento</span><input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <WhatsAppField value={waUrl} setValue={setWaUrl} />
      <ErrorBox text={err} />
      <button className="btn primary full">Guardar cambios</button>
    </form>
  )
}

/* ------------------------------------------------------------------ */
/* Participant                                                         */
/* ------------------------------------------------------------------ */
function GroupPick({ code }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [pick, setPick] = useState(null)
  const [toast, showToast] = useToast()

  useEffect(() => {
    let alive = true
    ;(async () => {
      // If this device already opened a name in this group, go straight to it
      const mine = store.groups().filter((x) => x.type === 'p')
      const known = mine.find((x) => x.code === code)
      if (known) { go(`#/p/${known.token}`); return }
      for (const x of mine.filter((m) => !m.code)) {
        try {
          const r = await rpc('me', { p_token: x.token, p_pin: '' })
          if (r.group?.code) store.remember({ ...x, code: r.group.code })
          if (r.group?.code === code) { go(`#/p/${x.token}`); return }
        } catch { /* ignore */ }
      }
      try {
        const r = await rpc('get_group_public', { p_code: code })
        if (!alive) return
        if (r.error) setErr('Este grupo no existe. Revisa que el link esté completo.')
        else setData(r)
      } catch (e) { if (alive) setErr(e.message) }
    })()
    return () => { alive = false }
  }, [code])

  if (err) return <div className="page"><TopBar title="Amigo Secreto" /><ErrorBox text={err} /></div>
  if (!data) return <Spinner />
  const g = data.group

  return (
    <div className="page">
      <div className="pin-hero">
        <div className="hero-gift small-gift">🎁</div>
        <h1>{g.name}</h1>
        <div className="chips">
          <span className="chip static">💰 {budgetText(g)}</span>
          <span className="chip static">🌟 {new Date(g.reveal_at).toLocaleDateString('es', { day: 'numeric', month: 'short' })}</span>
        </div>
      </div>
      <WhatsAppGroupButton url={g.whatsapp_url} />
      <section className="card">
        <h3>¿Quién eres?</h3>
        <p className="muted small">Toca tu nombre para descubrir a quién le regalas. 🤫 Solo el tuyo, ¡no arruines la sorpresa!</p>
        <div className="name-grid">
          {data.participants.map((p) => (
            <button key={p.name} className={`name-btn ${p.claimed ? 'locked' : ''}`}
              onClick={() => (p.claimed
                ? showToast(`${p.name} ya entró 🔒`)
                : setPick(p))}>
              <span className="avatar">{p.emoji}</span>
              <span className="row-main"><b>{p.name}</b>{p.claimed && <small>Ya entró 🔒</small>}</span>
            </button>
          ))}
        </div>
        <p className="hint center">¿Tu nombre tiene 🔒 y no has entrado, o cambiaste de celular? Pídele al organizador que libere tu nombre.</p>
      </section>
      <Toast msg={toast} />
      {pick && (
        <div className="sheet-bg" onClick={() => setPick(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="avatar xl">{pick.emoji}</div>
            <h2>¿Eres {pick.name}?</h2>
            <p className="muted small center">Verás tu amigo secreto. Si no eres {pick.name}, vuelve atrás.</p>
            <button className="btn primary big full" onClick={() => go(`#/p/${pick.token}`)}>Sí, soy {pick.name}</button>
            <button className="btn ghost full" onClick={() => setPick(null)}>No, volver</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Participant({ token }) {
  const [me, setMe] = useState(null)
  const [err, setErr] = useState('')
  const [firstTime, setFirstTime] = useState(() => !store.seen(`${token}:revealed`))

  const loadMe = useCallback(async () => {
    try {
      const r = await rpc('me', { p_token: token, p_pin: '' })
      if (r.error) { setErr('No encontramos a este participante. Revisa el link del grupo.'); return }
      setMe(r)
      store.remember({ type: 'p', token, code: r.group.code, group: r.group.name, name: r.me.name, emoji: r.me.emoji })
    } catch (e) { setErr(e.message) }
  }, [token])

  useEffect(() => { loadMe(); rpc('claim', { p_token: token, p_pin: '' }).catch(() => {}) }, [loadMe, token])

  if (err) return <div className="page"><TopBar title="Amigo Secreto" /><ErrorBox text={err} /></div>
  if (!me) return <Spinner />
  if (firstTime) return <RevealGift me={me} onDone={() => { store.setSeen(`${token}:revealed`, 1); setFirstTime(false) }} />
  return <Dashboard me={me} token={token} pin="" reload={loadMe} />
}

function RevealGift({ me, onDone }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="page reveal-page">
      {open && <Confetti />}
      {!open ? (
        <div className="reveal-wrap">
          <p className="lead">Hola {me.me.name} {me.me.emoji}, tu amigo secreto está dentro…</p>
          <button className="gift-btn" onClick={() => setOpen(true)} aria-label="Abrir regalo">
            <span className="gift-emoji">🎁</span>
          </button>
          <p className="muted">Toca el regalo para abrirlo</p>
        </div>
      ) : (
        <div className="reveal-wrap pop">
          <p className="lead">Le regalas a…</p>
          <div className="avatar xxl">{me.receiver?.emoji}</div>
          <h1 className="reveal-name">{me.receiver?.name}</h1>
          <p className="muted">Monto: <b>{budgetText(me.group)}</b></p>
          <p className="muted small">🤫 ¡Shhh! Que nadie se entere.</p>
          <button className="btn primary big" onClick={onDone}>Continuar</button>
        </div>
      )}
    </div>
  )
}

function Dashboard({ me, token, pin, reload }) {
  const [tab, setTab] = useState('amigo')
  const [msgs, setMsgs] = useState({ receiver: [], santa: [] })
  const [toast, showToast] = useToast()

  const loadMsgs = useCallback(async () => {
    try {
      const r = await rpc('get_messages', { p_token: token, p_pin: pin })
      if (!r.error) setMsgs(r)
    } catch { /* ignore polling errors */ }
  }, [token, pin])

  useEffect(() => {
    loadMsgs()
    const t = setInterval(loadMsgs, tab === 'chat' ? 4000 : 15000)
    return () => clearInterval(t)
  }, [loadMsgs, tab])

  useEffect(() => { const t = setInterval(reload, 30000); return () => clearInterval(t) }, [reload])

  const unread = (k) => Math.max(0, msgs[k].filter((m) => !m.mine).length - store.seen(`${token}:${k}`))
  const totalUnread = unread('receiver') + unread('santa')

  // While the app is open, a toast when a new message lands
  const incoming = msgs.receiver.filter((m) => !m.mine).length + msgs.santa.filter((m) => !m.mine).length
  const lastIncoming = useRef(null)
  const firstMsgs = useRef(msgs)
  useEffect(() => {
    if (msgs === firstMsgs.current) return // not loaded yet
    if (lastIncoming.current !== null && incoming > lastIncoming.current && tab !== 'chat') showToast('💌 Tienes un mensaje nuevo')
    lastIncoming.current = incoming
  }, [msgs, incoming, tab, showToast])

  return (
    <div className="page has-nav">
      <div className="dash-head">
        <div>
          <small className="muted">{me.group.name}</small>
          <h2>Hola, {me.me.name} {me.me.emoji}</h2>
        </div>
        <button className="chip" onClick={() => go('#/')}>Inicio</button>
      </div>

      {me.revealed && <Revelation me={me} />}

      <NotifyCard token={token} pin={pin} />

      {tab === 'amigo' && <MyFriend me={me} goChat={() => setTab('chat')} />}
      {tab === 'deseos' && <MyWishes me={me} token={token} pin={pin} reload={reload} showToast={showToast} />}
      {tab === 'chat' && <Chats me={me} msgs={msgs} token={token} pin={pin} reloadMsgs={loadMsgs} unread={unread} />}

      <InstallHint />
      <nav className="bottom-nav">
        {[['amigo', '🎁', 'Mi amigo'], ['deseos', '📝', 'Mis deseos'], ['chat', '💬', 'Mensajes']].map(([k, i, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            <span className="nav-ico">{i}{k === 'chat' && totalUnread > 0 && <em className="badge">{totalUnread}</em>}</span>
            <span>{l}</span>
          </button>
        ))}
      </nav>
      <Toast msg={toast} />
    </div>
  )
}

function NotifyCard({ token, pin }) {
  const key = `as:push:${token}`
  const [state, setState] = useState(() => (localStorage.getItem(key) === 'off' ? 'hidden' : 'idle'))
  const [err, setErr] = useState('')

  useEffect(() => {
    if (state !== 'idle') return
    if (!pushSupported()) return
    syncPush(token, pin).then((ok) => { if (ok) setState('on') }).catch(() => {})
  }, [token, pin]) // eslint-disable-line

  if (state === 'hidden' || state === 'on') return null

  // iPhone: notifications only work once the app is on the home screen
  if (!pushSupported() || (isIOS() && !isStandalone())) {
    if (!isIOS()) return null
    return (
      <section className="card notify-card">
        <div className="notify-row">
          <span className="notify-ico">🔔</span>
          <div><b>¿Quieres avisos de mensajes nuevos?</b>
            <p className="muted small">En iPhone: toca <b>Compartir</b> <span className="ios-share">⬆︎</span> → <b>“Agregar a inicio”</b>, abre la app desde ese ícono y activa los avisos ahí.</p></div>
          <button className="x" onClick={() => { localStorage.setItem(key, 'off'); setState('hidden') }} aria-label="Cerrar">×</button>
        </div>
      </section>
    )
  }

  async function turnOn() {
    setErr(''); setState('busy')
    try { await enablePush(token, pin); setState('done') } catch (e) { setErr(e.message); setState('idle') }
  }

  return (
    <section className="card notify-card">
      {state === 'done' ? (
        <div className="notify-row"><span className="notify-ico">✅</span><div><b>Avisos activados</b><p className="muted small">Te avisaremos cuando te escriban.</p></div>
          <button className="x" onClick={() => setState('on')} aria-label="Cerrar">×</button></div>
      ) : (
        <>
          <div className="notify-row">
            <span className="notify-ico">🔔</span>
            <div><b>Avísame cuando me escriban</b><p className="muted small">Recibe un aviso en este celular cuando llegue un mensaje.</p></div>
            <button className="x" onClick={() => { localStorage.setItem(key, 'off'); setState('hidden') }} aria-label="Cerrar">×</button>
          </div>
          <button className="btn primary full" disabled={state === 'busy'} onClick={turnOn}>{state === 'busy' ? 'Activando…' : 'Activar avisos'}</button>
          <ErrorBox text={err} />
        </>
      )}
    </section>
  )
}

function Revelation({ me }) {
  const [show, setShow] = useState(false)
  return (
    <section className="card revelation">
      {show && <Confetti />}
      <h3>🌟 ¡Noche de revelación!</h3>
      {!show ? (
        <button className="btn gold big full" onClick={() => setShow(true)}>Descubrir quién era mi amigo secreto</button>
      ) : (
        <>
          <p className="lead">Tu amigo secreto era…</p>
          <div className="reveal-row"><span className="avatar xl">{me.santa?.emoji}</span><h1 className="reveal-name">{me.santa?.name}</h1></div>
          <details className="chain">
            <summary>Ver todos los amigos secretos</summary>
            <ul>
              {me.chain?.map((c) => (
                <li key={c.giver}><span>{c.giver_emoji} {c.giver}</span><span className="arrow">→</span><span>{c.receiver_emoji} {c.receiver}</span></li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  )
}

function MyFriend({ me, goChat }) {
  const r = me.receiver
  return (
    <>
      <section className="card friend-card">
        <small className="eyebrow">Le regalas a</small>
        <div className="friend">
          <span className="avatar xl">{r?.emoji}</span>
          <div>
            <h1 className="friend-name">{r?.name}</h1>
            <span className="chip static">💰 {budgetText(me.group)}</span>
          </div>
        </div>
        <button className="btn ghost full" onClick={goChat}>💬 Escribirle en anónimo</button>
      </section>

      <section className="card">
        <div className="card-head"><h3>Su lista de deseos</h3><span className="pill">{r?.wishes.length || 0}</span></div>
        {r?.wishes.length ? (
          <div className="wishes">
            {r.wishes.map((w) => <WishItem key={w.id} w={w} />)}
          </div>
        ) : (
          <div className="empty">🕯️ <p>{r?.name} todavía no carga ideas de regalo. ¡Pregúntale en anónimo qué le gustaría!</p></div>
        )}
      </section>

      <section className="card">
        <h3>Cuenta regresiva para la revelación</h3>
        <Countdown target={me.group.reveal_at} />
        <p className="muted small center">{fmtDate(me.group.reveal_at)}</p>
        {me.group.event_note && <p className="note center">📍 {me.group.event_note}</p>}
        {me.group.whatsapp_url && <div className="wa-gap"><WhatsAppGroupButton url={me.group.whatsapp_url} /></div>}
      </section>
    </>
  )
}

function WishItem({ w, onDelete }) {
  let host = ''
  try { host = w.url ? new URL(w.url.startsWith('http') ? w.url : `https://${w.url}`).hostname.replace('www.', '') : '' } catch { /* bad url */ }
  const href = w.url ? (w.url.startsWith('http') ? w.url : `https://${w.url}`) : null
  return (
    <div className="wish">
      <span className="wish-ico">🎀</span>
      <div className="row-main">
        <b>{w.title}</b>
        {w.note && <small>{w.note}</small>}
        {href && <a href={href} target="_blank" rel="noreferrer" className="wish-link">🔗 {host || 'Ver link'}</a>}
      </div>
      {onDelete && <button className="icon-btn" onClick={() => onDelete(w)} aria-label="Eliminar">✕</button>}
    </div>
  )
}

function MyWishes({ me, token, pin, reload, showToast }) {
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function add(e) {
    e.preventDefault()
    setErr('')
    if (!title.trim()) return setErr('Escribe qué te gustaría recibir.')
    setBusy(true)
    try {
      const r = await rpc('add_wish', { p_token: token, p_pin: pin, p_title: title, p_url: url, p_note: note })
      if (r.error) setErr(r.error)
      else { setTitle(''); setUrl(''); setNote(''); await reload(); showToast('Deseo agregado 🎀') }
    } catch (e2) { setErr(e2.message) }
    setBusy(false)
  }
  async function del(w) {
    await rpc('delete_wish', { p_token: token, p_pin: pin, p_wish: w.id })
    await reload(); showToast('Eliminado')
  }

  return (
    <>
      <form className="card" onSubmit={add}>
        <h3>¿Qué te gustaría recibir?</h3>
        <p className="muted small">Tu amigo secreto verá esta lista. Monto: <b>{budgetText(me.group)}</b></p>
        <label className="field"><span>Idea de regalo</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej: Un libro de Murakami" maxLength={140} /></label>
        <label className="field"><span>Link <em>(opcional)</em></span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" maxLength={500} /></label>
        <label className="field"><span>Detalle <em>(talla, color…)</em></span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej: Talla M, color azul" maxLength={300} /></label>
        <ErrorBox text={err} />
        <button className="btn primary full" disabled={busy}>{busy ? 'Guardando…' : '+ Agregar a mi lista'}</button>
      </form>
      <section className="card">
        <div className="card-head"><h3>Mi lista</h3><span className="pill">{me.my_wishes.length}</span></div>
        {me.my_wishes.length ? (
          <div className="wishes">{me.my_wishes.map((w) => <WishItem key={w.id} w={w} onDelete={del} />)}</div>
        ) : (
          <div className="empty">📝 <p>Agrega 2 o 3 ideas para ayudar a tu amigo secreto.</p></div>
        )}
      </section>
    </>
  )
}

function Chats({ me, msgs, token, pin, reloadMsgs, unread }) {
  const [thread, setThread] = useState(() => (unread('santa') > 0 ? 'santa' : 'receiver'))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef()
  const list = msgs[thread]

  useEffect(() => {
    store.setSeen(`${token}:${thread}`, list.filter((m) => !m.mine).length)
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [list.length, thread, token]) // eslint-disable-line

  async function send(e) {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      const r = await rpc('send_message', { p_token: token, p_pin: pin, p_thread: thread, p_body: text })
      if (r?.ok) notify(token, thread)
      setText('')
      await reloadMsgs()
    } finally { setBusy(false) }
  }

  const otherName = thread === 'receiver'
    ? `${me.receiver?.emoji} ${me.receiver?.name}`
    : me.revealed ? `${me.santa?.emoji} ${me.santa?.name}` : '🎅 Tu amigo secreto'

  return (
    <section className="card chat-card">
      <div className="segmented">
        <button className={thread === 'receiver' ? 'on' : ''} onClick={() => setThread('receiver')}>
          A quien le regalo {unread('receiver') > 0 && <em className="badge">{unread('receiver')}</em>}
        </button>
        <button className={thread === 'santa' ? 'on' : ''} onClick={() => setThread('santa')}>
          Quien me regala {unread('santa') > 0 && <em className="badge">{unread('santa')}</em>}
        </button>
      </div>
      <div className="chat-with">
        <b>{otherName}</b>
        <small>{thread === 'receiver'
          ? (me.revealed ? 'Ya se reveló todo 🎉' : `${me.receiver?.name} no sabe que eres tú 🤫`)
          : (me.revealed ? 'Ya se reveló todo 🎉' : 'Es anónimo hasta la revelación')}</small>
      </div>
      <div className="chat">
        {list.length === 0 && (
          <div className="empty small">{thread === 'receiver'
            ? '💌 Opcional: si quieres, pregúntale qué le gusta sin revelar quién eres.'
            : '📭 Aún no hay mensajes de tu amigo secreto.'}</div>
        )}
        {list.map((m, i) => (
          <div key={i} className={`bubble ${m.mine ? 'mine' : ''}`}>
            {m.body}
            <time>{new Date(m.at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</time>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form className="composer" onSubmit={send}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe un mensaje…" maxLength={1000} />
        <button className="send" disabled={busy || !text.trim()} aria-label="Enviar">➤</button>
      </form>
    </section>
  )
}

/* ------------------------------------------------------------------ */
export default function App() {
  const { view, arg } = useHashRoute()
  let page
  if (view === 'nuevo') page = <CreateGroup />
  else if (view === 'admin' && arg) page = <Admin key={arg} token={arg} />
  else if (view === 'g' && arg) page = <GroupPick key={arg} code={arg} />
  else if (view === 'p' && arg) page = <Participant key={arg} token={arg} />
  else page = <Home />
  return (
    <>
      <Snow />
      {page}
    </>
  )
}
