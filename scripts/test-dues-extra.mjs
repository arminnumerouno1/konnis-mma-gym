import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseBankCsv, matchBankTransactions } from '../server/bank-import.mjs'
import { signupFeeFor, FEE_AFTER_OPENING } from '../server/signup-fee.mjs'
import {
  ensurePayments,
  memberFromSignup,
  openDuesOf,
  setPayment,
  waiveFuturePayments,
} from '../server/member-model.mjs'
import { createMemberStore } from '../server/member-store.mjs'
import { createAdminHandler } from '../server/admin.mjs'
import { applyStripeEvent } from '../server/stripe.mjs'
import { buildCheckoutFields } from '../server/stripe-checkout.mjs'
import { nextDunningStage, runDueReminders } from '../server/dues-cron.mjs'
import { paymentFailedMailHtml } from '../server/membership-mail.mjs'
import { allocateInvoiceNumber, buildReceiptPdf } from '../server/receipt-pdf.mjs'
import {
  applyCollectionFailureFees,
  applyMahnFeesForOpenMonths,
  isSepaCollectionFailure,
  MAHN_FEE_EUR,
  RETURN_FEE_EUR,
} from '../server/collection-fees.mjs'

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

assert(signupFeeFor('2026-11-02', 'standard') === 0, 'fee free on opening day')
assert(signupFeeFor('2026-11-03', 'standard') === FEE_AFTER_OPENING, 'fee after opening')
assert(signupFeeFor('2026-11-03', 'first50') === 0, 'first50 never fee')
assert(signupFeeFor('2026-11-03', 'daypass') === 0, 'daypass never fee')

const withFee = memberFromSignup(
  {
    id: 'fee1',
    status: 'active',
    plan: 'standard',
    planName: 'Standard',
    price: 99.99,
    termMonths: 24,
    fee: 19.99,
    firstName: 'Fee',
    lastName: 'Test',
    birthDate: '1990-01-01',
    email: 'fee@example.com',
    phone: '+49 171 1111111',
    startDate: '2026-11-03',
    payMethod: 'transfer',
    createdAt: '2026-11-03T10:00:00.000Z',
    source: 'online',
  },
  '2026-11-03',
)
const ready = ensurePayments(withFee, '2026-11-03')
assert(ready.payments.some((row) => row.kind === 'fee' && row.amount === 19.99 && row.status === 'open'), 'fee row open')
assert(openDuesOf(ready, '2026-11-03').openRows.some((row) => row.kind === 'fee'), 'fee in open dues')

const checkout = buildCheckoutFields({
  member: { ...withFee, fee: 19.99, stripe: null },
  origin: 'https://www.mma-in-leipzig.de',
  nowMs: Date.parse('2026-11-03T12:00:00+01:00'),
})
assert(checkout.fields['line_items[1][price_data][unit_amount]'] === '1999', 'stripe checkout adds fee line')

const csv = `Buchungstag;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Betrag;Waehrung
01.11.2026;Mitglied Fee Test fee@example.com;Fee Test;99,99;EUR
01.11.2026;Unbekannt;Jemand Anders;50,00;EUR
`
const parsed = parseBankCsv(csv)
assert(parsed.ok && parsed.rows.length === 2, 'csv parses credits')
const monthOpen = setPayment(ready, { period: '2026-11', kind: 'month', status: 'open' }, '2026-11-03')
const matched = matchBankTransactions([monthOpen], parsed.rows, '2026-11-03')
assert(matched.matches.length === 1 && matched.matches[0].email === 'fee@example.com', 'csv matches member by name/mail')
assert(matched.unmatched.length === 1, 'unknown credit unmatched')

assert(paymentFailedMailHtml({ firstName: 'Fee' }, { period: '2026-11', amount: 99.99 }).includes('fehlgeschlagen'), 'fail mail')
assert(
  paymentFailedMailHtml(
    { firstName: 'Fee' },
    { period: '2026-11', amount: 99.99, retryUrl: 'https://billing.stripe.com/p/session/test', retryKind: 'portal' },
  ).includes('billing.stripe.com'),
  'fail mail includes retry link',
)

assert(nextDunningStage([]) === 'reminder', 'first stage reminder')
assert(nextDunningStage([{ stage: 'reminder' }]) === 'mahnung1', 'escalate to mahnung1')
assert(nextDunningStage([{ stage: 'reminder' }, { stage: 'mahnung1' }]) === 'mahnung2', 'escalate to mahnung2')
assert(nextDunningStage([{ stage: 'mahnung2' }]) === 'mahnung2', 'stay on mahnung2')

