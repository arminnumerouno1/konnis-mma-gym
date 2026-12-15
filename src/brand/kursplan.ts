import {
  KURSPLAN as RAW_KURSPLAN,
  KURSPLAN_DAYS as RAW_DAYS,
  KURSPLAN_TIMES as RAW_TIMES,
  kursLevelLabel as rawKursLevelLabel,
  kursplanByDay as rawKursplanByDay,
  openingHoursFromKursplan as rawOpeningHours,
  trialSlots as rawTrialSlots,
  findTrialSlot as rawFindTrialSlot,
  trialSlotLabel as rawTrialSlotLabel,
} from '../../server/kursplan.mjs'

export type KursLevel = 'all' | 'advanced'

export type KursSlot = {
  title: string
  level: KursLevel
  /** Own time label when it differs from the row (e.g. Saturday Open Mat). */
  when?: string
  accent: 'red' | 'blue' | 'green' | 'orange' | 'purple' | 'teal' | 'gold'
}

export type KursCell = KursSlot | null

export type KursDay = {
  id: string
  short: string
  label: string
}

export const KURSPLAN_DAYS = RAW_DAYS as readonly KursDay[]

export const KURSPLAN_TIMES = RAW_TIMES as readonly string[]

export const KURSPLAN = RAW_KURSPLAN as KursCell[][]

export function kursLevelLabel(level: KursLevel) {
  return rawKursLevelLabel(level) as 'Fortgeschrittene' | 'Alle Level'
}

const BEGINNER_TITLES = new Set(['Boxen Basic', 'MMA Basic', 'Open Mat'])

export function isBeginnerFriendlyTitle(title: string) {
  return BEGINNER_TITLES.has(title)
}

/** Next upcoming class today (Europe/Berlin), or null if none left / Sunday. */
export function nextClassToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? ''
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0')
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0')
  const dayMap: Record<string, string> = {
    Mon: 'mo',
    Tue: 'di',
    Wed: 'mi',
    Thu: 'do',
    Fri: 'fr',
    Sat: 'sa',
  }
  const dayId = dayMap[weekday]
  if (!dayId) return null
  const dayPlan = kursplanByDay().find((row) => row.day.id === dayId)
  if (!dayPlan) return null
  const nowMinutes = hour * 60 + minute
  for (const entry of dayPlan.entries) {
    const start = entry.time.split('–')[0]?.trim() ?? ''
    const [h, m] = start.split(':').map(Number)
    if (!Number.isFinite(h) || !Number.isFinite(m)) continue
    if (h * 60 + m >= nowMinutes - 15) {
      return {
        dayLabel: dayPlan.day.label,
        time: entry.time,
        title: entry.slot.title,
        level: entry.slot.level,
      }
    }
  }
  return null
}

export type KursDayEntry = {
  time: string
  slot: KursSlot
}

export type KursDayPlan = {
  day: KursDay
  entries: KursDayEntry[]
}

/** Courses grouped by day for the stacked mobile layout. Empty days stay listed. */
export function kursplanByDay(): KursDayPlan[] {
  return rawKursplanByDay() as KursDayPlan[]
}

export type TrialSlot = {
  id: string
  dayId: string
  dayLabel: string
  time: string
  title: string
  level: KursLevel
  label: string
}

export function trialSlots(): TrialSlot[] {
  return rawTrialSlots() as TrialSlot[]
}

export function findTrialSlot(slotId: string): TrialSlot | null {
  return (rawFindTrialSlot(slotId) as TrialSlot | null) ?? null
}

export function trialSlotLabel(slot: TrialSlot) {
  return rawTrialSlotLabel(slot) as string
}

/** Merge course blocks into opening windows; gaps over 90 minutes stay separate. */
export function openingHoursFromKursplan(gapMinutes = 90) {
  return rawOpeningHours(gapMinutes) as Array<{
    day: KursDay
    label: string
    hours: string
    windows: string[]
  }>
}
