import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import type { ModuleDef } from '../app/moduleTypes'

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

  // Horizontally center/reveal the active tab without moving the page vertically.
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

  return (
    <div className="pill-tabs-wrap relative -mx-4">
      <nav
        ref={navRef}
        aria-label={`${module.name} sections`}
        className="pill-tabs-scroll overflow-x-auto px-4"
      >
        <ul className="flex gap-2 pb-1">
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
      {fadeLeft && <span aria-hidden="true" className="pill-tabs-fade pill-tabs-fade-left" />}
      {fadeRight && <span aria-hidden="true" className="pill-tabs-fade pill-tabs-fade-right" />}
    </div>
  )
}
