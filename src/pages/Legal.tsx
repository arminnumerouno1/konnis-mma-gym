import { useEffect } from 'react'
import { COPY } from '../brand/copy'
import { GYM } from '../brand/gym'
import {
  AGB,
  CONTRACT_ACCESS,
  CONTRACT_INTRO,
  COOKIE_TABLE,
  HOUSE_RULES,
  IMPRESSUM,
  IMPRESSUM_KONRAD,
  PRIVACY,
  WITHDRAWAL,
} from '../brand/legal'
import { CookieStatus } from '../components/CookieBanner'
import { Link } from '../lib/Link'
import { applyPageMeta, applyRouteMeta } from '../lib/pageMeta'
import { PATHS, href, type RouteName } from '../lib/router'

type LegalProps = {
  name: Extract<
    RouteName,
    | 'impressum'
    | 'impressumKonrad'
    | 'datenschutz'
    | 'agb'
    | 'widerruf'
    | 'hausordnung'
    | 'vertrag6'
    | 'vertrag12'
    | 'vertrag24'
  >
}

function Blocks({ blocks }: { blocks: { title: string; paragraphs: string[] }[] }) {
  return (
    <div className="legal-blocks">
      {blocks.map((block) => (
        <section key={block.title}>
          {block.title !== 'Kopf' ? <h2>{block.title}</h2> : null}
          {block.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
          {block.title.startsWith('3. Cookies') ? <CookieTable /> : null}
        </section>
      ))}
    </div>
  )
}

function CookieTable() {
  return (
    <div className="cookie-table-wrap">
      <table className="cookie-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Art</th>
            <th>Speicher</th>
            <th>Laufzeit</th>
            <th>Zweck</th>
          </tr>
        </thead>
        <tbody>
          {COOKIE_TABLE.map((row) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td>{row.kind}</td>
              <td>{row.place}</td>
              <td>{row.time}</td>
              <td>{row.why}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Legal({ name }: LegalProps) {
  useEffect(() => {
    const path = PATHS[name]
    if (path === '/impressum' || path === '/datenschutz' || path === '/agb' || path === '/widerruf' || path === '/hausordnung') {
      applyRouteMeta(path)
      return
    }
    if (name === 'impressumKonrad') {
      applyPageMeta({
        title: `Impressum Konrad Dyrschka | ${COPY.gymName}`,
        description: `Impressum von Konrad Dyrschka für persönliche Social-Media-Kanäle. ${GYM.street}, ${GYM.zip} ${GYM.city}.`,
        path: PATHS.impressumKonrad,
      })
      return
    }
    if (name === 'vertrag6' || name === 'vertrag12' || name === 'vertrag24') {
      const months = name === 'vertrag6' ? 6 : name === 'vertrag12' ? 12 : 24
      applyPageMeta({
        title: `Mitgliedsvertrag ${months} Monate | ${COPY.gymName}`,
        description: `Mitgliedsvertrag über ${months} Monate bei der ${GYM.legalName}. ${GYM.street}, ${GYM.zip} ${GYM.city}.`,
        path,
      })
    }
  }, [name])

  return (
    <main className="page legal-page">
      <p className="kicker">KONNI MMA GYM · Leipzig</p>
      {name === 'impressum' ? <Impressum /> : null}
      {name === 'impressumKonrad' ? <ImpressumKonrad /> : null}
      {name === 'datenschutz' ? (
        <>
          <h1>{COPY.privacy}</h1>
          <p>Stand: {GYM.privacyStand}</p>
          <CookieStatus />
          <Blocks blocks={PRIVACY} />
        </>
      ) : null}
      {name === 'agb' ? (
        <>
          <h1>{COPY.agb}</h1>
          <p>Stand: {GYM.agbStand}</p>
          <Blocks blocks={AGB} />
        </>
      ) : null}
      {name === 'widerruf' ? <Withdrawal /> : null}
      {name === 'hausordnung' ? (
        <>
          <h1>{COPY.house}</h1>
          <Blocks blocks={HOUSE_RULES} />
        </>
      ) : null}
      {name === 'vertrag6' ? <Contract months={6} /> : null}
      {name === 'vertrag12' ? <Contract months={12} /> : null}
      {name === 'vertrag24' ? <Contract months={24} /> : null}
      <p className="legal-back">
        <Link href="/">Zur Startseite</Link>
        {' · '}
        <Link href={href('join')}>{COPY.ctaJoin}</Link>
      </p>
    </main>
  )
}

function imprintRowValue(label: string, value: string) {
  if (label === 'E-Mail' || label === 'E-Mail (Verträge)') {
    return <a href={`mailto:${value}`}>{value}</a>
  }
  if (label === 'Telefon') {
    return <a href={GYM.phoneHref}>{value}</a>
  }
  if (label === 'WhatsApp') {
    return (
      <a href={GYM.whatsapp} target="_blank" rel="noreferrer">
        {value}
      </a>
    )
  }
  if (label === 'Umsetzung') {
    return (
      <a href={GYM.siteBy.url} target="_blank" rel="noreferrer">
        {value}
      </a>
    )
  }
  if (label === 'Instagram') {
    return (
      <a href={GYM.konradInstagram} target="_blank" rel="noreferrer">
        {value}
      </a>
    )
  }
  if (label === 'TikTok') {
    return (
      <a href="https://www.tiktok.com/@konrad.dyrschka" target="_blank" rel="noreferrer">
        {value}
      </a>
    )
  }
  return value
}

function Impressum() {
  return (
    <>
      <p className="kicker">{IMPRESSUM.eyebrow}</p>
      <h1>{IMPRESSUM.title}</h1>
      <dl className="imprint">
        {IMPRESSUM.rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{imprintRowValue(row.label, row.value)}</dd>
          </div>
        ))}
      </dl>
      {IMPRESSUM.notes.map((note) =>
        note.includes('/impressum/konrad') ? (
          <p key={note}>
            Für die persönlichen Social-Media-Kanäle von Konrad Dyrschka (Instagram, TikTok u. a.) gilt das Impressum unter{' '}
            <Link href={href('impressumKonrad')}>/impressum/konrad</Link>.
          </p>
        ) : (
          <p key={note}>{note}</p>
        ),
      )}
      {IMPRESSUM.blocks.map((block) => (
        <section key={block.title}>
          <h2>{block.title}</h2>
          {block.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </section>
      ))}
    </>
  )
}

function ImpressumKonrad() {
  return (
    <>
      <p className="kicker">{IMPRESSUM_KONRAD.eyebrow}</p>
      <h1>{IMPRESSUM_KONRAD.title}</h1>
      <dl className="imprint">
        {IMPRESSUM_KONRAD.rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{imprintRowValue(row.label, row.value)}</dd>
          </div>
        ))}
      </dl>
      {IMPRESSUM_KONRAD.notes.map((note) =>
        note.includes('/impressum') && !note.includes('/impressum/konrad') ? (
          <p key={note}>
            Das Impressum der KONNI MMA GYM GbR findest du unter <Link href={href('impressum')}>/impressum</Link>.
          </p>
        ) : (
          <p key={note}>{note}</p>
        ),
      )}
      {IMPRESSUM_KONRAD.blocks.map((block) => (
        <section key={block.title}>
          <h2>{block.title}</h2>
          {block.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </section>
      ))}
    </>
  )
}

function Withdrawal() {
  return (
    <>
      <h1>Widerrufsbelehrung</h1>
      <p>Stand: {WITHDRAWAL.stand}</p>
      {WITHDRAWAL.provider.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p>
        <a className="btn btn-ghost" href="/legal/widerrufsbelehrung.pdf">
          {COPY.withdrawPdf}
        </a>
      </p>
      <h2>Widerrufsrecht</h2>
      {WITHDRAWAL.right.map((p) => (
        <p key={p}>{p}</p>
      ))}
      <h2>Folgen des Widerrufs</h2>
      {WITHDRAWAL.effects.map((p) => (
        <p key={p}>{p}</p>
      ))}
      <h2>Erklärung zum Leistungsbeginn während der Widerrufsfrist</h2>
      {WITHDRAWAL.early.map((p) => (
        <p key={p}>{p}</p>
      ))}
      <h2>Muster-Widerrufsformular</h2>
      <p>{WITHDRAWAL.formLead}</p>
      {WITHDRAWAL.form.map((p) => (
        <p key={p}>{p}</p>
      ))}
    </>
  )
}

function Contract({ months }: { months: 6 | 12 | 24 }) {
  return (
    <>
      <h1>Mitgliedsvertrag · {months} Monate</h1>
      <p>{CONTRACT_INTRO[String(months) as '6' | '12' | '24']}</p>
      <h2>1. Vertragsparteien</h2>
      <p>
        Anbieter: {GYM.legalName}, vertreten durch {GYM.partners.join(' und ')}, {GYM.street}, {GYM.zip} {GYM.city}.
        E-Mail für Kündigungen: {GYM.legalEmail}.
      </p>
      <p>Mitglied: Vor- und Nachname, Geburtsdatum, Anschrift, E-Mail / Telefon — im Online-Formular.</p>
      <h2>2. Leistungen, Beginn und Preis</h2>
      {months === 12 ? (
        <>
          <p>
            <strong>Slow Start Tarif:</strong> {CONTRACT_ACCESS.slowstart}
          </p>
          <p>
            <strong>Flex:</strong> {CONTRACT_ACCESS.unlimited}
          </p>
        </>
      ) : (
        <p>{CONTRACT_ACCESS.unlimited}</p>
      )}
      <p>
        Der Mitgliedsbeitrag ist jeweils zum 1. des Monats fällig. Du zahlst mit Karte, Apple Pay oder SEPA-Lastschrift
        über Stripe. Aufnahmegebühr: 19,99 €. Alle Preise sind Endpreise inkl. gesetzlicher Umsatzsteuer.
      </p>
      <p>
        Bei SEPA-Lastschrift erteilst du das Mandat im Stripe-Checkout. Rücklastschriftkosten, die du zu vertreten hast,
        können in tatsächlich entstandener Höhe berechnet werden.
      </p>
      <h2>3. Laufzeit und Kündigung</h2>
      <p>
        Anfängliche Vertragsdauer: {months} Monate ab Vertragsschluss. Beginnt das Training später, bleibt das
        vertragliche Ende gleich; vorher fallen keine Monatsbeiträge an. Ordentliche Kündigung mit einem Monat zum
        Ende dieser Erstlaufzeit. Ohne Kündigung läuft der Vertrag unbefristet weiter und ist dann jederzeit mit
        einem Monat kündbar. Online-Kündigung über{' '}
        <Link href={href('kuendigen')}>/kuendigen</Link> („Verträge hier kündigen“) oder in Textform an{' '}
        {GYM.legalEmail}. Außerordentliche Kündigung bleibt. Zusätzlich vorzeitig mit einem Monat zum Monatsende,
        wenn der Hauptwohnsitz in der Luftlinie mehr als 50 Kilometer vom Studio entfernt liegt. Nachweis durch
        amtliche Meldebescheinigung. Ein näherer Umzug begründet dieses Recht nicht.
      </p>
      <h2>4.–6. Training, Gesundheit, Minderjährige</h2>
      <p>
        Hausordnung gilt. Eigenverantwortliche Gesundheitsprüfung. Haftung nach Gesetz. Minderjährige: Online nur
        Antrag; wirksamer Vertrag erst mit unterschriebener Elternvollmacht. Bei gemeinsamer Sorge i. d. R.
        Zustimmung beider Sorgeberechtigter. AGB Stand {GYM.agbDate} und Hausordnung sind Teil des Vertrags.
      </p>
      <p>
        Sobald die Online-Anmeldung offen ist, schließt du denselben Inhalt über{' '}
        <Link href={href('join')}>das Anmeldeformular</Link> ab.
      </p>
    </>
  )
}
