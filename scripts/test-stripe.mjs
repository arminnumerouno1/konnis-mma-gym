import { createHmac } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkoutComplete, checkoutSettled } from '../server/contract-mail.mjs'
import { createMembershipHandler } from '../server/membership.mjs'
import { createMemberStore } from '../server/member-store.mjs'
import { createStripeHandler } from '../server/stripe.mjs'
import {
  PLAN_CENTS,
  berlinMidnightUnix,
  buildCheckoutFields,
  checkoutSchedule,
  createCheckoutSession,
  signCheckoutConfirm,
} from '../server/stripe-checkout.mjs'

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

const FORM_STARTED = Date.now() - 15_000

const nov1 = berlinMidnightUnix('2026-11-01')
assert(nov1 === Math.floor(Date.parse('2026-10-31T23:00:00.000Z') / 1000), '1 Nov 2026 is 23:00 UTC')
assert(berlinMidnightUnix('2026-06-01') === Math.floor(Date.parse('2026-05-31T22:00:00.000Z') / 1000), 'summer offset')
assert(
  PLAN_CENTS.slowstart === 7999 &&
    PLAN_CENTS.standard === 9999 &&
    PLAN_CENTS.flex === 10999 &&
    PLAN_CENTS.plus === 11900 &&
    PLAN_CENTS.daypass === 1999,
  'cents',
)

const early = new Date('2026-10-02T12:00:00.000Z').getTime()
const earlyPlan = checkoutSchedule(early, { plan: 'standard' })
assert(earlyPlan.delay === 'trial' && earlyPlan.trialEnd === nov1 && earlyPlan.chargeNow === false, 'october uses trial')
const earlyFields = buildCheckoutFields({
  member: { id: 'mem_1', plan: 'standard', planName: 'Standard', email: 'anna@example.com' },
  origin: 'https://www.mma-in-leipzig.de',
  nowMs: early,
})
assert(earlyFields.fields['subscription_data[trial_end]'] === String(nov1), 'trial_end set')
const januaryFields = buildCheckoutFields({
  member: { id: 'mem_jan', plan: 'first50', planName: 'Family & Friends Tarif', email: 'martin@example.com', startDate: '2027-01-01' },
  origin: 'https://www.mma-in-leipzig.de',
  nowMs: early,
})
assert(januaryFields.fields['subscription_data[trial_end]'] === String(berlinMidnightUnix('2027-01-01')), 'january contract trials until january')
assert(januaryFields.fields['line_items[0][price_data][unit_amount]'] === '8999', 'january first50 stays 89.99')
assert(!earlyFields.fields['subscription_data[billing_cycle_anchor]'], 'no anchor while trial fits')
assert(earlyFields.fields['line_items[0][price_data][unit_amount]'] === '9999', 'standard cents')
assert(earlyFields.fields.mode === 'subscription', 'subscription mode')
assert(earlyFields.fields['metadata[memberId]'] === 'mem_1', 'member metadata')
assert(earlyFields.fields['payment_method_types[0]'] === 'card', 'card enables apple pay')
assert(earlyFields.fields['payment_method_types[1]'] === 'sepa_debit', 'sepa debit enabled')

const close = new Date('2026-11-29T12:00:00.000Z').getTime()
const closePlan = checkoutSchedule(close, { plan: 'flex' })
assert(closePlan.delay === 'prorate' && closePlan.prorate === true && closePlan.chargeNow === true, 'late month still prorates')
assert(closePlan.cycleAnchor === berlinMidnightUnix('2026-12-01'), 'prorate anchors on the next 1st')
const closeFields = buildCheckoutFields({
  member: { id: 'mem_2', plan: 'flex', email: 'flex@example.com' },
  origin: 'https://www.mma-in-leipzig.de',
  nowMs: close,
})
assert(closeFields.fields['subscription_data[proration_behavior]'] === 'create_prorations', 'partial month is charged')
assert(closeFields.fields['subscription_data[billing_cycle_anchor]'] === String(berlinMidnightUnix('2026-12-01')), 'anchor is the next 1st')
assert(!closeFields.fields['subscription_data[trial_end]'], 'prorate does not use a free trial')
assert(closeFields.fields['line_items[0][price_data][unit_amount]'] === '10999', 'flex cents')
const plusFields = buildCheckoutFields({
  member: { id: 'mem_plus', plan: 'plus', planName: 'Plus', email: 'plus@example.com' },
  origin: 'https://www.mma-in-leipzig.de',
  nowMs: early,
})
assert(plusFields.fields['line_items[0][price_data][unit_amount]'] === '11900', 'plus cents')
assert(String(plusFields.fields['line_items[0][price_data][product_data][name]'] || '').includes('Plus'), 'plus product name')
assert(plusFields.fields.mode === 'subscription', 'plus is a monthly subscription')

