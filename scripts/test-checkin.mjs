import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAdminHandler } from '../server/admin.mjs'
import {
  berlinWeekRange,
  checkinStatsByMember,
  checkinStatsForMember,
  collectCheckinCodes,
  countUniqueCheckinDays,
  createCheckinHandler,
  createCheckinStore,
  ensureCheckinCode,
  generateCheckinCode,
  isValidCheckinCode,
  normalizeCheckinCode,
  performCheckin,
  trainingBlockedByWithdrawal,
  weeklyVisitLimitForPlan,
  withdrawalLastDay,
} from '../server/checkin.mjs'
import { currentSlot, findTrialSlot } from '../server/kursplan.mjs'
import { createMemberStore } from '../server/member-store.mjs'

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

const code = generateCheckinCode()
assert(isValidCheckinCode(code), 'generated code valid')
assert(normalizeCheckinCode(` ${code.toLowerCase()} `) === code, 'normalize uppercases')

const taken = collectCheckinCodes([{ checkinCode: code }], [])
const next = generateCheckinCode(taken)
assert(next !== code, 'unique code')

const ensured = ensureCheckinCode({ name: 'x' }, new Set([code, next]))
assert(isValidCheckinCode(ensured.checkinCode), 'ensure assigns')

{
  // Friday 18:10 Berlin ≈ K1 window (depends on plan)
  const friday = new Date('2026-11-06T17:10:00.000Z') // 18:10 Berlin (CET)
  const slot = currentSlot(friday)
  assert(slot, `currentSlot finds Friday evening class, got ${slot}`)
  assert(slot.dayId === 'fr', `friday dayId, got ${slot.dayId}`)
  assert(slot.title === 'K1', `friday class is K1, got ${slot.title}`)
}

{
  const early = new Date('2026-11-06T06:00:00.000Z')
  assert(currentSlot(early) == null, 'no slot early morning')
}

const tmp = mkdtempSync(join(tmpdir(), 'konni-checkin-'))
const secret = 'test-admin-secret-key-checkin'
const members = createMemberStore({ dataDir: tmp, env: {} })
const checkins = createCheckinStore({ dataDir: tmp, env: {} })

const member = ensureCheckinCode(
  {
    id: 'm-checkin-1',
    firstName: 'Alex',
    lastName: 'Check',
    email: 'alex.check@example.com',
    phone: '+491711111111',
    status: 'active',
    plan: 'standard',
    planName: 'Standard',
    price: 99.99,
    termMonths: 24,
    fee: 19.99,
    startDate: '2026-11-01',
    payMethod: 'transfer',
    payments: [{ kind: 'month', period: '2026-11', amount: 99.99, status: 'open' }],
    createdAt: '2026-10-01T10:00:00.000Z',
    consents: { earlyStart: true },
    source: 'admin',
  },
  new Set(),
)

await members.update((db) => {
  db.members.push(member)
  return db
})

const friday = new Date('2026-11-06T17:10:00.000Z')
const slot = currentSlot(friday)
assert(slot, 'slot for perform')

const blocked = await performCheckin(
  { members: [member], trials: [], checkins: [] },
  { code: '123456', slotId: slot.id, now: friday },
)
assert(!blocked.ok && blocked.error === 'code', 'hardcoded 123456 bypass is removed')

const first = await performCheckin(
  { members: [member], trials: [], checkins: [] },
  { code: member.checkinCode, slotId: slot.id, now: friday },
)
assert(first.ok && !first.already, 'first checkin ok')
assert(first.entry.openDues > 0, 'open dues captured')
assert(first.entry.memberId === member.id, 'member linked')

const dup = await performCheckin(
  { members: [member], trials: [], checkins: [first.entry] },
  { code: member.checkinCode, slotId: slot.id, now: friday },
)
assert(dup.ok && dup.already, 'double scan idempotent')

