import { createHmac } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { Readable } from 'node:stream'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addMonthsIso,
  cancelDeadlineDate,
  cancelInfo,
  bankMissing,
  isoDate,
  isValidIban,
  memberFromSignup,
  payRail,
  payStatusThisMonth,
  setPayment,
  termEndDate,
} from '../server/member-model.mjs'
import { createMemberStore, ingestSignup } from '../server/member-store.mjs'
import { createAdminHandler } from '../server/admin.mjs'
import { payLinkMailHtml, reminderMailHtml, reminderMailSubject } from '../server/membership-mail.mjs'
import { openDuesOf } from '../server/member-model.mjs'
import { createStripeHandler } from '../server/stripe.mjs'
import { toSuggestions } from '../server/address.mjs'
import { createMembershipHandler } from '../server/membership.mjs'
import { buildReport } from '../server/member-report.mjs'
import { snapshotMonth } from '../src/admin/snapshot.ts'

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

assert(termEndDate('2026-11-02', 24) === '2028-11-01', '24 month term end')
assert(cancelDeadlineDate('2026-11-02', 24) === '2028-10-01', '24 month cancel deadline')
assert(termEndDate('2026-11-02', 12) === '2027-11-01', '12 month term end')
assert(addMonthsIso('2026-01-31', 1) === '2026-02-28', 'month clamp')
assert(payRail({ payMethod: 'card', stripe: { collection: 'sepa' } }) === 'sepa', 'sepa collection filters separately')
assert(payRail({ payMethod: 'card' }) === 'card', 'card without collection stays card')
assert(payRail({ payMethod: 'transfer', stripe: { collection: 'sepa' } }) === 'transfer', 'transfer wins over sepa')

const standard = memberFromSignup({
  id: 'm1',
  status: 'active',
  plan: 'standard',
  planName: 'Standard',
  price: 99.99,
  termMonths: 24,
  fee: 0,
  firstName: 'Anna',
  lastName: 'Müller',
  birthDate: '1994-04-12',
  email: 'anna@example.com',
  phone: '+49 171 1234567',
  startDate: '2026-11-02',
  createdAt: '2026-09-29T10:00:00.000Z',
  source: 'online',
})

const beforeOpen = cancelInfo(standard, '2026-12-01')
assert(beforeOpen.canCancelNow === true, 'can cancel during window')
assert(beforeOpen.nextEnd === '2028-11-01', 'next end is term end')
assert(beforeOpen.deadline === '2028-10-01', 'deadline')

const locked = cancelInfo(standard, '2028-10-15')
assert(locked.canCancelNow === false, 'missed min-term cancel')

const rolling = cancelInfo(standard, '2028-11-15')
assert(rolling.canCancelNow === true, 'rolling after term')
assert(rolling.nextEnd === '2028-12-15', 'one month notice')

const day = memberFromSignup({
  id: 'd1',
  plan: 'daypass',
  planName: 'Day Pass',
  price: 19.99,
  termMonths: null,
  firstName: 'Ben',
  lastName: 'Berg',
  email: 'ben@example.com',
  phone: '+49 171 7654321',
  visitDay: '2026-11-03',
  createdAt: '2026-09-29T10:00:00.000Z',
})
assert(day.startDate === '2026-11-03', 'day start is visit day')
assert(payStatusThisMonth(day, '2026-11-03') === 'open', 'day pass unpaid')
const paidDay = setPayment(day, { period: '2026-11-03', kind: 'day', status: 'paid' }, '2026-11-03')
assert(payStatusThisMonth(paidDay, '2026-11-03') === 'paid', 'day pass paid')

const FORM_STARTED = Date.now() - 15_000
const tmp = mkdtempSync(join(tmpdir(), 'konni-admin-'))
const store = createMemberStore({ dataDir: tmp, env: {} })
await ingestSignup(store, standard)
const loaded = await store.load()
assert(loaded.members.length === 1, 'ingested')
assert(loaded.members[0].email === 'anna@example.com', 'email kept')

const secret = 'test-admin-secret-key'
const handle = createAdminHandler({ dataDir: tmp, env: { ADMIN_SECRET: secret } })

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

const denied = await call({
  method: 'GET',
  url: '/api/admin',
  headers: { cookie: '' },
  socket: { remoteAddress: '127.0.0.1' },
})
assert(denied.status === 401 && denied.data.error === 'auth', 'admin needs login')

const badLogin = await call({
  method: 'POST',
  url: '/api/admin',
  headers: {},
  socket: { remoteAddress: '10.0.0.2' },
  body: { action: 'login', password: 'nope-nope-nope-nope' },
})
assert(badLogin.status === 403, 'bad password')

const login = await call({
  method: 'POST',
  url: '/api/admin',
  headers: {},
  socket: { remoteAddress: '10.0.0.3' },
  body: { action: 'login', password: secret },
})
assert(login.status === 200 && login.data.ok, 'login ok')
const cookie = String(login.headers['set-cookie'] || '')
assert(cookie.includes('konni_admin='), 'session cookie')

const list = await call({
  method: 'GET',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
})
assert(list.status === 200 && list.data.members.length === 1, 'lists ingested member')
assert(list.data.members[0].cancel.deadline === '2028-10-01', 'list has cancel date')

const DESK_PHOTO = `data:image/jpeg;base64,${'E'.repeat(80)}`
const noPhoto = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
  body: {
    action: 'create',
    plan: 'flex',
    firstName: 'Ohne',
    lastName: 'Foto',
    birthDate: '1990-02-02',
    email: 'ohne.foto@example.com',
    phone: '+49 171 0000001',
    street: 'Wittenberger Straße 15, Aufgang B',
    zip: '04129',
    city: 'Leipzig',
    startDate: '2026-11-02',
  },
})
assert(noPhoto.status === 400 && noPhoto.data.error === 'photo', 'desk create requires a portrait')

const created = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
  body: {
    action: 'create',
    plan: 'flex',
    firstName: 'Clara',
    lastName: 'Koch',
    birthDate: '1990-02-02',
    email: 'clara@example.com',
    phone: '+49 171 1112233',
    street: 'Wittenberger Straße 15, Aufgang B',
    zip: '04129',
    city: 'Leipzig',
    startDate: '2026-11-02',
    photoData: DESK_PHOTO,
  },
})
assert(created.status === 200 && created.data.member.plan === 'flex', 'desk create')
assert(created.data.member.photoData?.startsWith('data:image/'), 'desk create stores the portrait')
const createdAgain = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
  body: {
    action: 'create',
    plan: 'standard',
    firstName: 'Clara',
    lastName: 'Koch',
    birthDate: '1990-02-02',
    email: 'Clara@example.com',
    phone: '+49 171 1112233',
    street: 'Wittenberger Straße 15, Aufgang B',
    zip: '04129',
    city: 'Leipzig',
    startDate: '2026-11-02',
    photoData: DESK_PHOTO,
  },
})
assert(createdAgain.status === 409 && createdAgain.data.error === 'duplicate', 'desk refuses a second signup for the same email')
assert(created.data.member.cancel.termEnd === '2027-11-01', 'flex term')

const deskTransfer = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
  body: {
    action: 'create',
    plan: 'standard',
    payMethod: 'transfer',
    firstName: 'Lina',
    lastName: 'Berg',
    birthDate: '1992-08-08',
    email: 'lina.berg@example.com',
    phone: '+49 171 3030405',
    street: 'Wittenberger Straße 15, Aufgang B',
    zip: '04129',
    city: 'Leipzig',
    startDate: '2026-11-02',
    photoData: DESK_PHOTO,
  },
})
assert(deskTransfer.status === 200 && deskTransfer.data.member.payMethod === 'card', 'desk create ignores transfer and uses stripe')
assert(!deskTransfer.data.member.transfer, 'desk create does not store transfer notice')
assert(!deskTransfer.data.member.docs?.payment, 'desk create has no bank transfer pdf')
assert(!deskTransfer.data.member.docs?.contract, 'desk contract stays for the signed paper upload')
const deskList = await call({ method: 'GET', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.3' } })
const lina = deskList.data.members.find((row) => row.email === 'lina.berg@example.com')
assert(lina && lina.payMethod === 'card', 'desk member is stored as card')

const pay = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
  body: {
    action: 'pay',
    id: created.data.member.id,
    period: '2026-11',
    kind: 'month',
    status: 'paid',
  },
})
assert(pay.status === 200, 'mark paid')
assert(pay.data.member.payments.some((row) => row.status === 'paid'), 'has paid row')

assert(isValidIban('DE89 3704 0044 0532 0130 00'), 'valid iban')
assert(!isValidIban('DE89 3704 0044 0532 0130 01'), 'checksum iban')
assert(!isValidIban('DE89370400440532'), 'short iban')

