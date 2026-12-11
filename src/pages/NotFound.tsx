import { useEffect } from 'react'
import { COPY } from '../brand/copy'
import { Link } from '../lib/Link'
import { applyPageMeta } from '../lib/pageMeta'
import { href } from '../lib/router'

export function NotFound() {
  useEffect(() => {
    applyPageMeta({
      title: `Seite nicht gefunden · ${COPY.gymName}`,
      description: 'Diese Seite gibt es bei KONNI MMA GYM nicht. Zurück zur Startseite oder Mitglied werden.',
      path: typeof window !== 'undefined' ? window.location.pathname : '/404',
      robots: 'noindex, nofollow',
    })
  }, [])

  return (
    <main className="page notfound-page">
      <p className="notfound-code" aria-hidden="true">
        404
      </p>
      <h1>Seite nicht da.</h1>
      <p className="lead">Die Adresse führt nirgendwo hin. Zurück auf die Startseite und neu zielen.</p>
      <div className="notfound-actions">
        <Link className="btn btn-solid btn-xl" href={href('home')}>
          Zur Startseite
        </Link>
        <Link className="btn btn-ghost btn-xl" href={href('join')}>
          {COPY.ctaJoinNow}
        </Link>
      </div>
    </main>
  )
}
