import { useEffect, useRef, useState } from 'react'
import { COPY, FAQ } from '../brand/copy'
import { GYM, GYM_ADDRESS } from '../brand/gym'
import { KONRAD } from '../brand/konrad'
import { PRESS } from '../brand/press'
import { GOOGLE_REVIEWS } from '../brand/reviews'
import {
  KURSPLAN,
  KURSPLAN_DAYS,
  KURSPLAN_TIMES,
  isBeginnerFriendlyTitle,
  kursLevelLabel,
  kursplanByDay,
  nextClassToday,
  openingHoursFromKursplan,
} from '../brand/kursplan'
import { PUBLIC_PLANS, termTotalLabel, type Plan } from '../brand/plans'
import { hasExtrasConsent, onConsentChange } from '../lib/consent'
import { Link } from '../lib/Link'
import { href } from '../lib/router'
import { scrollToHash } from '../lib/scroll'
import { useSiteMotion } from '../lib/useSiteMotion'
import { InstagramIcon } from '../components/InstagramIcon'

const KURSPLAN_BY_DAY = kursplanByDay()
const OPENING_HOURS = openingHoursFromKursplan()

const KONRAD_FACTS: Array<[string, string]> = [
  [KONRAD.record, 'Pro-Rekord'],
  [`${KONRAD.koTkoWins} KOs`, 'KO / TKO'],
  [String(KONRAD.currentStreak), 'Siege in Folge'],
  [`${(KONRAD.heightCm / 100).toFixed(2).replace('.', ',')} m`, 'Größe'],
  [KONRAD.oktagonRecord, 'OKTAGON'],
  ['Bundesliga', 'Ringer'],
]

function SoftEntry({ size = 'md' }: { size?: 'md' | 'xl' }) {
  const xl = size === 'xl' ? ' btn-xl' : ''
  return (
    <div className="soft-entry">
      <a className={`btn btn-ghost${xl}`} href={GYM.whatsapp} target="_blank" rel="noreferrer">
        {COPY.ctaWhatsApp}
      </a>
      <a className={`btn btn-ghost${xl}`} href={GYM.phoneHref}>
        Anrufen
      </a>
    </div>
  )
}