async function post(body) {
  const next = body?.action === 'create' && !body.photoData ? { ...body, photoData: DESK_PHOTO } : body
  return await call({ method: 'POST', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.3' }, body: next })
}

const badIban = await post({
  action: 'create',
  plan: 'standard',
  firstName: 'Dora',
  lastName: 'Lang',
  birthDate: '1992-03-03',
  email: 'dora@example.com',
  phone: '+49 171 2223344',
  bank: { iban: 'DE00 1234', holder: 'Dora Lang' },
})
assert(badIban.status === 400 && badIban.data.error === 'iban', 'rejects bad iban')

const withBank = await post({
  action: 'create',
  plan: 'standard',
  firstName: 'Dora',
  lastName: 'Lang',
  birthDate: '1992-03-03',
  email: 'dora@example.com',
  phone: '+49 171 2223344',
  photoData: 'data:image/jpeg;base64,AAAA',
  bank: { iban: 'de89 3704 0044 0532 0130 00', holder: '', mandateSigned: true },
})
assert(withBank.status === 200, 'desk create with bank')
assert(withBank.data.member.bank.iban === 'DE89370400440532013000', 'iban normalized')
assert(withBank.data.member.bank.holder === 'Dora Lang', 'holder defaults to member')
assert(withBank.data.member.bank.mandateRef.startsWith('KONNI-'), 'mandate ref')
assert(withBank.data.member.photoData.startsWith('data:image/'), 'photo stored on create')

const kidNoGuardian = await post({
  action: 'create',
  plan: 'flex',
  firstName: 'Emil',
  lastName: 'Kurz',
  birthDate: '2012-05-05',
  email: 'emil@example.com',
  phone: '+49 171 3334455',
})
assert(kidNoGuardian.status === 400 && kidNoGuardian.data.error === 'guardian', 'minor needs guardian')

const kid = await post({
  action: 'create',
  plan: 'flex',
  firstName: 'Emil',
  lastName: 'Kurz',
  birthDate: '2012-05-05',
  email: 'emil@example.com',
  phone: '+49 171 3334455',
  guardian: { name: 'Sabine Kurz', relation: 'Mutter', phone: '+49 171 9998877', email: '', signed: false },
  bank: { iban: 'DE89370400440532013000', mandateSigned: false },
})
assert(kid.status === 200 && kid.data.member.status === 'received', 'unsigned minor waits')
assert(kid.data.member.bank.holder === 'Sabine Kurz', 'minor holder defaults to guardian')

const kidList = await call({ method: 'GET', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.3' } })
const kidRow = kidList.data.members.find((row) => row.id === kid.data.member.id)
assert(kidRow.guardianMissing && kidRow.bankMissing, 'list flags missing guardian and mandate')
assert(kidList.data.stats.todo >= 1, 'todo stat')

const u18Only = await call({
  method: 'GET',
  url: '/api/admin?age=u18',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
})
assert(u18Only.status === 200 && u18Only.data.members.length >= 1, 'u18 filter returns rows')
assert(u18Only.data.members.every((row) => row.minor), 'u18 filter only minors')
assert(u18Only.data.members[0].id === kid.data.member.id, 'newest member first by default')

const adultOnly = await call({
  method: 'GET',
  url: '/api/admin?age=adult',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
})
assert(adultOnly.status === 200 && adultOnly.data.members.every((row) => !row.minor), 'adult filter excludes minors')

const byName = await call({
  method: 'GET',
  url: '/api/admin?sort=name',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
})
assert(byName.status === 200 && byName.data.members.length >= 2, 'name sort has rows')
const nameOrder = byName.data.members.map((row) => row.lastName)
assert(
  nameOrder.slice().sort((a, b) => a.localeCompare(b, 'de')).join('|') === nameOrder.join('|'),
  'name sort is A-Z by last name',
)

const signed = await post({
  action: 'update',
  id: kid.data.member.id,
  guardian: { name: 'Sabine Kurz', relation: 'Mutter', phone: '+49 171 9998877', idChecked: true, signed: true },
})
assert(signed.status === 200 && signed.data.member.status === 'active', 'signed guardian activates')
assert(signed.data.member.guardian.signedVia === 'paper', 'paper signature')

const pdfCall = await (async () => {
  const { res, captured } = mockRes()
  const chunks = []
  res.end = function end(payload) {
    captured.status = this.statusCode
    chunks.push(payload)
  }
  await handle(
    {
      method: 'GET',
      url: `/api/admin?id=${kid.data.member.id}&pdf=contract`,
      headers: { cookie },
      socket: { remoteAddress: '10.0.0.3' },
    },
    res,
  )
  return { status: captured.status, type: captured.headers['content-type'], bytes: Buffer.from(chunks[0]) }
})()
assert(pdfCall.status === 200 && pdfCall.type === 'application/pdf', 'contract pdf served')
assert(pdfCall.bytes.subarray(0, 5).toString() === '%PDF-', 'pdf bytes')

const whsec = 'whsec_test_secret'
const stripeHandle = createStripeHandler({ dataDir: tmp, env: { STRIPE_WEBHOOK_SECRET: whsec } })

async function stripeCall(event, { sign = true } = {}) {
  const raw = JSON.stringify(event)
  const t = Math.floor(Date.now() / 1000)
  const sig = createHmac('sha256', whsec).update(`${t}.${raw}`).digest('hex')
  const { res, captured } = mockRes()
  const req = {
    method: 'POST',
    headers: { 'stripe-signature': sign ? `t=${t},v1=${sig}` : `t=${t},v1=bad` },
    rawBody: raw,
  }
  await stripeHandle(req, res)
  return { status: captured.status, data: JSON.parse(captured.body) }
}

const nov = Math.floor(Date.UTC(2026, 10, 1, 0, 0, 0) / 1000)
const invoice = (type, extra = {}) => ({
  id: 'evt_1',
  type,
  data: {
    object: {
      object: 'invoice',
      id: 'in_1',
      customer: 'cus_TEST123456',
      customer_email: 'dora@example.com',
      amount_due: 9999,
      lines: { data: [{ period: { start: nov } }] },
      ...extra,
    },
  },
})

const unsigned = await stripeCall(invoice('invoice.paid'), { sign: false })
assert(unsigned.status === 400, 'stripe rejects bad signature')

const failed = await stripeCall(invoice('invoice.payment_failed'))
assert(failed.status === 200 && failed.data.handled && failed.data.status === 'failed', 'stripe failed by email')
const afterFail = (await store.load()).members.find((row) => row.id === withBank.data.member.id)
assert(afterFail.stripe.customerId === 'cus_TEST123456', 'stripe customer linked')
assert(afterFail.payments.find((row) => row.period === '2026-11').status === 'failed', 'month red')

const paidEvt = await stripeCall(invoice('invoice.paid', { customer_email: 'other@example.com' }))
assert(paidEvt.data.handled && paidEvt.data.memberId === withBank.data.member.id, 'matched by customer id')
const afterPaid = (await store.load()).members.find((row) => row.id === withBank.data.member.id)
const novRow = afterPaid.payments.find((row) => row.period === '2026-11')
assert(novRow.status === 'paid' && novRow.source === 'stripe' && novRow.ref === 'in_1', 'month green via stripe')

const late = await stripeCall(invoice('invoice.finalized'))
assert(late.data.status === 'paid', 'late finalized does not reopen paid month')

// Fresh member: checkout often emits invoice.finalized with status already "paid".
const paidAtFinalize = await post({
  action: 'create',
  plan: 'standard',
  firstName: 'Paid',
  lastName: 'Finalize',
  birthDate: '1990-01-01',
  email: 'paid-finalize@example.com',
  phone: '+49 171 0000011',
  payMethod: 'card',
  startDate: '2026-11-01',
  bank: { iban: 'DE89370400440532013000', mandateSigned: true },
})
assert(paidAtFinalize.status === 200, `create member for paid-finalize case (${paidAtFinalize.data?.error || paidAtFinalize.status})`)
const finalizePaidEvt = await stripeCall(
  invoice('invoice.finalized', {
    id: 'in_paid_finalize',
    status: 'paid',
    paid: true,
    number: 'GND-PAID',
    customer: 'cus_PAIDFINALIZE',
    customer_email: 'paid-finalize@example.com',
    amount_due: 9999,
  }),
)
assert(finalizePaidEvt.data.handled && finalizePaidEvt.data.status === 'paid', 'finalized+paid invoice marks month paid')
const afterFinalizePaid = (await store.load()).members.find((row) => row.id === paidAtFinalize.data.member.id)
assert(
  afterFinalizePaid.payments.find((row) => row.period === '2026-11')?.status === 'paid',
  'month green when finalized arrives already paid',
)

const nobody = await stripeCall(invoice('invoice.paid', { customer: 'cus_NOBODY0000', customer_email: 'x@example.com' }))
assert(nobody.status === 200 && nobody.data.reason === 'unmatched', 'unmatched invoice acknowledged')

const sessionEvt = await stripeCall({
  id: 'evt_cs',
  type: 'checkout.session.completed',
  data: {
    object: {
      object: 'checkout.session',
      id: 'cs_1',
      mode: 'subscription',
      payment_status: 'no_payment_required',
      customer: 'cus_TEST123456',
      subscription: 'sub_NOVEMBER',
      client_reference_id: withBank.data.member.id,
      metadata: { memberId: withBank.data.member.id },
    },
  },
})
assert(sessionEvt.data.handled && sessionEvt.data.charged === false, 'checkout links without charging')
const afterSession = (await store.load()).members.find((row) => row.id === withBank.data.member.id)
assert(afterSession.stripe.subscriptionId === 'sub_NOVEMBER', 'subscription stored')
assert(afterSession.payments.find((row) => row.period === '2026-11').status === 'paid', 'november stays as the invoice left it')

async function rawCall({ method, url, headers = {}, bytes }) {
  const req = bytes ? Readable.from([bytes]) : Readable.from([])
  Object.assign(req, { method, url, headers: { cookie, ...headers }, socket: { remoteAddress: '10.0.0.3' } })
  const { res, captured } = mockRes()
  const chunks = []
  res.end = function end(payload) {
    captured.status = this.statusCode
    chunks.push(payload)
  }
  await handle(req, res)
  const buf = chunks[0] == null ? Buffer.alloc(0) : Buffer.from(chunks[0])
  const isJson = String(captured.headers['content-type'] ?? '').includes('json')
  return { status: captured.status, headers: captured.headers, bytes: buf, data: isJson ? JSON.parse(buf.toString()) : null }
}

const pdfBytes = Buffer.from('%PDF-1.4\n% test contract\n')
const doraId = withBank.data.member.id
const beforeDocs = await call({ method: 'GET', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.3' } })
assert(beforeDocs.data.members.find((row) => row.id === doraId).contractMissing, 'desk member flags missing contract')

const fakePdf = await rawCall({
  method: 'POST',
  url: `/api/admin?upload=contract&id=${doraId}`,
  headers: { 'content-type': 'application/pdf' },
  bytes: Buffer.from('<html>nope</html>'),
})
assert(fakePdf.status === 400 && fakePdf.data.error === 'doctype', 'rejects fake pdf')

const upContract = await rawCall({
  method: 'POST',
  url: `/api/admin?upload=contract&id=${doraId}`,
  headers: { 'content-type': 'application/pdf', 'x-file-name': encodeURIComponent('Vertrag Dora.pdf') },
  bytes: pdfBytes,
})
assert(upContract.status === 200 && upContract.data.member.docs.contract.name === 'Vertrag Dora.pdf', 'contract uploaded')

const upSepa = await rawCall({
  method: 'POST',
  url: `/api/admin?upload=sepa&id=${doraId}`,
  headers: { 'content-type': 'image/jpeg' },
  bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
})
assert(upSepa.status === 200 && upSepa.data.member.docs.sepa.type === 'image/jpeg', 'sepa uploaded')

const afterDocs = await call({ method: 'GET', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.3' } })
assert(!afterDocs.data.members.find((row) => row.id === doraId).contractMissing, 'contract flag cleared')

const download = await rawCall({ method: 'GET', url: `/api/admin?id=${doraId}&doc=contract` })
assert(download.status === 200 && download.headers['content-type'] === 'application/pdf', 'doc download type')
assert(download.bytes.equals(pdfBytes), 'doc bytes roundtrip')

const noCookie = await (async () => {
  const req = Readable.from([pdfBytes])
  Object.assign(req, { method: 'POST', url: `/api/admin?upload=contract&id=${doraId}`, headers: { 'content-type': 'application/pdf' }, socket: {} })
  const { res, captured } = mockRes()
  await handle(req, res)
  return captured.status
})()
assert(noCookie === 401, 'upload needs login')

const replaced = await rawCall({
  method: 'POST',
  url: `/api/admin?upload=contract&id=${doraId}`,
  headers: { 'content-type': 'application/pdf' },
  bytes: Buffer.from('%PDF-1.7\n% second\n'),
})
assert(replaced.data.member.docs.contract.path !== upContract.data.member.docs.contract.path, 'replace makes new file')
const oldGone = await createMemberStore({ dataDir: tmp, env: {} }).getDoc(upContract.data.member.docs.contract.path)
assert(oldGone === null, 'replaced file removed')

const delDoc = await post({ action: 'deleteDoc', id: doraId, kind: 'sepa' })
assert(delDoc.status === 200 && !delDoc.data.member.docs.sepa, 'sepa doc deleted')

const kid2 = await post({
  action: 'create',
  plan: 'standard',
  firstName: 'Mia',
  lastName: 'Kurz',
  birthDate: '2011-01-01',
  email: 'mia@example.com',
  phone: '+49 171 3334456',
  guardian: { name: 'Sabine Kurz', relation: 'Mutter', phone: '+49 171 9998877', signed: false },
})
assert(kid2.data.member.status === 'received', 'second minor waits')
const kid2Up = await rawCall({
  method: 'POST',
  url: `/api/admin?upload=contract&id=${kid2.data.member.id}`,
  headers: { 'content-type': 'application/pdf' },
  bytes: pdfBytes,
})
assert(kid2Up.data.member.status === 'active' && kid2Up.data.member.guardian.signedVia === 'paper', 'signed contract activates minor')

const kid3 = await post({
  action: 'create',
  plan: 'flex',
  firstName: 'Noah',
  lastName: 'Kurz',
  birthDate: '2013-02-02',
  email: 'noah@example.com',
  phone: '+49 171 3334457',
  guardian: { name: 'Sabine Kurz', relation: 'Mutter', phone: '+49 171 9998877', email: 'sabine@example.com', signed: false },
})
assert(kid3.data.member.status === 'received' && !kid3.data.member.guardian?.signedAt, 'third minor waits')
const kid3Up = await rawCall({
  method: 'POST',
  url: `/api/admin?upload=guardian&id=${kid3.data.member.id}`,
  headers: { 'content-type': 'application/pdf' },
  bytes: pdfBytes,
})
assert(
  kid3Up.data.member.status === 'active' &&
    kid3Up.data.member.guardian.signedVia === 'paper' &&
    kid3Up.data.member.docs?.guardian,
  'guardian scan activates minor',
)
assert(
  kid3Up.data.guardianRelease &&
    kid3Up.data.guardianRelease.payLinkSent === false &&
    kid3Up.data.guardianRelease.checkinCodeSent === false,
  'guardian release reports auto-mail flags without stripe/mail',
)

const moved = await post({
  action: 'update',
  id: doraId,
  profile: { street: 'Karl-Liebknecht-Straße 10', zip: '04107', city: 'Leipzig', email: 'Dora.Neu@Example.com' },
})
assert(moved.status === 200 && moved.data.member.street === 'Karl-Liebknecht-Straße 10', 'address changed')
assert(moved.data.member.email === 'dora.neu@example.com', 'email normalized')
const hist = moved.data.member.history
assert(hist.some((row) => row.field === 'email' && row.from === 'dora@example.com'), 'history keeps old email')
assert(hist.some((row) => row.field === 'zip' && row.to === '04107'), 'history keeps zip')

const badMail = await post({ action: 'update', id: doraId, profile: { email: 'kaputt' } })
assert(badMail.status === 400 && badMail.data.error === 'email', 'rejects bad email')
const badZip = await post({ action: 'update', id: doraId, profile: { zip: '4107' } })
assert(badZip.status === 400 && badZip.data.error === 'address', 'rejects bad zip')

const nowMinor = await post({ action: 'update', id: doraId, profile: { birthDate: '2012-06-01' } })
assert(nowMinor.data.member.minor === true, 'birth date change recomputes minor')
assert(nowMinor.data.member.status === 'received', 'becoming minor without vollmacht goes received')

const ibanSwap = await post({ action: 'update', id: doraId, bank: { iban: 'DE02120300000000202051', holder: 'Dora Lang', mandateSigned: false } })
assert(ibanSwap.data.member.history.some((row) => row.field === 'iban' && row.to.endsWith('2051')), 'iban change logged masked')
assert(!ibanSwap.data.member.history.some((row) => row.to.includes('120300000000')), 'full iban not in history')

const signupHandle = createMembershipHandler({ dataDir: tmp, env: { SIGNUP_OPEN: 'true' } })
const signupRes = mockRes()
await signupHandle(
  {
    method: 'POST',
    url: '/api/mitglied',
    headers: {},
    socket: { remoteAddress: '10.9.9.9' },
    body: {
      formStarted: FORM_STARTED,
      plan: 'flex',
      firstName: 'Olga',
      lastName: 'Online',
      birthDate: '1995-05-05',
      street: 'Wittenberger Straße 15, Aufgang B',
      zip: '04129',
      city: 'Leipzig',
      email: 'olga.online@example.com',
      phone: '+49 171 4445566',
      place: 'Leipzig',
      signature: 'Olga Online',
      photoData: DESK_PHOTO,
      consents: { agb: true, hausordnung: true, widerruf: true, privacy: true, health: true, sign: true },
    },
  },
  signupRes.res,
)
assert(signupRes.captured.status === 200, `online signup accepted ${signupRes.captured.body}`)
const afterSignup = await call({ method: 'GET', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.3' } })
const olga = afterSignup.data.members.find((row) => row.email === 'olga.online@example.com')
assert(olga && olga.isNew && olga.planName === 'Flex', 'online signup shows up as new in admin')
assert(olga.payMethod === 'card' && !olga.bankMissing, 'card signup is marked as card, not missing bank details')
assert(olga.hasPhoto, 'online signup stores the portrait for admin')
const olgaStored = (await store.load()).members.find((row) => row.id === olga.id)
assert(olgaStored.photoData?.startsWith('data:image/'), 'online portrait kept on the member record')
assert(olgaStored.docs?.contract?.name === 'Mitgliedsvertrag.pdf', 'online card signup stores the contract')
assert(!olgaStored.docs?.payment, 'card signup has no transfer notice')

const transferRes = mockRes()
await signupHandle(
  {
    method: 'POST',
    url: '/api/mitglied',
    headers: {},
    socket: { remoteAddress: '10.9.9.10' },
    body: {
      formStarted: FORM_STARTED,
      plan: 'standard',
      payMethod: 'transfer',
      firstName: 'Heiko',
      lastName: 'Hahn',
      birthDate: '1988-03-03',
      street: 'Wittenberger Straße 15, Aufgang B',
      zip: '04129',
      city: 'Leipzig',
      email: 'heiko.transfer@example.com',
      phone: '+49 171 7778899',
      place: 'Leipzig',
      signature: 'Heiko Hahn',
      photoData: DESK_PHOTO,
      consents: { agb: true, hausordnung: true, widerruf: true, privacy: true, health: true, sign: true },
    },
  },
  transferRes.res,
)
assert(transferRes.captured.status === 200, `transfer signup accepted ${transferRes.captured.body}`)
const transferJoined = JSON.parse(transferRes.captured.body)
assert(transferJoined.payment === 'checkout' || transferJoined.payment === 'unlinked' || transferJoined.payment === 'later', 'online transfer request becomes stripe')
const transferId = transferJoined.id
const bare = memberFromSignup(
  {
    id: 'bare-transfer',
    plan: 'standard',
    planName: 'Standard',
    price: 99.99,
    termMonths: 24,
    firstName: 'Mia',
    lastName: 'Alt',
    birthDate: '1991-01-01',
    email: 'mia.alt@example.com',
    phone: '+49 171 1010101',
    street: 'Wittenberger Straße 15, Aufgang B',
    zip: '04129',
    city: 'Leipzig',
    place: 'Leipzig',
    signature: 'Mia Alt',
    payMethod: 'transfer',
    transfer: { holder: 'KONNI MMA GYM GbR', iban: 'DE77860555921090429270', bic: 'WELADE8LXXX', bank: 'Stadt- und Kreissparkasse Leipzig' },
    source: 'online',
    createdAt: '2026-10-03T10:00:00.000Z',
  },
  '2026-10-03',
)
assert(!bankMissing(bare), 'legacy transfer member does not need a sepa mandate')
const cardOnly = memberFromSignup(
  {
    ...bare,
    id: 'bare-card',
    email: 'mia.card@example.com',
    payMethod: 'card',
    transfer: null,
    bank: null,
  },
  '2026-10-03',
)
assert(!bankMissing(cardOnly), 'card, Apple Pay and Google Pay do not need an iban')
assert(
  bankMissing({ ...cardOnly, bank: { iban: 'DE89370400440532013000', mandateSignedAt: null } }),
  'a started sepa mandate still needs the signature',
)
await store.update((db) => {
  db.members.push(bare)
  return db
})
const transferList = await call({ method: 'GET', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.3' } })
const heiko = transferList.data.members.find((row) => row.id === transferId)
assert(heiko && heiko.payMethod === 'card' && !heiko.bankMissing, 'online transfer request is stored as card')
const heikoDetail = await call({
  method: 'GET',
  url: `/api/admin?id=${transferId}`,
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
})
assert(heikoDetail.data.member.docs.contract.name === 'Mitgliedsvertrag.pdf', 'card detail has the contract')
assert(!heikoDetail.data.member.docs.payment, 'new signup has no bank transfer notice')
assert(!heikoDetail.data.member.transfer, 'new signup has no gym transfer payload')
const backfill = await call({
  method: 'GET',
  url: '/api/admin?id=bare-transfer',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
})
assert(backfill.data.member.docs.contract.name === 'Mitgliedsvertrag.pdf', 'opening an old transfer member stores the contract')
assert(backfill.data.member.docs.payment.name === 'Banküberweisung.pdf', 'opening an old transfer member stores the payment notice')
const backfillAgain = await call({
  method: 'GET',
  url: '/api/admin?id=bare-transfer',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
})
assert(backfillAgain.data.member.docs.contract.path === backfill.data.member.docs.contract.path, 'backfill does not replace the contract')
assert(backfillAgain.data.member.docs.payment.path === backfill.data.member.docs.payment.path, 'backfill does not replace the payment notice')
assert(afterSignup.data.stats.fresh >= 1, 'fresh stat')
const reviewed = await post({ action: 'update', id: olga.id, reviewed: true })
assert(reviewed.data.member.reviewedAt, 'marked reviewed')
const afterReview = await call({ method: 'GET', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.3' } })
assert(!afterReview.data.members.find((row) => row.id === olga.id).isNew, 'no longer new')

const reportMembers = [
  memberFromSignup({ id: 'r1', plan: 'standard', planName: 'Standard', price: 99.99, termMonths: 24, firstName: 'A', lastName: 'A', email: 'r1@example.com', startDate: '2026-11-02', createdAt: '2026-10-05T10:00:00.000Z', source: 'online' }, '2026-12-15'),
  memberFromSignup(
    {
      id: 'r2',
      plan: 'flex',
      planName: 'Flex',
      price: 109.99,
      termMonths: 12,
      firstName: 'B',
      lastName: 'B',
      email: 'r2@example.com',
      minor: true,
      guardian: {
        name: 'Eltern B',
        email: 'eltern-b@example.com',
        phone: '03411234567',
        signedAt: '2026-10-31T23:30:00.000Z',
        signedVia: 'paper',
      },
      startDate: '2026-11-02',
      createdAt: '2026-10-31T23:30:00.000Z',
      source: 'admin',
    },
    '2026-12-15',
  ),
  { ...memberFromSignup({ id: 'r3', plan: 'standard', planName: 'Standard', price: 99.99, termMonths: 24, firstName: 'C', lastName: 'C', email: 'r3@example.com', startDate: '2026-11-02', createdAt: '2026-11-10T10:00:00.000Z', source: 'online' }, '2026-12-15'), status: 'cancelled', cancelledAt: '2026-12-01T09:00:00.000Z', cancelEffectiveOn: '2028-11-01' },
  memberFromSignup({ id: 'r4', plan: 'daypass', planName: 'Day Pass', price: 19.99, termMonths: null, firstName: 'D', lastName: 'D', email: 'r4@example.com', visitDay: '2026-11-20', createdAt: '2026-11-19T10:00:00.000Z' }, '2026-12-15'),
]
reportMembers[0] = setPayment(reportMembers[0], { period: '2026-11', kind: 'month', status: 'paid' }, '2026-12-15')
reportMembers[3] = setPayment(reportMembers[3], { period: '2026-11-20', kind: 'day', status: 'paid' }, '2026-12-15')
const rep = buildReport(reportMembers, '2026', '2026-12-15')
const rOct = rep.months.find((row) => row.ym === '2026-10')
const rNov = rep.months.find((row) => row.ym === '2026-11')
const rDec = rep.months.find((row) => row.ym === '2026-12')
assert(rOct.signups === 1 && rNov.signups === 2, 'signups by Berlin month (31.10. 23:30 UTC is November)')
assert(rNov.desk === 1 && rNov.minors === 1, 'desk and minor split')
assert(rDec.cancellations === 1 && rDec.endings === 0, 'cancellation received, not yet ended')
assert(rNov.daypasses === 1 && rNov.dayRevenue === 19.99, 'day pass counted by visit day')
assert(rNov.stock === 3 && rOct.stock === 0, 'stock at month end')
assert(snapshotMonth(rep.months, '2026-10-03').ym === '2026-11', 'before opening the book is November')
assert(snapshotMonth(rep.months, '2026-12-15').ym === '2026-12', 'in December the book is December')
assert(rNov.paid === 99.99 && rNov.openCount === 2, 'payments paid and open')
assert(rep.totals.signups === 3, 'year total')
const withdrawnReport = buildReport(
  [
    {
      ...memberFromSignup(
        {
          id: 'rw',
          plan: 'first50',
          planName: 'Family & Friends Tarif',
          price: 89.99,
          termMonths: 24,
          firstName: 'M',
          lastName: 'U',
          email: 'm.u@example.com',
          startDate: '2026-11-02',
          createdAt: '2026-10-04T17:06:43.735Z',
          source: 'online',
        },
        '2026-10-07',
      ),
      status: 'withdrawn',
      cancelledAt: '2026-10-07T06:21:53.048Z',
      cancelEffectiveOn: '2026-10-07',
    },
  ],
  '2026',
  '2026-10-07',
)
assert(withdrawnReport.months.find((row) => row.ym === '2026-10').cancellations === 0, 'withdrawal is not a cancellation')
assert(withdrawnReport.months.find((row) => row.ym === '2026-10').endings === 1, 'withdrawal ends in the same month')
assert(withdrawnReport.months.find((row) => row.ym === '2026-11').stock === 0, 'withdrawal is not a member in November')
assert(
  cancelInfo({ status: 'withdrawn', plan: 'first50', cancelEffectiveOn: '2026-10-07' }, '2026-10-07').hint.includes('Widerrufsfrist'),
  'withdrawal hint',
)

const suggestions = toSuggestions([
  { properties: { type: 'house', street: 'Wittenberger Straße', housenumber: '15', postcode: '04129', city: 'Leipzig', countrycode: 'DE' } },
  { properties: { type: 'house', street: 'Wittenberger Straße', housenumber: '15', postcode: '04129', city: 'Leipzig', countrycode: 'DE' } },
  { properties: { type: 'street', name: 'Karl-Liebknecht-Straße', postcode: '04107', city: 'Leipzig', countrycode: 'DE' } },
  { properties: { type: 'street', name: 'Wiener Straße', postcode: '1010', city: 'Wien', countrycode: 'AT' } },
])
assert(suggestions.length === 2, 'address dedupe and DE only')
assert(suggestions[1].street === 'Karl-Liebknecht-Straße' && suggestions[1].housenumber === '', 'street suggestion')

const off = await post({ action: 'stripeLink', id: kid.data.member.id })
assert(off.status === 503 && off.data.error === 'stripe_off', 'link needs stripe key')

const capturedCheckout = []
const stripeAdmin = createAdminHandler({
  dataDir: tmp,
  env: { ADMIN_SECRET: secret, STRIPE_SECRET_KEY: 'sk_test_example' },
  fetchImpl: async (_url, init) => {
    capturedCheckout.push(String(init.body))
    return {
      ok: true,
      async json() {
        return { id: 'cs_test_link', url: 'https://checkout.stripe.com/c/pay/cs_test_link' }
      },
    }
  },
})
const linkCall = await (async () => {
  const { res, captured } = mockRes()
  await stripeAdmin(
    {
      method: 'POST',
      url: '/api/admin',
      headers: { cookie },
      socket: { remoteAddress: '10.0.0.3' },
      body: { action: 'stripeLink', id: withBank.data.member.id },
    },
    res,
  )
  return { status: captured.status, data: JSON.parse(captured.body) }
})()
assert(linkCall.status === 409 && linkCall.data.error === 'stripe_exists', 'no second subscription')

const unsignedMinor = await post({
  action: 'create',
  plan: 'standard',
  firstName: 'Ulla',
  lastName: 'Jung',
  birthDate: '2014-04-04',
  email: 'ulla@example.com',
  phone: '+49 171 5556677',
  guardian: { name: 'Parent Jung', relation: 'Vater', phone: '+49 171 5556678', email: 'parent.jung@example.com', signed: false },
  payMethod: 'card',
})
assert(unsignedMinor.status === 200 && unsignedMinor.data.member.status === 'received', 'unsigned minor for stripe block')
const blockedLink = await (async () => {
  const { res, captured } = mockRes()
  await stripeAdmin(
    {
      method: 'POST',
      url: '/api/admin',
      headers: { cookie, 'content-type': 'application/json' },
      socket: { remoteAddress: '10.0.0.3' },
      body: { action: 'stripeLink', id: unsignedMinor.data.member.id },
    },
    res,
  )
  return { status: captured.status, data: JSON.parse(captured.body) }
})()
assert(blockedLink.status === 400 && blockedLink.data.error === 'guardian', 'no stripe without vollmacht')

const fresh = await post({
  action: 'create',
  plan: 'first50',
  firstName: 'Niko',
  lastName: 'Berg',
  birthDate: '1991-01-01',
  email: 'niko@example.com',
  phone: '+49 171 4445566',
})
const freshLink = await (async () => {
  const { res, captured } = mockRes()
  await stripeAdmin(
    {
      method: 'POST',
      url: '/api/admin',
      headers: { cookie, 'content-type': 'application/json' },
      socket: { remoteAddress: '10.0.0.3' },
      body: { action: 'stripeLink', id: fresh.data.member.id },
    },
    res,
  )
  return { status: captured.status, data: JSON.parse(captured.body) }
})()
assert(freshLink.status === 200 && freshLink.data.checkoutUrl.includes('checkout.stripe.com'), 'admin payment link')
assert(
  typeof freshLink.data.member.stripe.billingStart === 'string' && freshLink.data.member.stripe.billingStart.length >= 8,
  'billing start stored',
)
const posted = new URLSearchParams(capturedCheckout.at(-1) || '')
assert(posted.get('mode') === 'subscription', 'admin link opens subscription')
assert(posted.get('line_items[0][price_data][unit_amount]') === '8999', 'first50 cents')
assert(posted.get('payment_method_types[0]') === 'card', 'card payment type')
assert(posted.get('payment_method_types[1]') === 'sepa_debit', 'sepa debit payment type')
assert(posted.get('line_items[0][price_data][recurring][interval]') === 'month', 'monthly')

const dropId = fresh.data.member.id
const docPath = `${dropId}/contract-1.pdf`
await store.putDoc(docPath, Buffer.from('%PDF-1.4 test'), 'application/pdf')
await store.update((db) => {
  const row = db.members.find((item) => item.id === dropId)
  row.docs = {
    ...(row.docs ?? {}),
    contract: { path: docPath, name: 'Vertrag.pdf', type: 'application/pdf', size: 12, uploadedAt: '2026-10-03T12:00:00.000Z' },
  }
  return db
})
const beforeDelete = await store.load()
const beforeCount = beforeDelete.members.length
const deleted = await post({ action: 'delete', id: dropId })
assert(deleted.status === 200 && deleted.data.ok, 'delete member')
const afterDelete = await store.load()
assert(afterDelete.members.length === beforeCount - 1, 'one member removed')
assert(!afterDelete.members.some((row) => row.id === dropId), 'deleted member is gone')
assert(afterDelete.members.some((row) => row.email === 'anna@example.com'), 'other members stay')
assert((await store.getDoc(docPath)) == null, 'uploaded contract is removed')
const missingDelete = await post({ action: 'delete', id: 'does-not-exist' })
assert(missingDelete.status === 404 && missingDelete.data.error === 'missing', 'delete missing member')
const deniedDelete = await call({
  method: 'POST',
  url: '/api/admin',
  headers: {},
  socket: { remoteAddress: '10.9.9.9' },
  body: { action: 'delete', id: 'm1' },
})
assert(deniedDelete.status === 401 && deniedDelete.data.error === 'auth', 'delete needs login')
const stillThere = await store.load()
assert(stillThere.members.some((row) => row.id === 'm1'), 'unauthenticated delete does not remove')

const signedDesk = await post({
  action: 'create',
  plan: 'standard',
  firstName: 'Tom',
  lastName: 'Dornheim',
  birthDate: '1991-06-06',
  email: 'tom.dornheim@example.com',
  phone: '+49 171 8080808',
  place: 'Leipzig',
  signature: 'Tom Dornheim',
  gymSignature: 'Konrad Dyrschka',
  startDate: '2026-11-02',
})
assert(signedDesk.status === 200 && signedDesk.data.member.signature === 'Tom Dornheim', 'desk stores the member signature')
assert(signedDesk.data.member.gymSignature === 'Konrad Dyrschka', 'desk stores the gym signature')
assert(!signedDesk.data.member.contractMail, 'creating a member does not send the contract mail')

let contractMails = 0
const mailing = createAdminHandler({
  dataDir: tmp,
  env: { ADMIN_SECRET: secret, BREVO_API_KEY: 'xkeysib-test' },
  sendMail: async (_env, record, options) => {
    contractMails += 1
    assert(record.email === 'tom.dornheim@example.com', 'contract mail goes to the member')
    assert(record.signature === 'Tom Dornheim' && record.gymSignature === 'Konrad Dyrschka', 'contract mail carries the signatures')
    assert(options.paper === true, 'desk contract is the signed paper copy')
    assert(options.extra?.[0]?.name === 'Tom-Vertrag.pdf', 'uploaded signed contract is attached')
    return { member: 'sent_with_pdf', gym: 'sent_with_pdf', pdfs: ['Mitgliedsvertrag.pdf'] }
  },
})
async function mailCall(body) {
  const { res, captured } = mockRes()
  await mailing(
    { method: 'POST', url: '/api/admin', headers: { cookie }, socket: { remoteAddress: '10.0.0.8' }, body },
    res,
  )
  return { status: captured.status, data: captured.body ? JSON.parse(captured.body) : {} }
}
const missingSign = await mailCall({
  action: 'sendContract',
  id: created.data.member.id,
  signatures: { place: 'Leipzig', signature: 'Clara Koch', gymSignature: '' },
})
assert(missingSign.status === 400 && missingSign.data.error === 'signature' && contractMails === 0, 'mail waits for both signatures')
const tomId = signedDesk.data.member.id
await store.putDoc(`${tomId}/contract-scan.pdf`, Buffer.from('%PDF-1.4 scan'), 'application/pdf')
await store.update((db) => {
  const row = db.members.find((item) => item.id === tomId)
  row.docs = {
    ...(row.docs ?? {}),
    contract: {
      path: `${tomId}/contract-scan.pdf`,
      name: 'Tom-Vertrag.pdf',
      type: 'application/pdf',
      size: 12,
      uploadedAt: '2026-10-04T12:00:00.000Z',
    },
  }
  return db
})
const sentMail = await mailCall({
  action: 'sendContract',
  id: tomId,
  signatures: { place: 'Leipzig', signature: 'Tom Dornheim', gymSignature: 'Konrad Dyrschka' },
})
assert(sentMail.status === 200 && sentMail.data.member.contractMail === 'sent', 'manual contract mail is sent')
assert(sentMail.data.member.contractMailAt, 'manual contract mail records the time')
assert(contractMails === 1, 'one manual contract mail')

const scanDesk = await post({
  action: 'create',
  plan: 'flex',
  firstName: 'Tom',
  lastName: 'Scan',
  birthDate: '1993-03-03',
  email: 'tom.scan@example.com',
  phone: '+49 171 9090909',
  startDate: '2026-11-02',
})
assert(scanDesk.status === 200 && !scanDesk.data.member.gymSignature, 'desk member can exist before the gym signature')
const scanId = scanDesk.data.member.id
await store.putDoc(`${scanId}/scan.pdf`, Buffer.from('%PDF-1.4 scan'), 'application/pdf')
await store.update((db) => {
  const row = db.members.find((item) => item.id === scanId)
  row.docs = {
    ...(row.docs ?? {}),
    contract: { path: `${scanId}/scan.pdf`, name: 'Scan.pdf', type: 'application/pdf', size: 12, uploadedAt: '2026-10-04T13:00:00.000Z' },
  }
  return db
})
const proof = 'signup-mail-proof-test-ok24'
let proofMails = 0
const proofHandler = createAdminHandler({
  dataDir: tmp,
  env: { ADMIN_SECRET: secret, BREVO_API_KEY: 'xkeysib-test', SIGNUP_MAIL_PROOF: proof },
  sendMail: async (_env, record, options) => {
    proofMails += 1
    assert(record.email === 'tom.scan@example.com', 'proof mail uses the stored member')
    assert(options.extra?.[0]?.name === 'Scan.pdf', 'uploaded contract is attached without new signatures')
    return { member: 'sent_with_pdf', gym: 'sent_with_pdf' }
  },
})
async function proofCall(body, cookieHeader = {}) {
  const { res, captured } = mockRes()
  await proofHandler(
    { method: 'POST', url: '/api/admin', headers: cookieHeader, socket: { remoteAddress: '10.0.0.9' }, body },
    res,
  )
  return { status: captured.status, data: captured.body ? JSON.parse(captured.body) : {} }
}
const wrongProof = await proofCall({ action: 'sendContract', proof: 'not-the-proof-value', name: 'Tom Scan' })
assert(wrongProof.status === 401 && proofMails === 0, 'contract mail without the desk login needs the right proof')
const scanMail = await proofCall({ action: 'sendContract', proof, name: 'Tom Scan' })
assert(scanMail.status === 200 && scanMail.data.contract === true && !scanMail.data.email, 'uploaded contract mail goes out by name without echoing email')
assert(!scanMail.data.member, 'proof response does not return the member record')
assert(proofMails === 1, 'one uploaded-contract mail')

let deskInvites = []
const deskInvite = createAdminHandler({
  dataDir: tmp,
  env: { ADMIN_SECRET: secret, INVITE_SECRET: 'test-invite-secret-key', BREVO_API_KEY: 'xkeysib-test', SIGNUP_MAIL_PROOF: proof },
  deliverInvite: async ({ email, name, slot, start = '', plan = 'first50' }) => {
    deskInvites.push({ email, name, slot, start, plan })
    return { ok: true, email, slot, plan }
  },
})
async function inviteCall(body, headers = { cookie }) {
  const { res, captured } = mockRes()
  await deskInvite(
    { method: 'POST', url: '/api/admin', headers, socket: { remoteAddress: '10.0.0.11' }, body },
    res,
  )
  return { status: captured.status, data: captured.body ? JSON.parse(captured.body) : {} }
}
const inviteDenied = await inviteCall({ action: 'sendFirst50', name: 'Nora Freund', email: 'nora.freund@example.com' }, {})
assert(inviteDenied.status === 401 && deskInvites.length === 0, 'first50 link from the desk needs login')
const inviteSent = await inviteCall({ action: 'sendFirst50', name: 'Nora Freund', email: 'nora.freund@example.com' })
assert(inviteSent.status === 200 && inviteSent.data.email === 'nora.freund@example.com' && !inviteSent.data.url, 'desk sends one first50 link without returning it')
assert(deskInvites.length === 1 && deskInvites[0].slot === 66 && deskInvites[0].name === 'Nora Freund', 'first desk link uses the next free seat')
const inviteAgain = await inviteCall({ action: 'sendFirst50', name: 'Nora Freund', email: 'nora.freund@example.com' })
assert(inviteAgain.status === 409 && inviteAgain.data.error === 'invite_open' && deskInvites.length === 1, 'a fresh first50 link is not sent twice')
const inviteNext = await inviteCall({ action: 'sendFirst50', name: 'Mila Freund', email: 'mila.freund@example.com' })
assert(inviteNext.status === 200 && deskInvites[1].slot === 67, 'the next desk link takes the following seat')
const inviteMember = await inviteCall({ action: 'sendFirst50', name: 'Clara Koch', email: 'clara@example.com' })
assert(inviteMember.status === 409 && inviteMember.data.error === 'duplicate', 'no first50 link for an email that already has a membership')
const inviteDecember = await inviteCall({
  action: 'sendFirst50',
  name: 'Benjamin Pitzinger',
  email: 'benjaminpitzinger@icloud.com',
  start: '2026-12-01',
  proof,
}, {})
assert(inviteDecember.status === 200 && inviteDecember.data.start === '2026-12-01', 'desk can mail a december first50 start with proof')
assert(deskInvites.at(-1).start === '2026-12-01' && deskInvites.at(-1).email === 'benjaminpitzinger@icloud.com', 'december start reaches the invite mailer')
const badStart = await inviteCall({ action: 'sendFirst50', name: 'Bad Start', email: 'bad.start@example.com', start: '2026-11-15', proof }, {})
assert(badStart.status === 400 && badStart.data.error === 'start', 'only the first of a later month is a valid deferred start')
const plusNoStart = await inviteCall(
  { action: 'sendPlusInvite', name: 'Plus Ohne', email: 'plus.ohne@example.com', proof },
  {},
)
assert(plusNoStart.status === 400 && plusNoStart.data.error === 'start', 'plus invite needs a deferred start')
const plusSent = await inviteCall(
  {
    action: 'sendPlusInvite',
    name: 'Benjamin Pitzinger',
    email: 'benjaminpitzinger@icloud.com',
    start: '2026-12-01',
    proof,
  },
  {},
)
assert(plusSent.status === 200 && plusSent.data.plan === 'plus' && plusSent.data.start === '2026-12-01', 'desk can mail a plus invite with proof')
assert(deskInvites.at(-1).plan === 'plus' && deskInvites.at(-1).email === 'benjaminpitzinger@icloud.com', 'plus invite reaches the mailer')
const revokeDenied = await inviteCall({ action: 'revokeInvite', email: 'benjaminpitzinger@icloud.com', slot: 119 }, {})
assert(revokeDenied.status === 401, 'revoke needs login or proof')
const revoked = await inviteCall(
  { action: 'revokeInvite', email: 'benjaminpitzinger@icloud.com', slot: 119, proof, reason: 'wrong plan' },
  {},
)
assert(revoked.status === 200 && revoked.data.slot === 119, 'desk can revoke a mistaken first50 invite')

const payHtml = payLinkMailHtml({ first: 'Benoah', url: 'https://checkout.stripe.com/c/pay/cs_test_pay' })
assert(payHtml.includes('Hi Benoah,') && payHtml.includes('https://checkout.stripe.com/c/pay/cs_test_pay'), 'pay link mail names the member and the link')
assert(payHtml.includes('24 Stunden') && payHtml.includes('nichts abgebucht'), 'pay link mail says the card is still missing')
assert(!payHtml.includes('IBAN'), 'pay link mail has no bank details')

let payMails = []
const payHandler = createAdminHandler({
  dataDir: tmp,
  env: { ADMIN_SECRET: secret, BREVO_API_KEY: 'xkeysib-test', SIGNUP_MAIL_PROOF: proof, STRIPE_SECRET_KEY: 'sk_test_example' },
  fetchImpl: async () => ({
    ok: true,
    async json() {
      return { id: 'cs_test_pay', url: 'https://checkout.stripe.com/c/pay/cs_test_pay' }
    },
  }),
  sendPayLink: async (_env, record, url) => {
    payMails.push({ email: record.email, url })
    return 'sent'
  },
})
async function payCall(body, headers = {}) {
  const { res, captured } = mockRes()
  await payHandler(
    { method: 'POST', url: '/api/admin', headers, socket: { remoteAddress: '10.0.0.12' }, body },
    res,
  )
  return { status: captured.status, data: captured.body ? JSON.parse(captured.body) : {} }
}
const unpaid = await post({
  action: 'create',
  plan: 'first50',
  firstName: 'Benoah',
  lastName: 'Agbor',
  birthDate: '1994-04-04',
  email: 'benoah@example.com',
  phone: '+49 171 5556677',
})
assert(unpaid.status === 200 && !unpaid.data.member.stripe?.subscriptionId, 'card member without a subscription')
const payDenied = await payCall({ action: 'sendPayLink', name: 'Benoah Agbor' })
assert(payDenied.status === 401 && payMails.length === 0, 'pay link mail needs the proof')
const payHasSub = await payCall({ action: 'sendPayLink', proof, name: withBank.data.member.firstName + ' ' + withBank.data.member.lastName })
assert(payHasSub.status === 409 && payHasSub.data.error === 'stripe_exists' && payMails.length === 0, 'no pay link when a subscription exists')
const paySent = await payCall({ action: 'sendPayLink', proof, name: 'Benoah Agbor' })
assert(paySent.status === 200 && paySent.data.ok && !paySent.data.email && !paySent.data.checkoutUrl, 'pay link mail goes out without echoing PII or checkout url')
assert(payMails.length === 1 && payMails[0].url.includes('checkout.stripe.com'), 'pay link mail carries the checkout url')
const payStored = await store.load()
const benoah = payStored.members.find((row) => row.email === 'benoah@example.com')
assert(benoah.payLinkAt && benoah.stripe.checkoutSessionId === 'cs_test_pay', 'pay link is stored on the member')

const mansur = await post({
  action: 'create',
  plan: 'first50',
  payMethod: 'transfer',
  firstName: 'Mansur',
  lastName: 'Umarov',
  birthDate: '1990-02-02',
  email: 'mansur@example.com',
  phone: '+49 171 1010101',
})
assert(mansur.status === 200, 'transfer member for a withdrawal')
const marked = await post({ action: 'update', id: mansur.data.member.id, status: 'withdrawn' })
assert(marked.status === 200 && marked.data.member.status === 'withdrawn', 'desk marks a withdrawal')
assert(marked.data.member.cancelEffectiveOn === isoDate(), 'withdrawal ends the same day')
assert(marked.data.member.cancel.hint.includes('Widerrufsfrist'), 'desk shows the withdrawal period')
assert(marked.data.member.payThisMonth === 'na', 'withdrawal is not billed')

assert(reminderMailSubject('mahnung1').includes('Erinnerung'), 'mahnung1 subject')
assert(reminderMailSubject('mahnung2').includes('Zweite'), 'mahnung2 subject')
const reminderHtml = reminderMailHtml(
  { firstName: 'Lena', payMethod: 'transfer', email: 'lena@example.com' },
  { stage: 'reminder', periods: ['2026-11', '2026-12'], amount: 199.98 },
)
assert(
  reminderHtml.includes('Hi Lena,') &&
    reminderHtml.includes('199,98') &&
    reminderHtml.includes('November 2026') &&
    reminderHtml.includes('IBAN'),
  'reminder mail lists months, sum and bank',
)

const debtMember = memberFromSignup(
  {
    id: 'debt1',
    status: 'active',
    plan: 'standard',
    planName: 'Standard',
    price: 99.99,
    termMonths: 24,
    fee: 0,
    firstName: 'Lena',
    lastName: 'Schulz',
    birthDate: '1992-01-01',
    email: 'lena.schuld@example.com',
    phone: '+49 171 2223344',
    startDate: '2026-09-01',
    payMethod: 'transfer',
    createdAt: '2026-08-01T10:00:00.000Z',
    source: 'admin',
  },
  '2026-11-15',
)
const withOpen = setPayment(debtMember, { period: '2026-10', status: 'open' }, '2026-11-15')
const withFailed = setPayment(withOpen, { period: '2026-11', status: 'failed' }, '2026-11-15')
const dues = openDuesOf(withFailed, '2026-11-15')
assert(dues.openCount >= 2 && dues.openAmount >= 199.98, 'open dues sum open and failed months')

let reminderMails = []
const duesTmp = mkdtempSync(join(tmpdir(), 'konni-dues-'))
const duesStore = createMemberStore({ dataDir: duesTmp, env: {} })
await duesStore.update((db) => {
  db.members.push(withFailed)
  return db
})
const duesHandler = createAdminHandler({
  dataDir: duesTmp,
  env: { ADMIN_SECRET: secret, BREVO_API_KEY: 'xkeysib-test', SIGNUP_MAIL_PROOF: proof },
  sendReminder: async (_env, record, opts) => {
    reminderMails.push({ email: record.email, ...opts })
    return 'sent'
  },
})
async function duesCall(req) {
  const { res, captured } = mockRes()
  await duesHandler(req, res)
  return { status: captured.status, data: captured.body ? JSON.parse(captured.body) : {}, headers: captured.headers }
}
const duesLogin = await duesCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: '' },
  socket: { remoteAddress: '10.0.0.20' },
  body: { action: 'login', password: secret },
})
assert(duesLogin.status === 200, 'dues login')
const duesCookie = String(duesLogin.headers?.['set-cookie'] ?? '').split(';')[0]
const duesList = await duesCall({
  method: 'GET',
  url: '/api/admin?dues=1',
  headers: { cookie: duesCookie },
  socket: { remoteAddress: '10.0.0.20' },
})
assert(duesList.status === 200 && duesList.data.totals?.people >= 1, 'dues list has people')
assert(
  duesList.data.dues.some((row) => row.email === 'lena.schuld@example.com' && row.openCount >= 2),
  'dues list shows lena',
)
assert(duesList.data.stats?.openDebt >= 1, 'stats count open debt')

const reminded = await duesCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: duesCookie },
  socket: { remoteAddress: '10.0.0.20' },
  body: { action: 'sendReminder', id: withFailed.id, stage: 'mahnung1' },
})
assert(reminded.status === 200 && reminded.data.ok, 'reminder sent')
assert(reminderMails.length === 1 && reminderMails[0].stage === 'mahnung1', 'reminder mail staged')
assert(reminded.data.member.reminders?.length === 1, 'reminder stored on member')

const cooldown = await duesCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: duesCookie },
  socket: { remoteAddress: '10.0.0.20' },
  body: { action: 'sendReminder', id: withFailed.id, stage: 'mahnung2' },
})
assert(cooldown.status === 409 && cooldown.data.error === 'cooldown', 'cooldown blocks second reminder')

const forced = await duesCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: duesCookie },
  socket: { remoteAddress: '10.0.0.20' },
  body: { action: 'sendReminder', id: withFailed.id, stage: 'mahnung2', force: true },
})
assert(forced.status === 200 && reminderMails.length === 2, 'force bypasses cooldown')

const paidOpen = await duesCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: duesCookie },
  socket: { remoteAddress: '10.0.0.20' },
  body: { action: 'payOpen', id: withFailed.id },
})
assert(paidOpen.status === 200 && paidOpen.data.marked >= 2, 'payOpen clears open rows')
assert(openDuesOf(paidOpen.data.member).openCount === 0, 'no open dues after payOpen')

