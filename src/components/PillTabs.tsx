import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import type { ModuleDef } from '../app/moduleTypes'
import { ChevronLeftIcon, ChevronRightIcon } from './CuteIcons'

export function PillTabs({ module, active }: { module: ModuleDef; active: string }) {
  const navRef = useRef<HTMLElement>(null)
  const [fadeLeft, setFadeLeft] = useState(false)
  const [fadeRight, setFadeRight] = useState(false)

  const updateFades = useCallback(() => {
    const el = navRef.current
    if (!el) return
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth)
    setFadeLeft(el.scrollLeft > 2)
    setFadeRight(el.scrollLeft < maxScroll - 2)
  }, [])

  // Horizontally center/reveal the active tab without moving the page vertically (UI-09).
  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const activeEl = el.querySelector<HTMLElement>('[aria-current="page"]')
    if (activeEl) {
      const targetLeft = activeEl.offsetLeft - (el.clientWidth - activeEl.offsetWidth) / 2
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth)
      const clamped = Math.max(0, Math.min(maxScroll, targetLeft))
      if (Math.abs(el.scrollLeft - clamped) > 1) {
        el.scrollLeft = clamped
      }
    }
    updateFades()
  }, [active, module.tabs.length, updateFades])

  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const onResize = () => updateFades()
    el.addEventListener('scroll', updateFades, { passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      el.removeEventListener('scroll', updateFades)
      window.removeEventListener('resize', onResize)
    }
  }, [updateFades])

  const nudge = (dir: -1 | 1) => {
    const el = navRef.current
    if (!el) return
    el.scrollBy({ left: dir * 180, behavior: 'smooth' })
  }

  return (
    <div className="pill-tabs-wrap relative -mx-4">
      {fadeLeft && (
        <button
          type="button"
          onClick={() => nudge(-1)}
          aria-label="Scroll sections left"
          className="absolute left-1 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-bg text-ink shadow-soft transition-transform active:scale-95"
        >
          <ChevronLeftIcon className="h-4 w-4" />
        </button>
      )}
      <nav
        ref={navRef}
        aria-label={`${module.name} sections`}
        data-fade-left={fadeLeft ? 'true' : 'false'}
        data-fade-right={fadeRight ? 'true' : 'false'}
        className="pill-tabs-scroll overflow-x-auto px-4"
      >
        <ul className="flex w-max gap-2 pb-1">
          {module.tabs.map((tab) => (
            <li key={tab.id} className="shrink-0">
              <NavLink
                to={`${module.path}/${tab.id}`}
                className="pill-tab bg-card2"
                aria-current={tab.id === active ? 'page' : undefined}
              >
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {fadeRight && (
        <button
          type="button"
          onClick={() => nudge(1)}
          aria-label="Scroll sections right"
          className="absolute right-1 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-bg text-ink shadow-soft transition-transform active:scale-95"
        >
          <ChevronRightIcon className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