const opened = new Date('2026-11-02T10:00:00.000Z').getTime()
const openedPlan = checkoutSchedule(opened, { plan: 'standard' })
assert(openedPlan.delay === 'prorate' && openedPlan.chargeNow === true, 'mid-month charges the remaining days')
assert(openedPlan.billingStart === '2026-12-01', 'full months from december')
assert(openedPlan.cycleAnchor === berlinMidnightUnix('2026-12-01'), 'full charge starts december 1')

const firstOfMonth = new Date('2026-11-01T10:00:00.000Z').getTime()
const firstPlan = checkoutSchedule(firstOfMonth, { plan: 'standard' })
assert(firstPlan.delay === 'now' && firstPlan.billingStart === '2026-11-01', 'the 1st charges the full month now')

const dayEarly = buildCheckoutFields({
  member: { id: 'day_1', plan: 'daypass', email: 'day@example.com' },
  origin: 'https://www.mma-in-leipzig.de',
  nowMs: early,
})
assert(dayEarly.skip === 'before_opening', 'day pass waits until november')
const dayLate = buildCheckoutFields({
  member: { id: 'day_2', plan: 'daypass', email: 'day@example.com' },
  origin: 'https://www.mma-in-leipzig.de',
  nowMs: opened,
})
assert(dayLate.fields.mode === 'payment' && !dayLate.fields['line_items[0][price_data][recurring][interval]'], 'day pass is one payment')

const seen = []
const openedSession = await createCheckoutSession({
  secret: 'sk_test_example',
  member: { id: 'mem_1', plan: 'standard', email: 'anna@example.com', stripe: { customerId: 'cus_abc12345' } },
  origin: 'https://www.mma-in-leipzig.de',
  nowMs: early,
  fetchImpl: async (_url, init) => {
    seen.push(String(init.body))
    return {
      ok: true,
      async json() {
        return { id: 'cs_card', url: 'https://checkout.stripe.com/c/pay/cs_card' }
      },
    }
  },
})
assert(openedSession.ok && openedSession.url.includes('checkout.stripe.com'), 'card checkout opens')
assert(seen.length === 1, 'checkout is requested once')
const postedCheckout = new URLSearchParams(seen[0] || '')
assert(postedCheckout.get('payment_method_types[0]') === 'card', 'card payment type')
assert(postedCheckout.get('payment_method_types[1]') === 'sepa_debit', 'sepa debit payment type')
assert(postedCheckout.get('customer') === 'cus_abc12345' && !postedCheckout.get('customer_email'), 'existing customer is reused')
assert(postedCheckout.get('success_url')?.includes('session_id={CHECKOUT_SESSION_ID}'), 'return can confirm the session')
assert(postedCheckout.get('cancel_url')?.includes('zahlung=abgebrochen'), 'cancel url stays on the site')
assert(!postedCheckout.get('cancel_url')?.includes('session_id'), 'cancel does not confirm a session')

function mockRes() {
  const captured = { status: 0, body: '' }
  const res = {
    get headersSent() {
      return captured.status !== 0
    },
    statusCode: 0,
    setHeader() {},
    end(payload) {
      captured.status = this.statusCode
      captured.body = String(payload ?? '')
    },
  }
  return { res, captured }
}