const bulkMember = setPayment(
  memberFromSignup(
    {
      id: 'bulk1',
      status: 'active',
      plan: 'flex',
      planName: 'Flex',
      price: 109.99,
      termMonths: 12,
      fee: 0,
      firstName: 'Tom',
      lastName: 'Bulk',
      birthDate: '1991-03-03',
      email: 'tom.bulk@example.com',
      phone: '+49 171 3334455',
      startDate: '2026-09-01',
      payMethod: 'transfer',
      createdAt: '2026-08-02T10:00:00.000Z',
      source: 'admin',
    },
    '2026-11-15',
  ),
  { period: '2026-11', status: 'open' },
  '2026-11-15',
)
await duesStore.update((db) => {
  db.members.push(bulkMember)
  return db
})
const duesNov = await duesCall({
  method: 'GET',
  url: '/api/admin?dues=1&period=2026-11&payMethod=transfer',
  headers: { cookie: duesCookie },
  socket: { remoteAddress: '10.0.0.20' },
})
assert(
  duesNov.status === 200 && duesNov.data.dues.some((row) => row.email === 'tom.bulk@example.com'),
  'dues filter by period and transfer',
)
const bulkPay = await duesCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: duesCookie },
  socket: { remoteAddress: '10.0.0.20' },
  body: { action: 'payBulk', period: '2026-11', payMethod: 'transfer' },
})
assert(bulkPay.status === 200 && bulkPay.data.people >= 1 && bulkPay.data.marked >= 1, 'payBulk marks transfer month')
const afterBulk = await duesStore.load()
const tom = afterBulk.members.find((row) => row.email === 'tom.bulk@example.com')
const tomNov = (tom.payments ?? []).find((row) => row.kind === 'month' && row.period === '2026-11')
assert(tomNov?.status === 'paid', 'tom november marked paid by bulk')

