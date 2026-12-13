// Supabase project "amigo-secreto". The publishable key is public by design:
// tables are locked with RLS and every action goes through server functions
// that check the personal link + PIN.
const SUPABASE_URL = 'https://jzuaeqmklirbatappwyg.supabase.co'
const SUPABASE_KEY = 'sb_publishable_0oIj4cjvBpxy9UYTjugbJw_K9Tb_ga9'

export async function rpc(fn, args = {}) {
  let res
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    })
  } catch {
    throw new Error('Sin conexión. Revisa tu internet e intenta de nuevo.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.message || 'Algo salió mal. Intenta de nuevo.')
  return data
}

// ---- push notifications ----
const VAPID_PUBLIC = 'BIYcGSP5ugSBRzQ0e_ZZJPKIumevjeBSayKrpX1q3hbZqSAF8CgkhK9bwCI0TWd3ROjhSyjdA7shOx2M54I9iM4'

// Tell the other person (via the "notify" edge function) that a message just arrived. Never blocks sending.
export function notify(token, thread) {
  fetch(`${SUPABASE_URL}/functions/v1/notify`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, thread }),
    keepalive: true,
  }).catch(() => {})
}

export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function b64ToBytes(b64) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

// Ask permission (must run from a tap), subscribe this device and link it to this participant.
export async function enablePush(token, pin = '') {
  if (!pushSupported()) throw new Error('Este navegador no permite avisos.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error(perm === 'denied'
    ? 'Los avisos están bloqueados. Actívalos en los ajustes del navegador para esta página.'
    : 'No se activaron los avisos.')
  const steps = (async () => {
    const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('./sw.js'))
    await navigator.serviceWorker.ready
    const sub = (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC) }))
    await savePush(token, pin, sub)
  })()
  const timeout = new Promise((_, no) => setTimeout(() => no(new Error('No se pudieron activar los avisos. Revisa tu conexión e intenta de nuevo.')), 20000))
  await Promise.race([steps, timeout])
}

async function savePush(token, pin, sub) {
  const j = sub.toJSON()
  const r = await rpc('save_push_subscription', { p_token: token, p_pin: pin, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth })
  if (r?.error) throw new Error('No se pudieron activar los avisos.')
}

// If this device already allowed notifications, make sure it is linked to this participant.
export async function syncPush(token, pin = '') {
  if (!pushSupported() || Notification.permission !== 'granted') return false
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return false
  await savePush(token, pin, sub).catch(() => {})
  return true
}

// ---- local storage helpers ----
const KEY = 'amigo-secreto:v1'
function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || { groups: [], pins: {} } } catch { return { groups: [], pins: {} } }
}
function save(s) { localStorage.setItem(KEY, JSON.stringify(s)) }

export const store = {
  groups: () => load().groups,
  remember(entry) {
    const s = load()
    s.groups = [entry, ...s.groups.filter((g) => !(g.type === entry.type && g.token === entry.token))].slice(0, 20)
    save(s)
  },
  forget(type, token) {
    const s = load()
    s.groups = s.groups.filter((g) => !(g.type === type && g.token === token))
    delete s.pins[token]
    save(s)
  },
  pin: (token) => load().pins[token],
  setPin(token, pin) { const s = load(); s.pins[token] = pin; save(s) },
  clearPin(token) { const s = load(); delete s.pins[token]; save(s) },
  seen: (k) => Number(localStorage.getItem(`${KEY}:seen:${k}`) || 0),
  setSeen: (k, n) => localStorage.setItem(`${KEY}:seen:${k}`, String(n)),
}

export function baseUrl() {
  return window.location.href.split('#')[0]
}