const pauseBase = memberFromSignup(
  {
    id: 'pause1',
    status: 'active',
    plan: 'standard',
    planName: 'Standard',
    price: 99.99,
    termMonths: 24,
    fee: 0,
    firstName: 'Pause',
    lastName: 'Person',
    birthDate: '1990-01-01',
    email: 'pause@example.com',
    phone: '+49 171 0001111',
    startDate: '2026-09-01',
    payMethod: 'transfer',
    createdAt: '2026-08-01T10:00:00.000Z',
    source: 'admin',
  },
  '2026-11-05',
)
const paused = waiveFuturePayments({ ...pauseBase, status: 'paused' }, '2026-11-05')
assert(
  paused.payments.some((row) => row.period === '2026-12' && row.status === 'waived'),
  'future month waived on pause',
)
assert(
  paused.payments.find((row) => row.period === '2026-11')?.status !== 'waived' ||
    paused.payments.find((row) => row.period === '2026-11')?.status === 'open' ||
    paused.payments.find((row) => row.period === '2026-11')?.status === 'paid',
  'current month not force-waived as future',
)

const seqDb = { invoiceYear: null, invoiceSeq: 0 }
assert(allocateInvoiceNumber(seqDb, '2026-11-05') === 'KONNI-2026-00001', 'first receipt number')
assert(allocateInvoiceNumber(seqDb, '2026-11-05') === 'KONNI-2026-00002', 'second receipt number')
const receiptBytes = await buildReceiptPdf(
  { firstName: 'Fee', lastName: 'Test', planName: 'Standard', email: 'fee@example.com' },
  { period: '2026-11', kind: 'month', amount: 99.99, status: 'paid', paidAt: '2026-11-05T10:00:00.000Z' },
  { number: 'KONNI-2026-00001' },
)
assert(receiptBytes.byteLength > 500, 'receipt pdf bytes')

const failMails = []
const db = { members: [{ ...monthOpen, stripe: { customerId: 'cus_fail' } }] }
const failed = applyStripeEvent(
  db,
  {
    type: 'invoice.payment_failed',
    data: {
      object: {
        object: 'invoice',
        id: 'in_fail',
        customer: 'cus_fail',
        amount_due: 9999,
        lines: { data: [{ period: { start: Math.floor(Date.parse('2026-11-01T00:00:00+01:00') / 1000) } }] },
      },
    },
  },
  '2026-11-05',
)
assert(failed.handled && failed.status === 'failed', 'stripe fail applied')

const tmp = mkdtempSync(join(tmpdir(), 'konni-dues-extra-'))
const store = createMemberStore({ dataDir: tmp, env: {} })
await store.update((data) => {
  data.members.push({
    ...monthOpen,
    payMethod: 'transfer',
    reminders: [],
  })
  return data
})
const cron = await runDueReminders({
  store,
  env: { BREVO_API_KEY: 'x' },
  today: '2026-11-05',
  sendReminder: async (_env, record, opts) => {
    failMails.push({ email: record.email, ...opts })
    return 'sent'
  },
})
assert(cron.sent === 1 && failMails.length === 1, 'due reminder cron sends once')

const secret = 'dues-extra-secret'
const handle = createAdminHandler({
  dataDir: tmp,
  env: { ADMIN_SECRET: secret, BREVO_API_KEY: 'x' },
  sendReminder: async () => 'sent',
})
function mockRes() {
  const captured = { status: 0, body: '', headers: {} }
  const res = {
    get headersSent() {
      return captured.status !== 0
    },
    statusCode: 0,
    setHeader(key, value) {
      captured.headers[String(key).toLowerCase()] = value
    },
    end(payload) {
      captured.status = this.statusCode
      captured.body = String(payload ?? '')
    },
  }
  return { res, captured }
}
async function call(req) {
  const { res, captured } = mockRes()
  await handle(req, res)
  return { status: captured.status, data: captured.body ? JSON.parse(captured.body) : {}, headers: captured.headers }
}
const login = await call({
  method: 'POST',
  url: '/api/admin',
  headers: {},
  socket: { remoteAddress: '10.0.0.90' },
  body: { action: 'login', password: secret },
})
const cookie = String(login.headers['set-cookie'] || '')
const preview = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.90' },
  body: { action: 'bankImportPreview', csv },
})
assert(preview.status === 200 && preview.data.matches?.length >= 1, 'admin bank preview')