function PlanCard({ plan }: { plan: Plan }) {
  return (
    <article className={`price-card accent-${plan.accent}${plan.featured ? ' is-featured' : ''}`}>
      {plan.featured ? <p className="price-featured">{COPY.priceFeatured}</p> : null}
      <p className="price-tag">{plan.term}</p>
      <h3>{plan.name}</h3>
      <p className="price-term">{plan.tag}</p>
      <p className="price-sum">
        <strong>{plan.price}€</strong>
        <span>{plan.unit}</span>
      </p>
      <p className="plan-includes">{plan.includes}</p>
      {plan.id === 'daypass' ? null : (
        <p className="price-fee">
          <strong>{COPY.signupFeePrice}</strong>
          <span>{COPY.signupFeeLabel}</span>
        </p>
      )}
      <p className="price-tax">{COPY.priceTaxNote}</p>
      {termTotalLabel(plan) ? (
        <p className="price-total">
          {COPY.termTotalLabel}: {termTotalLabel(plan)}
        </p>
      ) : null}
      {plan.id === 'daypass' ? null : <p className="price-cancel-after">{COPY.priceCancelAfter}</p>}
      <ul>
        {plan.bullets.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <Link className="btn btn-solid" href={href('join', { plan: plan.id })}>
        {plan.id === 'daypass' ? 'Day Pass' : COPY.ctaJoin}
      </Link>
    </article>
  )
}

function GymMap() {
  const [extras, setExtras] = useState(() => hasExtrasConsent())

  useEffect(() => onConsentChange((choice) => setExtras(choice.extras)), [])

  return (
    <div className="gym-map">
      {extras ? (
        <iframe
          title="KONNI MMA GYM, Wittenberger Straße 15, Aufgang B, Leipzig"
          src={GYM.mapsEmbed}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div className="map-fallback">
          <p className="map-fallback-title">{COPY.mapFallbackTitle}</p>
          <p>{COPY.mapDirections}</p>
          <p>
            <a href={GYM.whatsapp} target="_blank" rel="noreferrer">
              {COPY.ctaWhatsApp}
            </a>
            {' · '}
            <a href={GYM.phoneHref}>{GYM.phone}</a>
          </p>
        </div>
      )}
      <a className="btn btn-ghost" href={GYM.mapsUrl} target="_blank" rel="noreferrer">
        In Karten öffnen
      </a>
    </div>
  )
}

function FighterInstagram({ url, handle }: { url: string; handle: string }) {
  return (
    <a className="fighter-ig" href={url} target="_blank" rel="noreferrer" aria-label={`${handle} auf Instagram`}>
      <span className="fighter-ig-icon">
        <InstagramIcon size={18} />
      </span>
      <span>{handle}</span>
    </a>
  )
}

function EsnPartner() {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(GYM.esn.code)
      setCopied(true)
      setCopyError(false)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
      setCopyError(true)
    }
  }

  return (
    <section className="esn esn-compact" id="esn" data-reveal aria-label="ESN Partner · Werbung">
      <div className="esn-inner">
        <a className="esn-brand" href={GYM.esn.url} target="_blank" rel="noopener noreferrer">
          <img src={GYM.esn.logo} alt="ESN · Elite Sports Nutrients" width={1024} height={724} />
        </a>
        <div className="esn-copy">
          <p className="esn-kicker">
            <span className="esn-ad-label">{COPY.esnAdLabel}</span>
            <span>{COPY.esnKicker}</span>
          </p>
          <h2>{COPY.esnTitle}</h2>
          <p className="esn-lead">{COPY.esnLead}</p>
          <div className="esn-deal">
            <p className="esn-off">
              <strong>{GYM.esn.discount}</strong>
              <span>Rabatt</span>
            </p>
            <div className="esn-code-wrap">
              <span className="esn-ad-label esn-ad-label-code">{COPY.esnAdLabel}</span>
              <span className="esn-code-label">{COPY.esnCodeLabel}</span>
              <p className="esn-code" aria-label={`Werbung · Rabattcode ${GYM.esn.code}`}>
                {GYM.esn.code}
              </p>
              <button className="btn btn-ghost esn-copy-btn" type="button" onClick={() => void copyCode()}>
                {copied ? COPY.esnCopied : COPY.esnCopy}
              </button>
              {copyError ? <p className="esn-copy-error">{COPY.copyFail}</p> : null}
            </div>
          </div>
          <div className="esn-actions">
            <a className="btn btn-ghost" href={GYM.esn.url} target="_blank" rel="noopener noreferrer">
              {COPY.esnCta}
            </a>
            <p className="esn-hint">{COPY.esnHint}</p>
          </div>
        </div>
      </div>
    </section>
  )
}

function FaqList() {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="faq-list">
      {FAQ.map((item, index) => {
        const isOpen = open === index
        return (
          <div key={item.q} className={`faq-item ${isOpen ? 'is-open' : ''}`}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : index)}>
              {item.q}
            </button>
            {isOpen ? <p>{item.a}</p> : null}
          </div>
        )
      })}
    </div>
  )
}

function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const video = ref.current
    if (!video) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const mobile = window.matchMedia('(max-width: 767px)').matches
    const src = mobile
      ? '/videos/hero/konni-hero-web-720p.mp4?v=7'
      : '/videos/hero/konni-hero-web-1080p.mp4?v=7'

    video.muted = true
    video.defaultMuted = true
    video.playsInline = true
    video.loop = true
    video.setAttribute('muted', '')
    video.setAttribute('playsinline', '')
    video.setAttribute('webkit-playsinline', '')
    if (video.getAttribute('src') !== src) {
      video.src = src
      video.load()
    }

    const tryPlay = () => {
      void video.play().catch(() => {
        window.setTimeout(() => void video.play().catch(() => {}), 500)
      })
    }

    const onEnded = () => {
      video.currentTime = 0
      tryPlay()
    }

    const onVis = () => {
      if (document.visibilityState === 'visible' && video.paused) tryPlay()
    }

    video.addEventListener('ended', onEnded)
    video.addEventListener('canplay', tryPlay)
    document.addEventListener('visibilitychange', onVis)
    tryPlay()

    return () => {
      video.removeEventListener('ended', onEnded)
      video.removeEventListener('canplay', tryPlay)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  return (
    <video
      ref={ref}
      className="hero-video"
      autoPlay
      muted
      loop
      playsInline
      preload="auto"
      poster="/videos/hero/konni-hero-web-poster.jpg?v=7"
      aria-hidden="true"
      tabIndex={-1}
    />
  )
}