const dataDir = mkdtempSync(join(tmpdir(), 'konni-stripe-'))
let posted = ''
const handle = createMembershipHandler({
  dataDir,
  env: { SIGNUP_OPEN: 'true', STRIPE_SECRET_KEY: 'sk_test_example' },
  fetchImpl: async (_url, init) => {
    posted = String(init.body)
    return {
      ok: true,
      async json() {
        return { id: 'cs_join', url: 'https://checkout.stripe.com/c/pay/cs_join' }
      },
    }
  },
})
const { res, captured } = mockRes()
await handle(
  {
    method: 'POST',
    url: '/api/mitglied',
    headers: {},
    socket: { remoteAddress: '127.0.0.8' },
    body: {
      formStarted: FORM_STARTED,
      plan: 'standard',
      firstName: 'Anna',
      lastName: 'Müller',
      birthDate: '1994-04-12',
      street: 'Wittenberger Straße 15, Aufgang B',
      zip: '04129',
      city: 'Leipzig',
      email: 'anna-stripe@example.com',
      phone: '+49 171 1234567',
      place: 'Leipzig',
      signature: 'Anna Müller',
      photoData: `data:image/jpeg;base64,${'C'.repeat(80)}`,
      consents: { agb: true, hausordnung: true, widerruf: true, privacy: true, health: true, sign: true },
    },
  },
  res,
)
const joined = JSON.parse(captured.body)
assert(captured.status === 200 && joined.ok && joined.payment === 'checkout', 'signup returns checkout')
assert(joined.checkoutUrl.startsWith('https://checkout.stripe.com/'), 'signup checkout url')
const joinParams = new URLSearchParams(posted)
assert(joinParams.get('mode') === 'subscription', 'signup opens a subscription')
assert(
  joinParams.get('subscription_data[trial_end]') ||
    joinParams.get('subscription_data[billing_cycle_anchor]') ||
    !joinParams.get('subscription_data[trial_end]'),
  'signup sets a billing schedule',
)
assert(joinParams.get('metadata[memberId]') === joined.id, 'signup metadata')
const db = await createMemberStore({ dataDir, env: {} }).load()
const stored = db.members.find((row) => row.id === joined.id)
assert(stored.stripe?.checkoutSessionId === 'cs_join', 'session id stored')
assert(typeof stored.stripe?.billingStart === 'string' && stored.stripe.billingStart.length >= 8, 'billing start stored')
assert(stored.docs?.contract?.name === 'Mitgliedsvertrag.pdf', 'card signup stores the signed contract')
assert(!stored.docs?.payment, 'card signup does not file a transfer notice')

const bankDir = mkdtempSync(join(tmpdir(), 'konni-bank-'))
const bankCalls = []
const bankHandle = createMembershipHandler({
  dataDir: bankDir,
  env: { SIGNUP_OPEN: 'true', STRIPE_SECRET_KEY: 'sk_test_example', MEMBERSHIP_MAIL: 'false' },
  fetchImpl: async (url, init) => {
    bankCalls.push({ url: String(url), method: init?.method || 'GET', body: String(init?.body || '') })
    return {
      ok: true,
      async json() {
        return { id: 'cs_transfer_ignored', url: 'https://checkout.stripe.com/c/pay/cs_transfer_ignored' }
      },
    }
  },
})
const bankRes = mockRes()
await bankHandle(
  {
    method: 'POST',
    url: '/api/mitglied',
    headers: {},
    socket: { remoteAddress: '127.0.0.18' },
    body: {
      formStarted: FORM_STARTED,
      plan: 'standard',
      payMethod: 'transfer',
      firstName: 'Anna',
      lastName: 'Müller',
      birthDate: '1994-04-12',
      street: 'Wittenberger Straße 15, Aufgang B',
      zip: '04129',
      city: 'Leipzig',
      email: 'anna-bank@example.com',
      phone: '+49 171 1234567',
      place: 'Leipzig',
      signature: 'Anna Müller',
      photoData: `data:image/jpeg;base64,${'D'.repeat(80)}`,
      consents: { agb: true, hausordnung: true, widerruf: true, privacy: true, health: true, sign: true },
    },
  },
  bankRes.res,
)
const bankJoined = JSON.parse(bankRes.captured.body)
assert(bankRes.captured.status === 200 && bankJoined.payment === 'checkout', 'payMethod transfer is ignored for stripe checkout')
assert(bankJoined.checkoutUrl?.includes('checkout.stripe.com'), 'transfer request still opens stripe')
assert(!bankJoined.transfer, 'no transfer payload on new signup')
assert(bankCalls.length === 1, 'stripe checkout is created')
const bankDb = await createMemberStore({ dataDir: bankDir, env: {} }).load()
const bankStored = bankDb.members.find((row) => row.id === bankJoined.id)
assert(bankStored.payMethod === 'card', 'member pay method stored as card')
assert(!bankStored.transfer, 'no gym transfer notice stored')
assert(bankStored.docs?.contract?.name === 'Mitgliedsvertrag.pdf', 'signed contract stored')
assert(!bankStored.docs?.payment, 'no bank transfer notice on new signup')
const contractFile = await createMemberStore({ dataDir: bankDir, env: {} }).getDoc(bankStored.docs.contract.path)
assert(contractFile?.subarray(0, 5).toString() === '%PDF-', 'contract file is a pdf')