const receiptIssue = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.90' },
  body: {
    action: 'issueReceipt',
    id: monthOpen.id,
    period: '2026-11',
    kind: 'month',
  },
})
assert(receiptIssue.status === 400, 'receipt needs paid status first')

const paidForReceipt = setPayment(monthOpen, { period: '2026-11', kind: 'month', status: 'paid' }, '2026-11-03')
await store.update((db) => {
  const index = db.members.findIndex((row) => row.id === paidForReceipt.id)
  if (index >= 0) {
    db.members[index] = { ...paidForReceipt, reminders: db.members[index].reminders ?? [] }
  } else db.members.push(paidForReceipt)
  return db
})
const receiptOk = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.90' },
  body: { action: 'issueReceipt', id: paidForReceipt.id, period: '2026-11', kind: 'month' },
})
assert(receiptOk.status === 200 && String(receiptOk.data.number || '').startsWith('KONNI-'), 'issue receipt number')

const cron2 = await runDueReminders({
  store,
  env: { BREVO_API_KEY: 'x' },
  today: '2026-11-05',
  sendReminder: async () => 'sent',
})
assert(cron2.sent === 0, 'cooldown blocks immediate second cron')
await store.update((db) => {
  const index = db.members.findIndex((row) => row.email === 'fee@example.com')
  if (index < 0) return db
  const row = db.members[index]
  db.members[index] = {
    ...row,
    payments: setPayment(row, { period: '2026-10', kind: 'month', status: 'open' }, '2026-11-05').payments,
    reminders: [{ at: '2026-10-01T10:00:00.000Z', stage: 'reminder', periods: ['2026-10'], amount: 99.99 }],
  }
  return db
})
const escalated = await runDueReminders({
  store,
  env: { BREVO_API_KEY: 'x' },
  today: '2026-11-05',
  sendReminder: async (_env, _record, opts) => {
    failMails.push({ stage: opts.stage })
    return 'sent'
  },
})
assert(escalated.sent >= 1 && escalated.byStage?.mahnung1 >= 1, 'cron escalates to mahnung1')

const feeMember = ensurePayments(
  {
    ...withFee,
    id: 'fee-stripe-1',
    email: 'fee-stripe@example.com',
    stripe: { customerId: 'cus_fee_invoice' },
  },
  '2026-11-05',
)
assert(feeMember.payments.some((row) => row.kind === 'fee' && row.status === 'open'), 'fee starts open')
const feeInvoiceDb = { members: [{ ...feeMember }] }
const feeInvoice = applyStripeEvent(
  feeInvoiceDb,
  {
    type: 'invoice.paid',
    data: {
      object: {
        object: 'invoice',
        id: 'in_fee_combo',
        number: 'INV-FEE',
        customer: 'cus_fee_invoice',
        amount_due: 8731,
        status: 'paid',
        paid: true,
        lines: {
          data: [
            {
              amount: 6732,
              description: 'KONNI MMA GYM · Slow Start Tarif',
              period: { start: Math.floor(Date.parse('2026-11-05T00:00:00+01:00') / 1000) },
            },
            {
              amount: 1999,
              description: 'KONNI MMA GYM · Aufnahmegebühr',
              period: { start: Math.floor(Date.parse('2026-11-05T00:00:00+01:00') / 1000) },
            },
          ],
        },
      },
    },
  },
  '2026-11-05',
)
assert(feeInvoice.handled && feeInvoice.status === 'paid' && feeInvoice.feePaid === true, 'invoice marks fee paid')
const afterFee = feeInvoiceDb.members[0]
const feeRow = afterFee.payments.find((row) => row.kind === 'fee')
const monthRow = afterFee.payments.find((row) => row.kind === 'month' && row.period === '2026-11')
assert(feeRow?.status === 'paid' && feeRow.amount === 19.99, 'fee payment closed from invoice')
assert(monthRow?.status === 'paid' && monthRow.amount === 67.32, 'month amount excludes fee')

