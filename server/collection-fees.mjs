import { setPayment } from './member-model.mjs'

/** Mahngebühr bei fehlgeschlagener / nicht rechtzeitiger Abbuchung (Endpreis inkl. MwSt.). */
export const MAHN_FEE_EUR = 5

/** Rücklastschriftgebühr bei vom Mitglied zu vertretender SEPA-Rücklastschrift (Endpreis inkl. MwSt.). */
export const RETURN_FEE_EUR = 10

/** Automatische Mahn-/Rücklastschriftgebühren gelten erst ab diesem Beitragsmonat (YYYY-MM). */
export const COLLECTION_FEES_START_YM = '2027-01'

export const MAHN_FEE_KIND = 'mahnfee'
export const RETURN_FEE_KIND = 'returnfee'

export function collectionFeesActiveForPeriod(period) {
  const ym = String(period || '').slice(0, 7)
  return /^\d{4}-\d{2}$/.test(ym) && ym >= COLLECTION_FEES_START_YM
}

export function paymentFeeKinds() {
  return [MAHN_FEE_KIND, RETURN_FEE_KIND]
}

export function isPaymentFeeKind(kind) {
  return kind === MAHN_FEE_KIND || kind === RETURN_FEE_KIND
}

export function feePeriodLabel(kind, period) {
  if (kind === MAHN_FEE_KIND) return `Mahngebühr ${period}`
  if (kind === RETURN_FEE_KIND) return `Rücklastschrift ${period}`
  return period
}

/** SEPA-Rücklastschrift / SEPA-Fail erkennen. */
export function isSepaCollectionFailure(member, invoice = null) {
  if (member?.stripe?.collection === 'sepa') return true
  if (member?.payMethod === 'sepa') return true
  const types = []
  const pmTypes = invoice?.payment_settings?.payment_method_types
  if (Array.isArray(pmTypes)) types.push(...pmTypes)
  const attemptType = invoice?.last_finalization_error?.payment_method?.type
  if (attemptType) types.push(attemptType)
  const chargePm = invoice?.charge?.payment_method_details?.type
  if (chargePm) types.push(chargePm)
  return types.some((t) => String(t).includes('sepa'))
}

/** Je Beitragsmonat höchstens einmal hinterlegen (egal ob noch offen oder schon bezahlt). */
function hasFee(member, kind, period) {
  return (member?.payments ?? []).some((row) => row.kind === kind && row.period === period)
}

/**
 * Hinterlegt automatische Gebühren nach fehlgeschlagener Abbuchung.
 * Mahngebühr 5€ einmal pro Beitragsmonat; bei SEPA zusätzlich Rücklastschrift 10€.
 */
export function applyCollectionFailureFees(
  member,
  { period, sepa = false, source = 'stripe', ref = null, note = '' } = {},
  today,
) {
  const ym = String(period || '').slice(0, 7)
  if (!collectionFeesActiveForPeriod(ym)) return { member, added: [] }

  let next = member
  const added = []

  if (!hasFee(next, MAHN_FEE_KIND, ym)) {
    next = setPayment(
      next,
      {
        period: ym,
        kind: MAHN_FEE_KIND,
        status: 'open',
        amount: MAHN_FEE_EUR,
        source,
        ref,
        note: note || 'Mahngebühr · Abbuchung fehlgeschlagen oder nicht rechtzeitig',
      },
      today,
    )
    added.push({ kind: MAHN_FEE_KIND, amount: MAHN_FEE_EUR, period: ym })
  }

  if (sepa && !hasFee(next, RETURN_FEE_KIND, ym)) {
    next = setPayment(
      next,
      {
        period: ym,
        kind: RETURN_FEE_KIND,
        status: 'open',
        amount: RETURN_FEE_EUR,
        source,
        ref,
        note: note || 'Rücklastschriftgebühr',
      },
      today,
    )
    added.push({ kind: RETURN_FEE_KIND, amount: RETURN_FEE_EUR, period: ym })
  }

  return { member: next, added }
}

/**
 * Mahngebühr für Überweiser / manuelle Mahnung ab 1. Mahnung (einmal pro offenem Monat).
 */
export function applyMahnFeesForOpenMonths(member, { periods = [], source = 'mahnung', ref = null } = {}, today) {
  let next = member
  const added = []
  for (const period of periods) {
    const ym = String(period || '').slice(0, 7)
    if (!collectionFeesActiveForPeriod(ym)) continue
    if (hasFee(next, MAHN_FEE_KIND, ym)) continue
    next = setPayment(
      next,
      {
        period: ym,
        kind: MAHN_FEE_KIND,
        status: 'open',
        amount: MAHN_FEE_EUR,
        source,
        ref,
        note: 'Mahngebühr · Beitrag nicht rechtzeitig gezahlt',
      },
      today,
    )
    added.push({ kind: MAHN_FEE_KIND, amount: MAHN_FEE_EUR, period: ym })
  }
  return { member: next, added }
}