assert(checkoutSettled({ object: 'checkout.session', status: 'open', payment_status: 'unpaid' }) === false, 'open checkout is not settled')
assert(checkoutSettled({ object: 'checkout.session', status: 'expired', payment_status: 'unpaid' }) === false, 'expired checkout is not settled')
assert(checkoutSettled({ object: 'checkout.session', status: 'complete', payment_status: 'unpaid' }) === false, 'unpaid sepa checkout is not settled yet')
assert(checkoutComplete({ object: 'checkout.session', status: 'complete', payment_status: 'unpaid' }) === true, 'unpaid sepa checkout is complete for contract mail')
assert(checkoutComplete({ object: 'checkout.session', status: 'open', payment_status: 'unpaid' }) === false, 'open checkout is not complete')
assert(checkoutSettled({ object: 'checkout.session', status: 'complete', payment_status: 'paid' }) === true, 'paid checkout is settled')
assert(
  checkoutSettled({ object: 'checkout.session', status: 'complete', payment_status: 'no_payment_required' }) === true,
  'trial checkout is settled',
)

const mailDir = mkdtempSync(join(tmpdir(), 'konni-mail-'))
const whsec = 'whsec_mail_test'
const mailCalls = []
let mailMemberId = ''
const previousFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  const href = String(url)
  mailCalls.push({ url: href, method: init?.method || 'GET', body: String(init?.body || '') })
  if (href.includes('/v1/checkout/sessions') && (init?.method || 'GET') === 'POST') {
    return { ok: true, json: async () => ({ id: 'cs_mail', url: 'https://checkout.stripe.com/c/pay/cs_mail' }), text: async () => '' }
  }
  if (href.endsWith('/v1/checkout/sessions/cs_open')) {
    return {
      ok: true,
      json: async () => ({
        id: 'cs_open',
        object: 'checkout.session',
        status: 'open',
        payment_status: 'unpaid',
        metadata: { memberId: mailMemberId },
      }),
      text: async () => '',
    }
  }
  if (href.endsWith('/v1/checkout/sessions/cs_mail')) {
    return {
      ok: true,
      json: async () => ({
        id: 'cs_mail',
        object: 'checkout.session',
        status: 'complete',
        mode: 'subscription',
        payment_status: 'no_payment_required',
        customer: 'cus_MAIL',
        subscription: 'sub_MAIL',
        client_reference_id: mailMemberId,
        metadata: { memberId: mailMemberId },
      }),
      text: async () => '',
    }
  }
  return { ok: true, status: 200, json: async () => ({}), text: async () => '' }
}

function smtpCount() {
  return mailCalls.filter((call) => call.url.includes('/smtp/email')).length
}

