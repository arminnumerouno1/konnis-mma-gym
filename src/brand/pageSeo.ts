import { COPY, FAQ } from './copy.ts'
import { GYM, GYM_ADDRESS } from './gym.ts'
import {
  AGB,
  HOUSE_RULES,
  IMPRESSUM,
  PRIVACY,
  WITHDRAWAL,
} from './legal.ts'
import { LOCAL_HUBS } from './localSeo.ts'
import { PUBLIC_PLANS } from './plans.ts'

export const PRERENDER_PATHS = [
  '/',
  '/mitglied',
  '/mma-leipzig',
  '/kampfsport-leipzig',
  '/impressum',
  '/datenschutz',
  '/agb',
  '/widerruf',
  '/kuendigen',
  '/hausordnung',
] as const

export type PrerenderPath = (typeof PRERENDER_PATHS)[number]

export type PageSeo = {
  path: PrerenderPath
  title: string
  description: string
  h1: string
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function blocksHtml(blocks: readonly { title: string; paragraphs: readonly string[] }[]): string {
  return blocks
    .map((block) => {
      const heading = block.title === 'Kopf' ? '' : `    <h2>${escapeHtml(block.title)}</h2>\n`
      const paras = block.paragraphs.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')
      return `${heading}${paras}`
    })
    .join('\n')
}

function navHtml(): string {
  return `    <nav aria-label="Seitenübersicht">
      <a href="/">${escapeHtml(COPY.gymName)}</a>
      <a href="/mitglied">${escapeHtml(COPY.ctaJoin)}</a>
      <a href="/mma-leipzig">MMA Leipzig</a>
      <a href="/kampfsport-leipzig">Kampfsport Leipzig</a>
      <a href="/impressum">${escapeHtml(COPY.impressum)}</a>
      <a href="/datenschutz">${escapeHtml(COPY.privacy)}</a>
      <a href="/agb">${escapeHtml(COPY.agb)}</a>
      <a href="/widerruf">${escapeHtml(COPY.withdraw)}</a>
      <a href="/kuendigen">${escapeHtml(COPY.cancelContract)}</a>
      <a href="/hausordnung">${escapeHtml(COPY.house)}</a>
    </nav>`
}

function wrapCrawl(inner: string): string {
  return `<article id="seo-crawl">
${navHtml()}
${inner}
  </article>`
}

export const PAGE_SEO: Record<PrerenderPath, PageSeo> = {
  '/': {
    path: '/',
    title: 'MMA Gym in Leipzig | KONNI MMA GYM | BJJ & Boxen',
    description:
      'MMA Gym in Leipzig von Konrad Dyrschka: MMA, Ringen, BJJ, Boxen und Kick- & Thai-Boxen im KONNI MMA GYM. Wittenberger Straße 15, Aufgang B. Jetzt Mitglied werden.',
    h1: `MMA Gym in Leipzig | ${COPY.gymName}`,
  },
  '/mitglied': {
    path: '/mitglied',
    title: `Mitglied werden · Online-Vertrag | ${COPY.gymName}`,
    description: `Mitgliedschaft im ${COPY.gymName} online abschließen. Tarife, Vertrag und Zahlung. ${GYM_ADDRESS}.`,
    h1: COPY.joinPageTitle,
  },
  '/mma-leipzig': {
    path: '/mma-leipzig',
    title: LOCAL_HUBS.mmaLeipzig.title,
    description: LOCAL_HUBS.mmaLeipzig.description,
    h1: LOCAL_HUBS.mmaLeipzig.h1,
  },
  '/kampfsport-leipzig': {
    path: '/kampfsport-leipzig',
    title: LOCAL_HUBS.kampfsportLeipzig.title,
    description: LOCAL_HUBS.kampfsportLeipzig.description,
    h1: LOCAL_HUBS.kampfsportLeipzig.h1,
  },
  '/impressum': {
    path: '/impressum',
    title: `Impressum | ${COPY.gymName}`,
    description: `Impressum der ${GYM.legalName}: Anschrift, Kontakt und gesetzliche Angaben. ${GYM_ADDRESS}.`,
    h1: IMPRESSUM.title,
  },
  '/datenschutz': {
    path: '/datenschutz',
    title: `Datenschutz | ${COPY.gymName}`,
    description: `Datenschutzerklärung der ${GYM.legalName}. Stand ${GYM.privacyStand}. ${GYM_ADDRESS}.`,
    h1: COPY.privacy,
  },
  '/agb': {
    path: '/agb',
    title: `AGB | ${COPY.gymName}`,
    description: `Allgemeine Geschäftsbedingungen der ${GYM.legalName}. Stand ${GYM.agbStand}. ${GYM_ADDRESS}.`,
    h1: COPY.agb,
  },
  '/widerruf': {
    path: '/widerruf',
    title: `Widerrufsbelehrung | ${COPY.gymName}`,
    description: `Widerrufsbelehrung und Muster-Widerrufsformular der ${GYM.legalName}. Stand ${WITHDRAWAL.stand}.`,
    h1: 'Widerrufsbelehrung',
  },
  '/kuendigen': {
    path: '/kuendigen',
    title: `Verträge kündigen | ${COPY.gymName}`,
    description: `Online-Mitgliedschaft kündigen oder widerrufen (§ 312k BGB). ${GYM.legalName}, ${GYM_ADDRESS}.`,
    h1: 'Verträge kündigen',
  },
  '/hausordnung': {
    path: '/hausordnung',
    title: `Hausordnung | ${COPY.gymName}`,
    description: `Hausordnung des ${COPY.gymName}. Regeln für Training und Besuch. ${GYM_ADDRESS}.`,
    h1: COPY.house,
  },
}

export function getPageSeo(path: string): PageSeo {
  const normalized = path === '' ? '/' : path.endsWith('/') && path !== '/' ? path.slice(0, -1) : path
  return PAGE_SEO[(normalized as PrerenderPath) in PAGE_SEO ? (normalized as PrerenderPath) : '/']
}

export function isPrerenderPath(path: string): path is PrerenderPath {
  return (PRERENDER_PATHS as readonly string[]).includes(path)
}

function homeCrawlInner(): string {
  const disciplines = COPY.disciplines
    .map(
      (item) => `      <h3>${escapeHtml(item.name)} ${escapeHtml(COPY.disciplinePlace)}</h3>
      <p><strong>${escapeHtml(item.tagline)}</strong> ${escapeHtml(item.text)}</p>`,
    )
    .join('\n')

  const people = COPY.whoPeople
    .map(([name, text]) => `      <p><strong>${escapeHtml(name)}:</strong> ${escapeHtml(text)}</p>`)
    .join('\n')

  const plans = PUBLIC_PLANS.map(
    (plan) =>
      `      <p><strong>${escapeHtml(plan.name)}</strong> ${escapeHtml(plan.price)}€ ${escapeHtml(plan.unit)}, ${escapeHtml(plan.term)}. ${plan.bullets.map(escapeHtml).join(' ')}</p>`,
  ).join('\n')

  const faq = FAQ.map(
    (item) => `      <h3>${escapeHtml(item.q)}</h3>
      <p>${escapeHtml(item.a)}</p>`,
  ).join('\n')

  const about = COPY.aboutParas.map((para) => `    <p>${escapeHtml(para)}</p>`).join('\n')

  return `    <h1>${escapeHtml(PAGE_SEO['/'].h1)}</h1>
    <p>MMA Gym in Leipzig: ${escapeHtml(COPY.gymName)} von ${escapeHtml(GYM.partners[0])} und ${escapeHtml(GYM.partners[1])} an der ${escapeHtml(GYM_ADDRESS)}. MMA in Leipzig, Ringen in Leipzig, BJJ in Leipzig, Boxen in Leipzig und Kick- &amp; Thai-Boxen in Leipzig. ${escapeHtml(COPY.heroHit)} ${escapeHtml(COPY.ctaJoinNow)}.</p>
${about}
    <p>${escapeHtml(COPY.aboutClose.replace('🥊', '').trim())} ${escapeHtml(COPY.aboutStreet)}, ${escapeHtml(COPY.aboutZip)}. ${escapeHtml(COPY.aboutWhen)}.</p>
    <h2>${escapeHtml(COPY.whoTitle)} ${escapeHtml(COPY.whoKicker)}</h2>
    <p>${escapeHtml(COPY.whoLead)}</p>
${people}
    <h2>${escapeHtml(COPY.trainTitle)} MMA Training Leipzig</h2>
    <p>Im ${escapeHtml(COPY.gymName)} Leipzig trainierst du MMA in Leipzig, Ringen in Leipzig, BJJ in Leipzig, Boxen in Leipzig und Kick- &amp; Thai-Boxen in Leipzig.</p>
${disciplines}
    <h2>${escapeHtml(COPY.priceTitle)} Mitglied werden</h2>
    <p>${escapeHtml(COPY.priceLead)} ${escapeHtml(COPY.priceFoot)}</p>
${plans}
    <p><a href="/mitglied">${escapeHtml(COPY.ctaJoinNow)}</a></p>
    <h2>${escapeHtml(COPY.faqTitle)}</h2>
${faq}
    <h2>${escapeHtml(COPY.contactTitle)}</h2>
    <p>${escapeHtml(GYM.legalName)}, ${escapeHtml(GYM_ADDRESS)}. Mail: <a href="mailto:${escapeHtml(GYM.email)}">${escapeHtml(GYM.email)}</a>. Telefon: <a href="${escapeHtml(GYM.phoneHref)}">${escapeHtml(GYM.phone)}</a>.</p>`
}

function hubCrawlInner(hubId: keyof typeof LOCAL_HUBS): string {
  const hub = LOCAL_HUBS[hubId]
  const leads = hub.lead.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')
  const story = hub.story.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')
  const beats = hub.beats
    .map((b) => `    <h3>${escapeHtml(b.title)}</h3>\n    <p>${escapeHtml(b.text)}</p>`)
    .join('\n')
  const schedule = hub.schedule.map((row) => `    <p>${escapeHtml(row)}</p>`).join('\n')
  const place = hub.place.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')
  const faqs = hub.faqs
    .map((item) => `    <h3>${escapeHtml(item.q)}</h3>\n    <p>${escapeHtml(item.a)}</p>`)
    .join('\n')
  return `    <h1>${escapeHtml(hub.h1)}</h1>
    <p>${escapeHtml(hub.hit)}</p>
${leads}
    <h2>${escapeHtml(hub.storyTitle)}</h2>
${story}
${beats}
    <h2>${escapeHtml(hub.scheduleNote)}</h2>
${schedule}
    <h2>${escapeHtml(hub.placeTitle)}</h2>
${place}
    <p>${escapeHtml(hub.placeNames)}</p>
    <h2>FAQ</h2>
${faqs}
    <h2>${escapeHtml(hub.closeTitle)}</h2>
    <p>${escapeHtml(hub.close)}</p>
    <p><a href="/mitglied">${escapeHtml(COPY.ctaJoinNow)}</a></p>`
}

function withdrawCrawlInner(): string {
  return `    <h1>${escapeHtml(PAGE_SEO['/widerruf'].h1)}</h1>
    <p>Stand: ${escapeHtml(WITHDRAWAL.stand)}</p>
${WITHDRAWAL.provider.map((line) => `    <p>${escapeHtml(line)}</p>`).join('\n')}
    <h2>Widerrufsrecht</h2>
${WITHDRAWAL.right.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')}
    <h2>Folgen des Widerrufs</h2>
${WITHDRAWAL.effects.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')}
    <h2>Erklärung zum Leistungsbeginn während der Widerrufsfrist</h2>
${WITHDRAWAL.early.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')}
    <h2>Muster-Widerrufsformular</h2>
    <p>${escapeHtml(WITHDRAWAL.formLead)}</p>
${WITHDRAWAL.form.map((p) => `    <p>${escapeHtml(p)}</p>`).join('\n')}
    <p><a href="/legal/widerrufsbelehrung.pdf">${escapeHtml(COPY.withdrawPdf)}</a></p>`
}

export function buildPageCrawlBody(path: PrerenderPath): string {
  if (path === '/') {
    // Full home crawl stays in seo.ts (kursplan + FAQ + Konrad). This is a fallback.
    return wrapCrawl(homeCrawlInner())
  }
  if (path === '/mma-leipzig') return wrapCrawl(hubCrawlInner('mmaLeipzig'))
  if (path === '/kampfsport-leipzig') return wrapCrawl(hubCrawlInner('kampfsportLeipzig'))
  if (path === '/mitglied') {
    return wrapCrawl(`    <h1>${escapeHtml(PAGE_SEO['/mitglied'].h1)}</h1>
    <p>${escapeHtml(COPY.joinPageLead)}</p>
    <p>${escapeHtml(COPY.priceLead)}</p>
${PUBLIC_PLANS.map((plan) => `    <p><strong>${escapeHtml(plan.name)}</strong> ${escapeHtml(plan.price)}€ ${escapeHtml(plan.unit)}, ${escapeHtml(plan.term)}.</p>`).join('\n')}
    <p>${escapeHtml(GYM.legalName)}, ${escapeHtml(GYM_ADDRESS)}.</p>`)
  }
  if (path === '/impressum') {
    const rows = IMPRESSUM.rows
      .map((row) => {
        const value =
          row.label === 'Umsetzung'
            ? `<a href="${escapeHtml(GYM.siteBy.url)}">${escapeHtml(GYM.siteBy.name)}</a>`
            : escapeHtml(row.value)
        return `    <p><strong>${escapeHtml(row.label)}:</strong> ${value}</p>`
      })
      .join('\n')
    return wrapCrawl(`    <h1>${escapeHtml(IMPRESSUM.title)}</h1>
${rows}
${IMPRESSUM.notes.map((n) => `    <p>${escapeHtml(n)}</p>`).join('\n')}
${blocksHtml(IMPRESSUM.blocks)}`)
  }
  if (path === '/datenschutz') {
    return wrapCrawl(`    <h1>${escapeHtml(COPY.privacy)}</h1>
    <p>Stand: ${escapeHtml(GYM.privacyStand)}</p>
${blocksHtml(PRIVACY)}`)
  }
  if (path === '/agb') {
    return wrapCrawl(`    <h1>${escapeHtml(COPY.agb)}</h1>
    <p>Stand: ${escapeHtml(GYM.agbStand)}</p>
${blocksHtml(AGB)}`)
  }
  if (path === '/widerruf') return wrapCrawl(withdrawCrawlInner())
  if (path === '/kuendigen') {
    return wrapCrawl(`    <h1>${escapeHtml(PAGE_SEO['/kuendigen'].h1)}</h1>
    <p>Hier kannst du eine online abgeschlossene Mitgliedschaft kündigen oder widerrufen — gesetzliche Kündigungsschaltfläche nach § 312k BGB.</p>
    <p>Alternativ per E-Mail an <a href="mailto:${escapeHtml(GYM.legalEmail)}">${escapeHtml(GYM.legalEmail)}</a>.</p>
    <p>Widerruf innerhalb von 14 Tagen: siehe <a href="/widerruf">${escapeHtml(COPY.withdraw)}</a>.</p>`)
  }
  if (path === '/hausordnung') {
    return wrapCrawl(`    <h1>${escapeHtml(COPY.house)}</h1>
${blocksHtml(HOUSE_RULES)}`)
  }
  return wrapCrawl(`    <h1>${escapeHtml(getPageSeo(path).h1)}</h1>`)
}

export { escapeHtml as escapeSeoHtml }
