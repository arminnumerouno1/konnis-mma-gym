/** Erste volle Monatsabbuchung. Muss zum Hinweis in src/brand/plans.ts passen. */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { memberBillingStart } from './member-model.mjs'

const CONFIRM_TTL_S = 7 * 24 * 60 * 60

/** One-time-ish return token so /api/stripe client confirm cannot be replayed from session_id alone. */
export function signCheckoutConfirm(secret, memberId, nowMs = Date.now()) {
  const key = String(secret || '').trim()
  const mid = String(memberId || '').trim()
  if (!key || !mid) return ''
  const exp = Math.floor(nowMs / 1000) + CONFIRM_TTL_S
  const payload = Buffer.from(JSON.stringify({ m: mid, exp })).toString('base64url')
  const sig = createHmac('sha256', key).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

export function verifyCheckoutConfirm(secret, token, memberId, nowMs = Date.now()) {
  const key = String(secret || '').trim()
  const mid = String(memberId || '').trim()
  const raw = String(token || '').trim()
  if (!key || !mid || !raw) return false
  const [payload, sig] = raw.split('.')
  if (!payload || !sig) return false
  const expected = createHmac('sha256', key).update(payload).digest('base64url')
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (String(data?.m || '') !== mid) return false
    if (!Number.isFinite(data?.exp) || data.exp < Math.floor(nowMs / 1000)) return false
    return true
  } catch {
    return false
  }
}

export function checkoutConfirmSecret(env) {
  return env?.STRIPE_WEBHOOK_SECRET?.trim() || env?.STRIPE_SECRET_KEY?.trim() || ''
}

export const BILLING_START = '2026-11-01'

export const PLAN_CENTS = {
  slowstart: 7999,
  standard: 9999,
  flex: 10999,
  plus: 11900,
  daypass: 1999,
  first50: 8999,
}

const PLAN_NAMES = {
  slowstart: 'Slow Start Tarif',
  standard: 'Standard',
  flex: 'Flex',
  plus: 'Plus',
  daypass: 'Day Pass',
  first50: 'Family & Friends Tarif',
}

function berlinOffsetMinutes(date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Berlin',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const get = (type) => Number(parts.find((part) => part.type === type)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return Math.round((asUtc - date.getTime()) / 60_000)
}

/** Mitternacht Europe/Berlin des Kalendertags, als Unix-Sekunden. */
export function berlinMidnightUnix(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''))
  if (!match) return null
  const utcMidnight = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  let unixMs = utcMidnight
  for (let i = 0; i < 3; i += 1) {
    unixMs = utcMidnight - berlinOffsetMinutes(new Date(unixMs)) * 60_000
  }
  return Math.floor(unixMs / 1000)
}