// Fee line first (Stripe often orders Aufnahmegebühr above the proration line).
const feeFirstDb = {
  members: [
    ensurePayments(
      {
        ...withFee,
        id: 'fee-first-1',
        email: 'fee-first@example.com',
        stripe: { customerId: 'cus_fee_first' },
      },
      '2026-11-17',
    ),
  ],
}
const feeFirst = applyStripeEvent(
  feeFirstDb,
  {
    type: 'invoice.paid',
    data: {
      object: {
        object: 'invoice',
        id: 'in_fee_first',
        number: 'INV-FEE-FIRST',
        customer: 'cus_fee_first',
        amount_due: 5517,
        status: 'paid',
        paid: true,
        lines: {
          data: [
            {
              amount: 1999,
              description: 'KONNI MMA GYM · Aufnahmegebühr',
              period: { start: Math.floor(Date.parse('2026-11-17T19:00:00+01:00') / 1000) },
            },
            {
              amount: 3518,
              description: 'Zeit auf KONNI MMA GYM · Slow Start Tarif vom 17 Nov 2026 bis 30 Nov 2026',
              period: {
                start: Math.floor(Date.parse('2026-11-17T19:00:00+01:00') / 1000),
                end: Math.floor(Date.parse('2026-12-01T00:00:00+01:00') / 1000),
              },
            },
          ],
        },
      },
    },
  },
  '2026-11-17',
)
assert(feeFirst.handled && feeFirst.period === '2026-11', 'fee-first invoice uses membership period')
const afterFeeFirst = feeFirstDb.members[0]
assert(
  afterFeeFirst.payments.find((row) => row.kind === 'month' && row.period === '2026-11')?.amount === 35.18,
  'fee-first invoice keeps prorated month amount',
)
assert(afterFeeFirst.payments.find((row) => row.kind === 'fee')?.status === 'paid', 'fee-first invoice pays fee')

// Paid Checkout must mark fee + prorated month even if invoice.paid never arrives.
const checkoutProrateMember = ensurePayments(
  {
    ...withFee,
    id: 'checkout-prorate-1',
    email: 'checkout-prorate@example.com',
    fee: 19.99,
  },
  '2026-11-17',
)
const checkoutProrateDb = { members: [{ ...checkoutProrateMember }] }
const checkoutProrate = applyStripeEvent(
  checkoutProrateDb,
  {
    type: 'checkout.session.completed',
    data: {
      object: {
        object: 'checkout.session',
        id: 'cs_prorate_paid',
        mode: 'subscription',
        payment_status: 'paid',
        amount_total: 5517,
        created: Math.floor(Date.parse('2026-11-17T19:20:00+01:00') / 1000),
        customer: 'cus_prorate',
        subscription: 'sub_prorate',
        metadata: { memberId: 'checkout-prorate-1' },
        client_reference_id: 'checkout-prorate-1',
      },
    },
  },
  '2026-11-17',
)
assert(checkoutProrate.handled === true, 'paid prorate checkout is handled')
const afterCheckoutProrate = checkoutProrateDb.members[0]
assert(afterCheckoutProrate.stripe?.subscriptionId === 'sub_prorate', 'prorate checkout links subscription')
assert(
  afterCheckoutProrate.payments.find((row) => row.kind === 'fee')?.status === 'paid',
  'prorate checkout marks fee paid',
)
assert(
  afterCheckoutProrate.payments.find((row) => row.kind === 'month' && row.period === '2026-11')?.status === 'paid' &&
    afterCheckoutProrate.payments.find((row) => row.kind === 'month' && row.period === '2026-11')?.amount === 35.18,
  'prorate checkout marks November paid at Stripe amount',
)

const reopen = applyStripeEvent(
  checkoutProrateDb,
  {
    type: 'invoice.finalized',
    data: {
      object: {
        object: 'invoice',
        id: 'in_prorate_late',
        customer: 'cus_prorate',
        amount_due: 5517,
        status: 'open',
        lines: {
          data: [
            {
              amount: 3518,
              description: 'KONNI MMA GYM · Slow Start Tarif',
              period: { start: Math.floor(Date.parse('2026-11-17T19:00:00+01:00') / 1000) },
            },
          ],
        },
      },
    },
  },
  '2026-11-17',
)
assert(reopen.handled && reopen.status === 'paid', 'late open invoice does not reopen paid month')
assert(
  checkoutProrateDb.members[0].payments.find((row) => row.kind === 'month' && row.period === '2026-11')?.status ===
    'paid',
  'November stays paid after late finalized',
)

