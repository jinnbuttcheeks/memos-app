import { Capacitor } from "@capacitor/core"
import { Haptics, ImpactStyle } from "@capacitor/haptics"
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react"
import { hapticsEnabled, usePrefersReducedMotion } from "../lib/motion.ts"

const TABS = [
  {
    id: "feed",
    label: "Feed",
    icon: (
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 7.5h14M5 12h14M5 16.5h9" />
      </svg>
    ),
  },
  {
    id: "calendar",
    label: "Calendar",
    icon: (
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="5" width="16" height="15" rx="2" />
        <path d="M8 3.5v3M16 3.5v3M4 9.5h16" />
      </svg>
    ),
  },
  {
    id: "mine",
    label: "Mine",
    icon: (
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="8" r="3.2" />
        <path d="M5.5 19.5c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5" />
      </svg>
    ),
  },
  {
    id: "settings",
    label: "Settings",
    icon: (
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18" />
      </svg>
    ),
  },
] as const

export type TabId = (typeof TABS)[number]["id"]
export const TAB_IDS: TabId[] = TABS.map((tab) => tab.id)

export type TabBarHandle = {
  follow: (from: number, to: number, t: number) => void
  settle: (index: number, animate: boolean) => void
}

type Edge = { value: number; velocity: number; target: number }

function step(edge: Edge, dt: number, omega: number, zeta: number) {
  const accel = omega * omega * (edge.target - edge.value) - 2 * zeta * omega * edge.velocity
  edge.velocity += accel * dt
  edge.value += edge.velocity * dt
}

function settled(edge: Edge) {
  return Math.abs(edge.target - edge.value) < 0.35 && Math.abs(edge.velocity) < 6
}

async function hapticTick() {
  if (!hapticsEnabled()) return
  try {
    if (Capacitor.isPluginAvailable("Haptics")) {
      await Haptics.impact({ style: ImpactStyle.Light })
      return
    }
  } catch {
    /* the web preview has no haptic motor */
  }
  navigator.vibrate?.(8)
}

export function activeTabScroll(reduced: boolean): ScrollBehavior {
  return reduced ? "auto" : "smooth"
}

/** Re-tapping the selected tab scrolls that page up. Any other tab switches. */
export function tabPress(current: TabId, tapped: TabId, reduced: boolean): { scroll: ScrollBehavior } | { scroll: null } {
  if (current !== tapped) return { scroll: null }
  return { scroll: activeTabScroll(reduced) }
}

export const TabBar = forwardRef<TabBarHandle, { value: TabId; onChange: (id: TabId) => void; onReselect: () => void }>(function TabBar({ value, onChange, onReselect }, ref) {
  const reduced = usePrefersReducedMotion()
  const barRef = useRef<HTMLElement>(null)
  const index = Math.max(0, TABS.findIndex((tab) => tab.id === value))
  const indexRef = useRef(index)
  indexRef.current = index
  const reducedRef = useRef(reduced)
  reducedRef.current = reduced
  const motion = useRef({
    x: newEdge(5),
    w: newEdge(0),
    raf: 0,
  })
  const apply = () => {
    const pill = barRef.current?.querySelector<HTMLElement>(".pill")
    if (!pill) return
    pill.style.width = `${motion.current.w.value}px`
    pill.style.transform = `translate3d(${motion.current.x.value}px,0,0)`
  }

  const measure = (tabIndex: number) => {
    const bar = barRef.current
    const tab = bar?.querySelectorAll<HTMLButtonElement>("[role=tab]")[tabIndex]
    if (!bar || !tab) return null
    return { x: tab.offsetLeft, w: tab.offsetWidth }
  }

  const go = (tabIndex: number, animate: boolean) => {
    const target = measure(tabIndex)
    const bar = barRef.current
    const pill = bar?.querySelector<HTMLElement>(".pill")
    if (!target || !pill) return
    const state = motion.current
    state.x.target = target.x
    state.w.target = target.w
    if (!animate || reducedRef.current) {
      cancelAnimationFrame(state.raf)
      state.raf = 0
      state.x.value = target.x
      state.x.velocity = 0
      state.w.value = target.w
      state.w.velocity = 0
      apply()
      return
    }
    if (state.raf) return
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.max(0, Math.min((now - last) / 1000, 1 / 30))
      last = now
      const steps = Math.max(1, Math.ceil(dt * 120))
      const h = dt / steps
      for (let i = 0; i < steps; i += 1) {
        step(state.x, h, 16, 0.92)
        step(state.w, h, 10, 0.82)
      }
      apply()
      if (settled(state.x) && settled(state.w)) {
        state.x.value = state.x.target
        state.x.velocity = 0
        state.w.value = state.w.target
        state.w.velocity = 0
        state.raf = 0
        apply()
        return
      }
      state.raf = requestAnimationFrame(frame)
    }
    state.raf = requestAnimationFrame(frame)
  }

  useImperativeHandle(ref, () => ({
    follow(from, to, t) {
      const start = measure(from)
      const end = measure(to)
      if (!start || !end) return
      cancelAnimationFrame(motion.current.raf)
      motion.current.raf = 0
      motion.current.x.value = start.x + (end.x - start.x) * t
      motion.current.w.value = start.w + (end.w - start.w) * t
      motion.current.x.velocity = 0
      motion.current.w.velocity = 0
      apply()
    },
    settle(next, animate) {
      go(next, animate)
    },
  }))

  useLayoutEffect(() => {
    go(indexRef.current, false)
    // First paint only. Later moves are started from the tap so a fast tap can retarget mid-spring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const observer = new ResizeObserver(() => go(indexRef.current, false))
    observer.observe(bar)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(motion.current.raf)
      motion.current.raf = 0
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="tab-dock">
      <nav className="tabs fx-pill" ref={barRef} role="tablist" aria-label="Main">
        <span className="pill" aria-hidden="true" />
        {TABS.map((tab, tabIndex) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={tabIndex === index}
            tabIndex={tabIndex === index ? 0 : -1}
            onClick={() => {
              if (tabPress(value, tab.id, reduced).scroll) {
                onReselect()
                return
              }
              go(tabIndex, true)
              if (!reduced) void hapticTick()
              onChange(tab.id)
            }}
            onKeyDown={(event) => {
              const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
              if (!direction) return
              event.preventDefault()
              const next = (index + direction + TABS.length) % TABS.length
              go(next, true)
              onChange(TABS[next].id)
              barRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus()
            }}
          >
            {tab.icon}
            <span className="lbl">{tab.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
})

function newEdge(value: number): Edge {
  return { value, velocity: 0, target: value }
}