export function berlinIsoDate(ms) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms))
  const get = (type) => parts.find((part) => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

function nextFirstIso(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return BILLING_START
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (day === 1) return iso
  const nextMonth = month === 12 ? 1 : month + 1
  const nextYear = month === 12 ? year + 1 : year
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`
}

/**
 * Mitgliedsbeitrag immer zum 1. (Europe/Berlin).
 * Vor dem Billing-Start: Trial bis dahin, nichts vorher.
 * Danach, aber nicht am 1.: anteiliger Restmonat sofort, voller Beitrag am nächsten 1.
 * Am 1.: voller Monat sofort. Day Pass bleibt Einmalzahlung.
 */
export function checkoutSchedule(nowMs, { plan = 'standard', billingStart = BILLING_START } = {}) {
  const today = berlinIsoDate(nowMs)
  if (plan === 'daypass') {
    if (today < billingStart) return { skip: 'before_opening', billingStart, chargeNow: false }
    return { mode: 'payment', delay: 'payment', billingStart: null, chargeNow: true }
  }

  // Effektiver Abbuchungs-1.: expliziter Start, sonst nächster 1. (heute, wenn schon der 1.).
  let due = billingStart
  if (!/^\d{4}-\d{2}-01$/.test(String(due || '')) || due < today) {
    due = today.endsWith('-01') ? today : nextFirstIso(today)
  }
  if (due < billingStart) due = billingStart

  const anchor = berlinMidnightUnix(due)
  const nowS = Math.floor(nowMs / 1000)
  if (anchor == null) return { skip: 'before_opening', billingStart: due, chargeNow: false }

  if (nowS < anchor) {
    // Der vertragliche Start liegt noch vor uns: nichts anteilig vorziehen.
    if (String(billingStart) > today) {
      return { mode: 'subscription', delay: 'trial', trialEnd: anchor, billingStart: due, chargeNow: false }
    }
    return {
      mode: 'subscription',
      delay: 'prorate',
      cycleAnchor: anchor,
      prorate: true,
      billingStart: due,
      chargeNow: true,
    }
  }

  // Am Abbuchungstag (1.): voller Monat jetzt.
  return { mode: 'subscription', delay: 'now', billingStart: due, chargeNow: true }
}

const SITE_HOST_ALLOW = new Set(['www.mma-in-leipzig.de', 'mma-in-leipzig.de', 'konnisstudio.vercel.app'])

function originFromHost(host, proto = 'https') {
  const clean = String(host || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
  if (!clean || clean.startsWith('localhost') || clean.startsWith('127.')) return ''
  if (!SITE_HOST_ALLOW.has(clean) && !clean.endsWith('.vercel.app')) return ''
  const scheme = String(proto || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase()
  return `${scheme === 'http' ? 'http' : 'https'}://${clean === 'mma-in-leipzig.de' ? 'www.mma-in-leipzig.de' : clean}`
}

export function siteOrigin(req, env = {}) {
  const configured = String(env.VITE_SITE_URL || env.SITE_URL || '').trim()
  if (configured) {
    try {
      const url = new URL(configured)
      const pinned = originFromHost(url.hostname, url.protocol.replace(':', ''))
      if (pinned) return pinned
      // Non-prod configured origins (e.g. preview) stay as-is when explicit.
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin
    } catch {
      /* weiter mit Host */
    }
  }
  const fromHeader = originFromHost(
    req?.headers?.['x-forwarded-host'] || req?.headers?.host,
    req?.headers?.['x-forwarded-proto'] || 'https',
  )
  if (fromHeader) return fromHeader
  return 'https://www.mma-in-leipzig.de'
}

export function buildCheckoutFields({ member, origin, nowMs = Date.now(), confirmSecret = '' } = {}) {
  const cents = PLAN_CENTS[member?.plan]
  if (!cents || !member?.id) return { error: 'plan' }
  if (!member.email && !member.stripe?.customerId) return { error: 'email' }
  const schedule = checkoutSchedule(nowMs, { plan: member.plan, billingStart: memberBillingStart(member) })
  if (schedule.skip) return { skip: schedule.skip, schedule }
  const name = `KONNI MMA GYM · ${member.planName || PLAN_NAMES[member.plan] || member.plan}`
  const confirm = signCheckoutConfirm(confirmSecret, member.id, nowMs)
  const successQs = confirm
    ? `zahlung=ok&session_id={CHECKOUT_SESSION_ID}&confirm=${encodeURIComponent(confirm)}`
    : 'zahlung=ok&session_id={CHECKOUT_SESSION_ID}'
  const fields = {
    mode: schedule.mode,
    client_reference_id: member.id,
    locale: 'de',
    success_url: `${origin}/mitglied?${successQs}`,
    cancel_url: `${origin}/mitglied?zahlung=abgebrochen`,
    'metadata[memberId]': member.id,
    'metadata[plan]': member.plan,
    'payment_method_types[0]': 'card',
    'payment_method_types[1]': 'sepa_debit',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(cents),
    'line_items[0][price_data][product_data][name]': name,
  }
  if (member.stripe?.customerId) fields.customer = member.stripe.customerId
  else fields.customer_email = member.email
  if (schedule.mode === 'subscription') {
    fields['line_items[0][price_data][recurring][interval]'] = 'month'
    fields['subscription_data[metadata][memberId]'] = member.id
    if (schedule.delay === 'trial') fields['subscription_data[trial_end]'] = String(schedule.trialEnd)
    if (schedule.delay === 'anchor' || schedule.delay === 'prorate') {
      fields['subscription_data[billing_cycle_anchor]'] = String(schedule.cycleAnchor)
    }
    if (schedule.delay === 'anchor') fields['subscription_data[proration_behavior]'] = 'none'
    if (schedule.delay === 'prorate') fields['subscription_data[proration_behavior]'] = 'create_prorations'
  }
  const feeCents = Math.round((Number(member.fee) || 0) * 100)
  if (feeCents > 0 && member.plan !== 'daypass') {
    fields['line_items[1][quantity]'] = '1'
    fields['line_items[1][price_data][currency]'] = 'eur'
    fields['line_items[1][price_data][unit_amount]'] = String(feeCents)
    fields['line_items[1][price_data][product_data][name]'] = 'KONNI MMA GYM · Aufnahmegebühr'
  }
  return { fields, schedule }
}

function formBody(fields) {
  const body = new URLSearchParams()
  for (const [key, value] of Object.entries(fields)) {
    if (value != null && value !== '') body.append(key, String(value))
  }
  return body
}

async function postSession(fetchImpl, secret, fields) {
  const response = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${secret}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: formBody(fields),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(data?.error?.message || `stripe_${response.status}`)
    error.stripeCode = data?.error?.code || ''
    error.stripeParam = data?.error?.param || ''
    throw error
  }
  return data
}