{
  const base = memberFromSignup(
    {
      id: 'fee-fail-1',
      status: 'active',
      plan: 'standard',
      planName: 'Standard',
      price: 99.99,
      termMonths: 24,
      fee: 0,
      firstName: 'Fail',
      lastName: 'Sepa',
      email: 'fail-sepa@example.com',
      phone: '01700000001',
      startDate: '2026-11-01',
      payMethod: 'card',
      stripe: { customerId: 'cus_fail_sepa', collection: 'sepa' },
    },
    '2026-11-01',
  )
  const beforeStart = applyCollectionFailureFees(
    setPayment(base, { period: '2026-12', kind: 'month', status: 'failed' }, '2026-12-05'),
    { period: '2026-12', sepa: true, source: 'stripe', ref: 'in_before' },
    '2026-12-05',
  )
  assert(beforeStart.added.length === 0, 'no collection fees before January 2027')

  const withOpenMonth = setPayment(base, { period: '2027-01', kind: 'month', status: 'failed' }, '2027-01-05')
  assert(isSepaCollectionFailure(withOpenMonth), 'sepa collection detected from member stripe.collection')

  const once = applyCollectionFailureFees(
    withOpenMonth,
    { period: '2027-01', sepa: true, source: 'stripe', ref: 'in_fail_1' },
    '2027-01-05',
  )
  assert(once.added.length === 2, 'sepa fail adds mahn + return fee')
  assert(
    once.member.payments.some((row) => row.kind === 'mahnfee' && row.period === '2027-01' && row.amount === MAHN_FEE_EUR),
    'mahnfee 5€ open',
  )
  assert(
    once.member.payments.some(
      (row) => row.kind === 'returnfee' && row.period === '2027-01' && row.amount === RETURN_FEE_EUR,
    ),
    'returnfee 10€ open',
  )
  const again = applyCollectionFailureFees(
    once.member,
    { period: '2027-01', sepa: true, source: 'stripe', ref: 'in_fail_2' },
    '2027-01-06',
  )
  assert(again.added.length === 0, 'fees are idempotent per month')

  const cardOnly = applyCollectionFailureFees(
    setPayment(
      { ...base, id: 'fee-fail-card', stripe: { customerId: 'cus_fail_card', collection: 'card' }, payMethod: 'card' },
      { period: '2027-01', kind: 'month', status: 'failed' },
      '2027-01-05',
    ),
    { period: '2027-01', sepa: false, source: 'stripe' },
    '2027-01-05',
  )
  assert(cardOnly.added.length === 1 && cardOnly.added[0].kind === 'mahnfee', 'card fail only mahnfee')

  const transfer = memberFromSignup(
    {
      id: 'fee-mahn-transfer',
      status: 'active',
      plan: 'standard',
      planName: 'Standard',
      price: 99.99,
      termMonths: 24,
      fee: 0,
      firstName: 'Ueber',
      lastName: 'Weiser',
      email: 'transfer-mahn@example.com',
      phone: '01700000002',
      startDate: '2026-10-01',
      payMethod: 'transfer',
    },
    '2026-10-01',
  )
  const transferOpen = setPayment(transfer, { period: '2027-01', kind: 'month', status: 'open' }, '2027-01-15')
  const mahnung = applyMahnFeesForOpenMonths(
    transferOpen,
    { periods: ['2026-12', '2027-01'], source: 'mahnung', ref: 'mahnung1' },
    '2027-01-15',
  )
  assert(
    mahnung.added.length === 1 &&
      mahnung.member.payments.some(
        (row) => row.kind === 'mahnfee' && row.period === '2027-01' && row.amount === MAHN_FEE_EUR,
      ),
    'mahnung adds 5€ only for months from January 2027',
  )
  assert(
    !mahnung.member.payments.some((row) => row.kind === 'returnfee'),
    'transfer mahnung has no return fee',
  )

  const failHtml = paymentFailedMailHtml(once.member, {
    period: '2027-01',
    amount: 99.99,
    fees: once.added,
    feesTotal: 15,
  })
  assert(failHtml.includes('Mahngebühr') && failHtml.includes('Rücklastschriftgebühr'), 'fail mail lists fees')
  assert(failHtml.includes('5,00€') && failHtml.includes('10,00€'), 'fail mail shows fee amounts')
}

console.log('dues extra tests ok')
