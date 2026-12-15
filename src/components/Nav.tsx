import { useEffect, useState } from 'react'
import { COPY } from '../brand/copy'
import { GYM } from '../brand/gym'
import { Link } from '../lib/Link'
import { href, type Route } from '../lib/router'

type NavProps = {
  route: Route
}

const SECTION_IDS = ['training', 'plan', 'preise', 'team', 'kontakt'] as const

export function Nav({ route }: NavProps) {
  const [solid, setSolid] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 16)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (route.name !== 'home') {
      setActive(null)
      return
    }

    const nodes = SECTION_IDS.map((id) => document.getElementById(id)).filter(
      (el): el is HTMLElement => Boolean(el),
    )
    if (!nodes.length) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)
        if (visible[0]?.target?.id) setActive(visible[0].target.id)
      },
      { rootMargin: '-20% 0px -55% 0px', threshold: [0.15, 0.35, 0.55] },
    )

    for (const node of nodes) observer.observe(node)
    return () => observer.disconnect()
  }, [route.name])

  const links = [
    { href: '/#training', label: COPY.navTraining, id: 'training' },
    { href: '/#plan', label: COPY.navPlan, id: 'plan' },
    { href: '/#preise', label: COPY.navPlans, id: 'preise' },
    { href: '/#team', label: COPY.navTeam, id: 'team' },
    { href: '/#kontakt', label: COPY.navContact, id: 'kontakt' },
  ]

  return (
    <header className={`nav ${solid || route.name !== 'home' ? 'is-solid' : ''} ${open ? 'is-open' : ''}`}>
      <Link href="/" className="nav-brand" onClick={() => setOpen(false)}>
        <img src={GYM.logo} alt={GYM.name} width={1036} height={1125} />
        <span>
          {COPY.gymName}
          <small>Leipzig</small>
        </span>
      </Link>

      <button
        className="nav-burger"
        type="button"
        aria-expanded={open}
        aria-controls="site-nav"
        onClick={() => setOpen((v) => !v)}
      >
        <span />
        <span />
        <span />
        <span className="sr-only">Menü</span>
      </button>

      <nav id="site-nav" className="nav-links">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={active === link.id ? 'is-active' : undefined}
            aria-current={active === link.id ? 'true' : undefined}
            onClick={() => setOpen(false)}
          >
            {link.label}
          </Link>
        ))}
        <a className="nav-soft" href={GYM.whatsapp} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
          {COPY.ctaWhatsApp}
        </a>
        <Link href={href('join')} className="nav-cta" onClick={() => setOpen(false)}>
          {COPY.ctaJoin}
        </Link>
      </nav>
    </header>
  )
}