export async function createCheckoutSession({
  secret,
  member,
  origin,
  nowMs = Date.now(),
  fetchImpl = fetch,
  confirmSecret = '',
} = {}) {
  const built = buildCheckoutFields({ member, origin, nowMs, confirmSecret })
  if (built.error) return { ok: false, error: built.error }
  if (built.skip) return { ok: true, skipped: built.skip, billingStart: built.schedule.billingStart, chargeNow: false }
  try {
    const data = await postSession(fetchImpl, secret, built.fields)
    if (!data?.url || !data?.id) return { ok: false, error: 'stripe', detail: 'no_url' }
    return {
      ok: true,
      id: data.id,
      url: data.url,
      billingStart: built.schedule.billingStart,
      chargeNow: Boolean(built.schedule.chargeNow),
      delay: built.schedule.delay,
    }
  } catch (error) {
    return { ok: false, error: 'stripe', detail: error instanceof Error ? error.message : 'stripe' }
  }
}

/** Stripe Customer Portal — Karte ändern / offene Rechnungen. */
export async function createBillingPortalSession({
  secret,
  customerId,
  returnUrl,
  fetchImpl = fetch,
} = {}) {
  if (!secret || !customerId) return { ok: false, error: 'stripe' }
  try {
    const body = new URLSearchParams()
    body.set('customer', customerId)
    body.set('return_url', returnUrl || 'https://www.mma-in-leipzig.de/mitglied')
    const response = await fetchImpl('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${secret}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || !data?.url) {
      return { ok: false, error: 'stripe', detail: data?.error?.message || `stripe_${response.status}` }
    }
    return { ok: true, url: data.url }
  } catch (error) {
    return { ok: false, error: 'stripe', detail: error instanceof Error ? error.message : 'stripe' }
  }
}

/** Preferiert Kundenportal, sonst neuer Checkout-Link. */
export async function createPaymentRetryUrl({ secret, member, origin, fetchImpl = fetch, confirmSecret = '' } = {}) {
  const customerId = member?.stripe?.customerId
  if (customerId) {
    const portal = await createBillingPortalSession({
      secret,
      customerId,
      returnUrl: `${origin}/mitglied`,
      fetchImpl,
    })
    if (portal.ok) return { ok: true, url: portal.url, kind: 'portal' }
  }
  const checkout = await createCheckoutSession({ secret, member, origin, fetchImpl, confirmSecret })
  if (checkout.ok && checkout.url) return { ok: true, url: checkout.url, kind: 'checkout' }
  return { ok: false, error: checkout.error || 'stripe', detail: checkout.detail }
}