const priceById = await duesCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: duesCookie },
  socket: { remoteAddress: '10.0.0.20' },
  body: { action: 'sendPriceNote', id: bulkMember.id },
})
assert([200, 502, 503].includes(priceById.status), 'price note by id reaches mail layer')

const switchDeletes = []
const switchHandler = createAdminHandler({
  dataDir: duesTmp,
  env: { ADMIN_SECRET: secret, STRIPE_SECRET_KEY: 'sk_test_example', BREVO_API_KEY: 'xkeysib-test' },
  fetchImpl: async (url, init) => {
    const path = String(url)
    if (path.includes('/subscriptions/') && init?.method === 'DELETE') {
      const id = path.split('/subscriptions/')[1]
      switchDeletes.push(id)
      return { ok: true, async json() { return { id, status: 'canceled' } } }
    }
    if (path.includes('/subscriptions?customer=')) {
      return {
        ok: true,
        async json() {
          return { data: [{ id: 'sub_extra', status: 'active' }] }
        },
      }
    }
    return { ok: true, async json() { return {} } }
  },
  sendTransferSwitch: async () => 'sent',
})
async function switchCall(req) {
  const { res, captured } = mockRes()
  await switchHandler(req, res)
  return { status: captured.status, data: captured.body ? JSON.parse(captured.body) : {}, headers: captured.headers }
}
const switchLogin = await switchCall({
  method: 'POST',
  url: '/api/admin',
  headers: {},
  socket: { remoteAddress: '10.0.0.30' },
  body: { action: 'login', password: secret },
})
const switchCookie = String(switchLogin.headers?.['set-cookie'] ?? '').split(';')[0]
await duesStore.update((db) => {
  const index = db.members.findIndex((row) => row.email === 'tom.bulk@example.com')
  if (index >= 0) {
    db.members[index] = {
      ...db.members[index],
      payMethod: 'card',
      transfer: null,
      stripe: { customerId: 'cus_switch', subscriptionId: 'sub_main' },
    }
  }
  return db
})
const switched = await switchCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: switchCookie },
  socket: { remoteAddress: '10.0.0.30' },
  body: { action: 'switchPayMethod', id: bulkMember.id, payMethod: 'transfer', notify: true },
})
assert(switched.status === 200 && switched.data.member?.payMethod === 'transfer', 'switch to transfer')
assert(switched.data.member?.stripe == null, 'stripe cleared')
assert(switchDeletes.includes('sub_main') && switchDeletes.includes('sub_extra'), 'stripe subs canceled')
assert(switched.data.mail === 'sent', 'transfer switch mail sent')
const back = await switchCall({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie: switchCookie },
  socket: { remoteAddress: '10.0.0.30' },
  body: { action: 'switchPayMethod', id: bulkMember.id, payMethod: 'card', notify: false },
})
assert(back.status === 200 && back.data.member?.payMethod === 'card', 'switch back to card')
assert(back.data.member?.transfer == null, 'transfer cleared')