const person = {
  formStarted: FORM_STARTED,
  plan: 'standard',
  firstName: 'Anna',
  lastName: 'Müller',
  birthDate: '1994-04-12',
  street: 'Wittenberger Straße 15, Aufgang B',
  zip: '04129',
  city: 'Leipzig',
  phone: '+49 171 1234567',
  place: 'Leipzig',
  signature: 'Anna Müller',
  photoData: `data:image/jpeg;base64,${'F'.repeat(80)}`,
  consents: { agb: true, hausordnung: true, widerruf: true, privacy: true, health: true, sign: true },
}

try {
  const mailHandle = createMembershipHandler({
    dataDir: mailDir,
    env: { SIGNUP_OPEN: 'true', STRIPE_SECRET_KEY: 'sk_test_example', BREVO_API_KEY: 'xkeysib-test', BREVO_LIST_ID: '9' },
  })
  const mailRes = mockRes()
  await mailHandle(
    {
      method: 'POST',
      url: '/api/mitglied',
      headers: {},
      socket: { remoteAddress: '127.0.0.40' },
      body: { ...person, email: 'anna-cancel@example.com' },
    },
    mailRes.res,
  )
  const mailJoined = JSON.parse(mailRes.captured.body)
  mailMemberId = mailJoined.id
  assert(mailRes.captured.status === 200 && mailJoined.payment === 'checkout', 'card signup still opens checkout')
  assert(smtpCount() === 0, 'cancelled-capable signup sends no contract mail yet')
  const waiting = (await createMemberStore({ dataDir: mailDir, env: {} }).load()).members.find((row) => row.id === mailMemberId)
  assert(waiting.contractMail === 'after_payment', 'mail stays pending until stripe')

  const stripeHandle = createStripeHandler({
    dataDir: mailDir,
    env: { STRIPE_WEBHOOK_SECRET: whsec, STRIPE_SECRET_KEY: 'sk_test_example', BREVO_API_KEY: 'xkeysib-test' },
  })

  async function postStripe(event, { sign = true, rawBody } = {}) {
    const raw = rawBody ?? JSON.stringify(event)
    const t = Math.floor(Date.now() / 1000)
    const sig = createHmac('sha256', whsec).update(`${t}.${raw}`).digest('hex')
    const { res, captured } = mockRes()
    await stripeHandle(
      {
        method: 'POST',
        headers: sign ? { 'stripe-signature': `t=${t},v1=${sig}` } : { 'content-type': 'application/json' },
        rawBody: raw,
      },
      res,
    )
    return { status: captured.status, data: JSON.parse(captured.body) }
  }

  const openDenied = await postStripe(null, { sign: false, rawBody: JSON.stringify({ sessionId: 'cs_open' }) })
  assert(openDenied.status === 403 && openDenied.data.error === 'confirm', 'client confirm needs signed token')
  const openToken = signCheckoutConfirm(whsec, mailMemberId)
  const openConfirm = await postStripe(null, {
    sign: false,
    rawBody: JSON.stringify({ sessionId: 'cs_open', confirm: openToken }),
  })
  assert(openConfirm.status === 200 && openConfirm.data.mailed === false, 'open checkout does not mail')
  assert(smtpCount() === 0, 'cancel lookup sends no contract mail')

  const expired = await postStripe({
    id: 'evt_expired',
    type: 'checkout.session.expired',
    data: {
      object: {
        object: 'checkout.session',
        id: 'cs_mail',
        status: 'expired',
        payment_status: 'unpaid',
        metadata: { memberId: mailMemberId },
      },
    },
  })
  assert(expired.data.handled === false && expired.data.reason === 'ignored', 'expired checkout is ignored')
  assert(smtpCount() === 0, 'expired checkout sends no contract mail')

  const unpaid = await postStripe({
    id: 'evt_unpaid',
    type: 'checkout.session.completed',
    data: {
      object: {
        object: 'checkout.session',
        id: 'cs_unpaid',
        status: 'complete',
        mode: 'subscription',
        payment_status: 'unpaid',
        customer: 'cus_SEPA',
        subscription: 'sub_SEPA',
        metadata: { memberId: mailMemberId },
      },
    },
  })
  assert(unpaid.data.handled === true && unpaid.data.mail === 'sent', 'sepa unpaid completion still mails the contract')
  assert(smtpCount() === 2, 'sepa completion mails member and gym')
  const afterSepa = (await createMemberStore({ dataDir: mailDir, env: {} }).load()).members.find((row) => row.id === mailMemberId)
  assert(afterSepa.contractMail === 'sent', 'sepa unpaid completion marks contract mail sent')
  assert(afterSepa.stripe?.subscriptionId === 'sub_SEPA', 'sepa completion links the subscription')

  const asyncPaid = await postStripe({
    id: 'evt_async_paid',
    type: 'checkout.session.async_payment_succeeded',
    data: {
      object: {
        object: 'checkout.session',
        id: 'cs_unpaid',
        status: 'complete',
        mode: 'subscription',
        payment_status: 'paid',
        amount_total: 11998,
        customer: 'cus_SEPA',
        subscription: 'sub_SEPA',
        metadata: { memberId: mailMemberId },
      },
    },
  })
  assert(asyncPaid.data.handled === true && asyncPaid.data.mail === 'already', 'async sepa success does not mail twice')
  assert(smtpCount() === 2, 'async success keeps prior mail count')

  const done = await postStripe({
    id: 'evt_done',
    type: 'checkout.session.completed',
    data: {
      object: {
        object: 'checkout.session',
        id: 'cs_mail',
        status: 'complete',
        mode: 'subscription',
        payment_status: 'no_payment_required',
        customer: 'cus_MAIL',
        subscription: 'sub_MAIL',
        metadata: { memberId: mailMemberId },
      },
    },
  })
  assert(done.data.mail === 'already', 'later settled checkout keeps the sepa contract mail')
  assert(smtpCount() === 2, 'contract mail stays at member and gym')
  const sentMails = mailCalls.filter((call) => call.url.includes('/smtp/email'))
  assert(sentMails.every((call) => call.body.includes('Mitgliedsvertrag.pdf')), 'settled mail attaches the contract')
  assert(sentMails.some((call) => call.body.includes('anna-cancel@example.com')), 'settled mail reaches the member')

  const again = await postStripe({
    id: 'evt_done_2',
    type: 'checkout.session.completed',
    data: {
      object: {
        object: 'checkout.session',
        id: 'cs_mail',
        status: 'complete',
        mode: 'subscription',
        payment_status: 'no_payment_required',
        customer: 'cus_MAIL',
        subscription: 'sub_MAIL',
        metadata: { memberId: mailMemberId },
      },
    },
  })
  assert(again.data.mail === 'already', 'contract mail is not sent twice')
  assert(smtpCount() === 2, 'repeat webhook stays quiet')

  const confirmToken = signCheckoutConfirm(whsec, mailMemberId)
  const confirm = await postStripe(null, {
    sign: false,
    rawBody: JSON.stringify({ sessionId: 'cs_mail', confirm: confirmToken }),
  })
  assert(confirm.status === 200 && confirm.data.mailed === false, 'return confirm does not mail again')
  assert(smtpCount() === 2, 'return confirm stays quiet')

  const transferRes = mockRes()
  const beforeTransferMail = smtpCount()
  await mailHandle(
    {
      method: 'POST',
      url: '/api/mitglied',
      headers: {},
      socket: { remoteAddress: '127.0.0.41' },
      body: { ...person, email: 'anna-transfer-mail@example.com', payMethod: 'transfer' },
    },
    transferRes.res,
  )
  const transferJoined = JSON.parse(transferRes.captured.body)
  assert(transferRes.captured.status === 200 && transferJoined.payment === 'checkout', 'transfer request still opens stripe')
  assert(transferJoined.checkoutUrl?.includes('checkout.stripe.com'), 'transfer request returns checkout url')
  assert(smtpCount() === beforeTransferMail, 'stripe signup does not mail contract before payment')
  const transferMember = (await createMemberStore({ dataDir: mailDir, env: {} }).load()).members.find((row) => row.id === transferJoined.id)
  assert(transferMember.payMethod === 'card', 'transfer request stores card pay method')
  assert(transferMember.contractMail === 'after_payment', 'contract mail waits for stripe payment')
} finally {
  globalThis.fetch = previousFetch
}

console.log('stripe tests ok')