function TodayChip() {
  const [next, setNext] = useState(() => nextClassToday())

  useEffect(() => {
    const tick = () => setNext(nextClassToday())
    tick()
    const id = window.setInterval(tick, 60_000)
    return () => window.clearInterval(id)
  }, [])

  if (!next) return null

  return (
    <a className="today-chip" href="/#plan">
      <span className="today-chip-label">{COPY.heroTodayLabel}</span>
      <strong>
        {next.time} · {next.title}
      </strong>
    </a>
  )
}

function PublicDock() {
  return (
    <div className="public-dock" role="navigation" aria-label="Schnellkontakt">
      <a href={GYM.whatsapp} target="_blank" rel="noreferrer">
        {COPY.ctaWhatsApp}
      </a>
      <a href={GYM.phoneHref}>Anrufen</a>
      <Link href={href('join')}>{COPY.ctaJoin}</Link>
    </div>
  )
}

export function Home() {
  useSiteMotion(true)

  useEffect(() => {
    let timer = 0
    const go = () => {
      if (!window.location.hash) return
      scrollToHash()
    }
    timer = window.setTimeout(go, 50)
    window.addEventListener('popstate', go)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('popstate', go)
    }
  }, [])

  return (
    <main className="home">
      <section className="hero-slam" id="top">
        <HeroVideo />
        <div className="hero-video-shade" aria-hidden="true" />
        <div className="hero-flash" aria-hidden="true" />
        <div className="hero-slash" aria-hidden="true" />
        <div className="hero-poster">
          <div className="hero-logo-wrap">
            <img className="hero-logo ghost red" src={GYM.logo} alt="" width={1036} height={1125} />
            <img className="hero-logo" src={GYM.logo} alt={GYM.name} width={1036} height={1125} />
          </div>
          <p className="hero-stamp">
            <a href={GOOGLE_REVIEWS.reviewsUrl} target="_blank" rel="noopener noreferrer">
              <span className="hero-stamp-stars" aria-hidden="true">
                ★★★★★
              </span>
              <span className="hero-stamp-label">{GOOGLE_REVIEWS.count}+ Google Bewertungen</span>
            </a>
          </p>
          <h1>
            <span className="sr-only">MMA Gym in Leipzig. </span>
            <span className="hero-name">
              KONNI MMA
              <br />
              GYM
            </span>
            <span className="hero-mma">{COPY.heroMma}</span>
            <span className="hero-city">{COPY.heroCity}</span>
          </h1>
        </div>
        <p className="hero-hit">
          {COPY.heroHitLines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </p>
        <TodayChip />
        <div className="hero-actions">
          <Link className="btn btn-solid btn-xl" href={href('join')}>
            {COPY.ctaJoinNow}
          </Link>
        </div>
      </section>

      <p className="tape" aria-hidden="true">
        <span>{COPY.tape}</span>
        <span>{COPY.tape}</span>
      </p>

      <section className="halle halle-featured" aria-label="Die Halle">
        {(
          [
            [GYM.hall.cageStrip, 'MMA-Käfig in der KONNI Arena'],
            [GYM.hall.floor, 'Trainingsfläche mit Hex-Licht'],
          ] as const
        ).map(([src, alt]) => (
          <img key={src} src={src} alt={alt} width={960} height={720} loading="lazy" />
        ))}
      </section>

      <section className="tour" id="tour" data-reveal aria-label={COPY.tourTitle}>
        <div className="tour-head">
          <p className="tour-kicker">{COPY.tourKicker}</p>
          <h2>{COPY.tourTitle}</h2>
        </div>
        <div className="tour-phone">
          <video
            className="tour-video"
            controls
            playsInline
            preload="none"
            poster={GYM.tour.poster}
            width={720}
            height={1280}
          >
            <source src={GYM.tour.video} type="video/mp4" />
          </video>
        </div>
      </section>

      <section className="opening" id="studio" data-reveal>
        <p className="opening-kicker">{COPY.aboutKicker}</p>
        <p className="opening-date">{COPY.aboutDate}</p>
        <h2>
          {COPY.aboutTitleStart}
          <br />
          <span className="opening-when">{COPY.aboutTitleDate}</span>
        </h2>
        <div className="opening-copy">
          {COPY.aboutParas.map((para) => (
            <p key={para}>{para}</p>
          ))}
        </div>
        <div className="opening-card">
          <p>
            <strong>Ort</strong> {COPY.aboutPlace}
          </p>
          <p>
            {COPY.aboutStreet}
            <br />
            {COPY.aboutZip}
          </p>
          <p>
            <strong>Zeiten</strong> <span className="opening-when">{COPY.aboutWhen}</span>
          </p>
        </div>
        <p className="opening-close">{COPY.aboutClose}</p>
        <div className="opening-actions">
          <Link className="btn btn-ghost btn-xl" href="/#preise">
            {COPY.aboutToPrices}
          </Link>
          <SoftEntry />
        </div>
      </section>

      <section className="who" id="wer" data-reveal>
        <p className="who-kicker">{COPY.whoKicker}</p>
        <h2>{COPY.whoTitle}</h2>
        <p className="who-lead">{COPY.whoLead}</p>
        <ul className="who-grid">
          {COPY.whoPeople.map(([name, text]) => (
            <li key={name} className={name.startsWith('Jugend') ? 'who-youth' : undefined}>
              <h3>{name}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
        <div className="who-actions">
          <Link className="btn btn-solid" href="/#preise">
            {COPY.whoToPrices}
          </Link>
          <SoftEntry />
        </div>
      </section>

      <section className="impact" id="training">
        <p className="impact-kicker">{COPY.trainTitle}</p>
        {COPY.disciplines.map((item, index) => (
          <article className="impact-row" key={item.name}>
            <span>{index + 1}.</span>
            <h3>
              {item.name} <span className="impact-place">{COPY.disciplinePlace}</span>
            </h3>
            <p className="impact-tagline">{item.tagline}</p>
            <p className="impact-text">{item.text}</p>
          </article>
        ))}
      </section>

      <section className="block schedule" id="plan" data-reveal>
        <h2>{COPY.planTitle}</h2>
        <p className="lead">{COPY.planNote}</p>
        <p className="lead plan-glossary">
          {COPY.planBeginnerHint}: Boxen Basic, MMA Basic.
          <br />
          {COPY.planSparringHint} {COPY.planOpenMatHint}
        </p>
        <p className="lead">{COPY.planNoteYouth}</p>
        <div className="kursplan-legend" aria-hidden="true">
          <span className="kursplan-legend-all">{COPY.planLegendAll}</span>
          <span className="kursplan-legend-advanced">{COPY.planLegendAdvanced}</span>
          <span className="kursplan-legend-beginner">{COPY.planBeginnerHint}</span>
        </div>
        <div className="schedule-frame">
          <div className="kursplan-scroll kursplan-desktop">
            <table className="kursplan-table">
              <thead>
                <tr>
                  <th scope="col">Zeit</th>
                  {KURSPLAN_DAYS.map((day) => (
                    <th key={day.id} scope="col">
                      {day.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {KURSPLAN_TIMES.map((time, rowIndex) => (
                  <tr key={time}>
                    <th scope="row">{time}</th>
                    {KURSPLAN[rowIndex].map((cell, dayIndex) => {
                      const day = KURSPLAN_DAYS[dayIndex]
                      if (!cell) {
                        return (
                          <td key={day.id} className="kursplan-empty">
                            <span>{COPY.planEmpty}</span>
                          </td>
                        )
                      }
                      const beginner = isBeginnerFriendlyTitle(cell.title)
                      return (
                        <td
                          key={day.id}
                          className={`kursplan-slot accent-${cell.accent}${beginner ? ' is-beginner' : ''}`}
                        >
                          {cell.when ? <span className="kursplan-when">{cell.when}</span> : null}
                          <strong>{cell.title}</strong>
                          <span className={`kursplan-level is-${cell.level}`}>{kursLevelLabel(cell.level)}</span>
                          {beginner ? <span className="kursplan-beginner">{COPY.planBeginnerHint}</span> : null}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="kursplan-mobile">
            {KURSPLAN_BY_DAY.map(({ day, entries }) => (
              <article key={day.id} className={`kursplan-day day-${day.id}`}>
                <h3>{day.label}</h3>
                {entries.length ? (
                  <ul>
                    {entries.map((entry) => {
                      const beginner = isBeginnerFriendlyTitle(entry.slot.title)
                      return (
                        <li
                          key={`${day.id}-${entry.time}-${entry.slot.title}`}
                          className={`kursplan-slot accent-${entry.slot.accent}${beginner ? ' is-beginner' : ''}`}
                        >
                          <span className="kursplan-when">{entry.time}</span>
                          <strong>{entry.slot.title}</strong>
                          <span className={`kursplan-level is-${entry.slot.level}`}>
                            {kursLevelLabel(entry.slot.level)}
                          </span>
                          {beginner ? <span className="kursplan-beginner">{COPY.planBeginnerHint}</span> : null}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="kursplan-empty">{COPY.planEmpty}</p>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="duo" id="team">
        <article className="duo-card">
          <div className="duo-shot">
            <img src={GYM.konrad} alt={COPY.konradName} width={720} height={1520} />
          </div>
          <div className="duo-copy">
            <FighterInstagram url={GYM.konradInstagram} handle={GYM.konradInstagramHandle} />
            <p className="fighter-kicker">{COPY.konradRole}</p>
            <h2 id="konrad-dyrschka">
              KONRAD
              <br />
              DYRSCHKA
            </h2>
            <ul className="fighter-facts">
              {KONRAD_FACTS.map(([value, label]) => (
                <li key={label}>
                  <strong>{value}</strong>
                  <span>{label}</span>
                </li>
              ))}
            </ul>
            <p className="fighter-bio">{COPY.konradBio}</p>
            <p className="fighter-bio">
              {KONRAD.record} Pro · {KONRAD.oktagonRecord} OKTAGON · {KONRAD.currentStreak} Siege in Folge ·{' '}
              {KONRAD.recordNote}
            </p>
          </div>
        </article>
        <article className="duo-card">
          <div className="duo-shot">
            <img src={GYM.mehmet} alt={COPY.mehmetName} width={1374} height={1206} />
          </div>
          <div className="duo-copy">
            <FighterInstagram url={GYM.mehmetInstagram} handle={GYM.mehmetInstagramHandle} />
            <p className="fighter-kicker">{COPY.mehmetRole}</p>
            <h2>
              MEHMET
              <br />
              CELIK
            </h2>
            <p>{COPY.mehmetBio}</p>
          </div>
        </article>
      </section>

      <section className="press press-compact" id="presse" data-reveal aria-label="Presse über Konrad Dyrschka">
        <div className="press-head">
          <p className="press-kicker">{COPY.pressKicker}</p>
          <h2>{COPY.pressTitle}</h2>
          <p className="press-lead">{COPY.pressLead}</p>
        </div>
        <ul className="press-grid">
          {PRESS.map((item) => (
            <li key={item.href}>
              <a className="press-item" href={item.href} target="_blank" rel="noopener noreferrer">
                <span className={`press-logo is-${item.outlet.toLowerCase()}`}>
                  <img src={item.logo} alt={item.logoAlt} width={160} height={160} loading="lazy" />
                </span>
                <strong>{item.title}</strong>
                <span className="press-line">{item.line}</span>
                <span className="press-go">{COPY.pressOpen}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="reviews" id="rezensionen" data-reveal aria-label="Google-Rezensionen">
        <div className="reviews-head">
          <p className="reviews-kicker">{COPY.reviewsKicker}</p>
          <h2>{COPY.reviewsTitle}</h2>
          <p className="reviews-lead">{COPY.reviewsLead}</p>
          <p className="reviews-score" aria-label={`${GOOGLE_REVIEWS.ratingLabel} von 5, ${GOOGLE_REVIEWS.countLabel}`}>
            <span className="reviews-stars" aria-hidden="true">
              {'★★★★★'}
            </span>
            <strong>{GOOGLE_REVIEWS.ratingLabel}</strong>
            <span>
              {COPY.reviewsOnGoogle} · {GOOGLE_REVIEWS.countLabel}
            </span>
          </p>
        </div>
        <ul className="reviews-grid">
          {GOOGLE_REVIEWS.quotes.slice(0, 3).map((item) => (
            <li key={item.name}>
              <figure className="review-card">
                <div className="review-meta">
                  <span className="review-stars" aria-hidden="true">
                    {'★★★★★'}
                  </span>
                  <figcaption>
                    <strong>{item.name}</strong>
                    <span>{COPY.reviewsSource}</span>
                  </figcaption>
                </div>
                <blockquote>
                  <p>{item.text}</p>
                </blockquote>
              </figure>
            </li>
          ))}
        </ul>
        <div className="reviews-actions">
          <a className="btn btn-solid" href={GYM.googleReviews} target="_blank" rel="noopener noreferrer">
            {COPY.reviewsReadAll}
          </a>
          <a className="btn btn-ghost" href={GYM.googleProfile} target="_blank" rel="noopener noreferrer">
            {COPY.reviewsWrite}
          </a>
        </div>
      </section>

      <section className="block pricing" id="preise" data-reveal>
        <h2>{COPY.priceTitle}</h2>
        <p className="lead">{COPY.priceLead}</p>
        <div className="price-grid">
          {PUBLIC_PLANS.map((plan) => (
            <PlanCard key={plan.id} plan={plan} />
          ))}
        </div>
        <p className="price-foot">{COPY.priceFoot}</p>
        <div className="price-close">
          <p>{COPY.priceClose}</p>
          <Link className="btn btn-solid btn-xl" href={href('join')}>
            {COPY.ctaJoinNow}
          </Link>
          <SoftEntry size="xl" />
        </div>
      </section>

      <section className="block faq" id="faq">
        <h2>{COPY.faqTitle}</h2>
        <FaqList />
      </section>

      <section className="block contact" id="kontakt">
        <h2>{COPY.contactTitle}</h2>
        <div className="contact-grid">
          <div>
            <p>
              {GYM_ADDRESS}
              <br />
              <a href={`mailto:${GYM.email}`}>{GYM.email}</a>
              <br />
              <a href={GYM.phoneHref}>{GYM.phone}</a>
              <br />
              <a href={GYM.whatsapp} target="_blank" rel="noreferrer">
                WhatsApp
              </a>
              {' · '}
              <a href={GYM.instagram} target="_blank" rel="noreferrer">
                {GYM.instagramHandle}
              </a>
            </p>
            <p className="contact-directions">{COPY.mapDirections}</p>
            <p>
              {COPY.locMail}: <a href={`mailto:${GYM.legalEmail}`}>{GYM.legalEmail}</a>
            </p>
            <GymMap />
          </div>
          <div>
            <h3>{COPY.hoursTitle}</h3>
            <ul className="hours-list">
              {OPENING_HOURS.map((row) => (
                <li key={row.day.id}>
                  <span>{row.label}</span>
                  <strong>{row.hours}</strong>
                </li>
              ))}
              <li>
                <span>Sonntag</span>
                <strong>geschlossen</strong>
              </li>
            </ul>
            <p className="hours-note">{GYM.hoursNote}</p>
          </div>
        </div>
      </section>

      <EsnPartner />
      <PublicDock />
    </main>
  )
}
