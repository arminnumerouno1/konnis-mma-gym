import { wantsSmoothScroll } from './motion'

type LenisLike = {
  scrollTo: (
    target: string | number | HTMLElement,
    options?: {
      offset?: number
      immediate?: boolean
      duration?: number
    },
  ) => void
}

declare global {
  interface Window {
    __konniLenis?: LenisLike
  }
}

export function navScrollOffset() {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--nav')
  const nav = Number.parseFloat(raw) || 72
  return nav + 12
}

function layoutTop(el: HTMLElement) {
  const rect = el.getBoundingClientRect()
  let translateY = 0
  const transform = getComputedStyle(el).transform
  if (transform && transform !== 'none') {
    try {
      translateY = new DOMMatrixReadOnly(transform).m42
    } catch {
      translateY = 0
    }
  }
  return rect.top + window.scrollY - translateY
}

/** Scroll to a hash target, clearing the fixed nav. Works with Lenis when present. */
export function scrollToHash(hash = window.location.hash) {
  const id = String(hash || '').replace(/^#/, '')
  if (!id) return false
  const el = document.getElementById(id)
  if (!el) return false
  // Ignore reveal transforms so the section lands under the fixed nav.
  const top = Math.max(0, layoutTop(el) - navScrollOffset())
  const lenis = window.__konniLenis
  if (lenis) {
    lenis.scrollTo(top, { duration: 1.05 })
    return true
  }
  window.scrollTo({ top, behavior: wantsSmoothScroll() ? 'smooth' : 'auto' })
  return true
}