await checkins.update((db) => {
  db.entries.push(first.entry)
  return db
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

async function call(handle, req) {
  const { res, captured } = mockRes()
  await handle(req, res)
  return { status: captured.status, data: JSON.parse(captured.body || '{}'), headers: captured.headers }
}

const handle = createCheckinHandler({ dataDir: tmp, env: {} })
const get = await call(handle, { method: 'GET', url: '/api/checkin', headers: {}, socket: { remoteAddress: '127.0.0.1' } })
assert(get.status === 200 && get.data.ok, 'checkin GET ok')
assert(Array.isArray(get.data.todaySlots), 'todaySlots array')

const postBad = await call(handle, {
  method: 'POST',
  url: '/api/checkin',
  headers: {},
  socket: { remoteAddress: '10.0.0.9' },
  body: { code: 'ZZZZZZ', slotId: slot.id },
})
assert(postBad.status === 400 && postBad.data.error === 'code', 'unknown code rejected')

const postOk = await call(handle, {
  method: 'POST',
  url: '/api/checkin',
  headers: {},
  socket: { remoteAddress: '10.0.0.10' },
  body: { code: member.checkinCode.toLowerCase(), slotId: slot.id },
})
assert(postOk.status === 200 && postOk.data.ok, 'door post accepts stored member code')
assert(postOk.data.already || postOk.data.name === 'Alex Check', 'door post resolves the member')

const admin = createAdminHandler({ dataDir: tmp, env: { ADMIN_SECRET: secret } })
const login = await call(admin, {
  method: 'POST',
  url: '/api/admin',
  headers: {},
  socket: { remoteAddress: '10.0.0.11' },
  body: { action: 'login', password: secret },
})
assert(login.status === 200 && login.data.ok, 'admin login')
const cookie = String(login.headers['set-cookie'] || '')
assert(cookie.includes('konni_admin='), 'admin cookie')

const list = await call(admin, {
  method: 'GET',
  url: `/api/admin?checkins=1&day=2026-11-06&slotId=${encodeURIComponent(slot.id)}`,
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.11' },
})
assert(list.status === 200 && list.data.ok, 'admin checkins list')
assert(list.data.entries.length >= 1, 'admin sees checkin')
assert(list.data.entries[0].name.includes('Alex'), 'admin list name')
assert(list.data.checkinUrl.includes('/checkin'), 'checkin url')

const manual = await call(admin, {
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.11' },
  body: { action: 'checkinManual', memberId: member.id, slotId: slot.id },
})
assert(manual.status === 200 && manual.data.ok && manual.data.already, 'manual already present')

const ensure = await call(admin, {
  method: 'POST',
  url: '/api/admin',
  headers: { cookie },
  socket: { remoteAddress: '10.0.0.11' },
  body: { action: 'ensureCheckinCodes' },
})
assert(ensure.status === 200 && ensure.data.ok, 'ensure codes')

assert(weeklyVisitLimitForPlan('slowstart') === 2, 'slowstart limit')
assert(weeklyVisitLimitForPlan('standard') == null, 'standard unlimited')

{
  const fridayWeek = berlinWeekRange(friday)
  assert(fridayWeek.start === '2026-11-02' && fridayWeek.end === '2026-11-08', `week range ${fridayWeek.start}..${fridayWeek.end}`)
}

const slow = ensureCheckinCode(
  {
    id: 'm-slow-1',
    firstName: 'Sam',
    lastName: 'Slow',
    email: 'sam.slow@example.com',
    phone: '+491722222222',
    status: 'active',
    plan: 'slowstart',
    planName: 'Slow Start Tarif',
    price: 79.99,
    termMonths: 12,
    fee: 19.99,
    startDate: '2026-11-01',
    payMethod: 'transfer',
    payments: [],
    createdAt: '2026-10-01T10:00:00.000Z',
    consents: { earlyStart: true },
    source: 'admin',
  },
  new Set([member.checkinCode]),
)

const moSlot = findTrialSlot('mo|18:00 – 19:30|Boxen')
const diSlot = findTrialSlot('di|18:00 – 19:30|BJJ NoGi')
const miSlot = findTrialSlot('mi|18:00 – 19:30|Boxen')
const moEvening = findTrialSlot('mo|19:30 – 21:00|MMA Basic')
assert(moSlot && diSlot && miSlot && moEvening, 'week slots exist')

const mon = new Date('2026-11-02T17:10:00.000Z') // Mon 18:10 Berlin
const tue = new Date('2026-11-03T17:10:00.000Z')
const wed = new Date('2026-11-04T17:10:00.000Z')

const day1 = await performCheckin(
  { members: [slow], trials: [], checkins: [] },
  { code: slow.checkinCode, slotId: moSlot.id, now: mon },
)
assert(day1.ok && !day1.already, 'slow day1 ok')

const sameDaySecond = await performCheckin(
  { members: [slow], trials: [], checkins: [day1.entry] },
  { code: slow.checkinCode, slotId: moEvening.id, now: mon },
)
assert(sameDaySecond.ok && !sameDaySecond.already, 'same day second slot counts as one day')
assert(
  countUniqueCheckinDays([day1.entry, sameDaySecond.entry], slow.id, berlinWeekRange(mon)) === 1,
  'unique days still 1',
)

const day2 = await performCheckin(
  { members: [slow], trials: [], checkins: [day1.entry, sameDaySecond.entry] },
  { code: slow.checkinCode, slotId: diSlot.id, now: tue },
)
assert(day2.ok && !day2.already, 'slow day2 ok')

const day3 = await performCheckin(
  { members: [slow], trials: [], checkins: [day1.entry, sameDaySecond.entry, day2.entry] },
  { code: slow.checkinCode, slotId: miSlot.id, now: wed },
)
assert(!day3.ok && day3.error === 'limit' && day3.used === 2 && day3.limit === 2, 'slow day3 blocked')

const manualOverride = await performCheckin(
  { members: [slow], trials: [], checkins: [day1.entry, sameDaySecond.entry, day2.entry] },
  { manual: true, memberId: slow.id, slotId: miSlot.id, now: wed },
)
assert(manualOverride.ok && !manualOverride.already, 'manual overrides weekly limit')

const unlimited = await performCheckin(
  { members: [member], trials: [], checkins: [day1.entry, sameDaySecond.entry, day2.entry] },
  { code: member.checkinCode, slotId: miSlot.id, now: wed },
)
assert(unlimited.ok && !unlimited.already, 'standard unlimited across week')

{
  const stats = checkinStatsByMember([
    { memberId: member.id, day: '2026-11-02', at: '2026-11-02T17:00:00.000Z' },
    { memberId: member.id, day: '2026-11-03', at: '2026-11-03T17:00:00.000Z' },
    { memberId: 'other', day: '2026-11-03', at: '2026-11-03T18:00:00.000Z' },
  ], new Date('2026-11-03T12:00:00.000Z'))
  const mine = stats.get(member.id)
  assert(mine && mine.total === 2 && mine.thisWeek === 2 && mine.lastDay === '2026-11-03', 'member visit counter')
  const alone = checkinStatsForMember([], member.id)
  assert(alone.total === 0 && alone.thisWeek === 0, 'empty visit counter')
}

{
  const fresh = ensureCheckinCode(
    {
      id: 'm-withdraw-1',
      firstName: 'Enrico',
      lastName: 'Test',
      email: 'enrico.test@example.com',
      status: 'active',
      plan: 'first50',
      startDate: '2026-12-01',
      createdAt: '2026-12-01T12:24:18.391Z',
      consents: { earlyStart: false },
      source: 'online',
    },
    new Set(),
  )
  assert(withdrawalLastDay(fresh) === '2026-12-15', 'withdrawal ends 14 calendar days after signup')
  assert(trainingBlockedByWithdrawal(fresh, new Date('2026-12-10T12:00:00.000Z')), 'blocked without earlyStart in period')
  assert(!trainingBlockedByWithdrawal(fresh, new Date('2026-12-16T12:00:00.000Z')), 'allowed after period')
  const allowed = { ...fresh, consents: { earlyStart: true } }
  assert(!trainingBlockedByWithdrawal(allowed, new Date('2026-12-10T12:00:00.000Z')), 'earlyStart allows training in period')

  const blockedDoor = await performCheckin(
    { members: [fresh], trials: [], checkins: [] },
    { code: fresh.checkinCode, slotId: moSlot.id, now: new Date('2026-12-02T17:10:00.000Z') },
  )
  assert(!blockedDoor.ok && blockedDoor.error === 'withdrawal' && blockedDoor.until === '2026-12-15', 'door blocks without earlyStart')

  const blockedDesk = await performCheckin(
    { members: [fresh], trials: [], checkins: [] },
    { manual: true, memberId: fresh.id, slotId: moSlot.id, now: new Date('2026-12-02T17:10:00.000Z') },
  )
  assert(!blockedDesk.ok && blockedDesk.error === 'withdrawal', 'desk also blocks without earlyStart')

  const withConsent = await performCheckin(
    { members: [allowed], trials: [], checkins: [] },
    { code: allowed.checkinCode, slotId: moSlot.id, now: new Date('2026-12-02T17:10:00.000Z') },
  )
  assert(withConsent.ok && !withConsent.already, 'earlyStart checkin ok')
}

console.log('test-checkin: ok')