// --- admin login hardening ---
const inviteOnly = createAdminHandler({
  dataDir: tmp,
  env: { INVITE_SECRET: 'invite-secret-only-xx' },
})
const inviteLogin = await (async () => {
  const { res, captured } = mockRes()
  await inviteOnly(
    {
      method: 'POST',
      url: '/api/admin',
      headers: {},
      socket: { remoteAddress: '10.0.0.90' },
      body: { action: 'login', password: 'invite-secret-only-xx' },
    },
    res,
  )
  return { status: captured.status, data: captured.body ? JSON.parse(captured.body) : {} }
})()
assert(
  inviteLogin.status === 503 && inviteLogin.data.error === 'config',
  'INVITE_SECRET must not unlock admin when ADMIN_SECRET is unset',
)

const secureLogin = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { 'x-forwarded-proto': 'https' },
  socket: { remoteAddress: '10.0.0.91' },
  body: { action: 'login', password: secret },
})
assert(secureLogin.status === 200, 'https login ok')
const secureCookie = String(secureLogin.headers['set-cookie'] || '')
assert(secureCookie.includes('__Host-konni_admin='), 'https sets __Host- cookie')
assert(secureCookie.includes('Secure'), 'https cookie is Secure')

const pingAnon = await call({
  method: 'GET',
  url: '/api/admin?ping=1',
  headers: { cookie: '' },
  socket: { remoteAddress: '10.0.0.92' },
})
assert(pingAnon.status === 200 && pingAnon.data.auth === false, 'anon ping')
assert(pingAnon.data.adminReady === undefined && pingAnon.data.store === undefined, 'anon ping hides config')

const revoke = await call({
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
  body: { action: 'revokeSessions' },
})
assert(revoke.status === 200, 'revoke sessions')
const afterRevoke = await call({
  method: 'GET',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.3' },
})
assert(afterRevoke.status === 401, 'old cookie dies after revokeSessions')

const lockIp = '10.0.0.93'
for (let i = 0; i < 8; i += 1) {
  const attempt = await call({
    method: 'POST',
    url: '/api/admin',
    headers: {},
    socket: { remoteAddress: lockIp },
    body: { action: 'login', password: 'wrong-password-xxxxxx' },
  })
  assert(attempt.status === 403 || attempt.status === 429, `fail attempt ${i + 1}`)
}
const lockoutHit = await call({
  method: 'POST',
  url: '/api/admin',
  headers: {},
  socket: { remoteAddress: lockIp },
  body: { action: 'login', password: secret },
})
assert(lockoutHit.status === 429 && lockoutHit.data.error === 'rate', 'lockout blocks even the real password')

console.log('admin tests ok')
