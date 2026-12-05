/** Fired on a tab's `.scroller` after its scroll offset is parked at the top. */
export const TAB_SCROLL_RESET = "tabscrollreset"

/** The scroll events from a reset must not arm the swipe's scroll guard. */
function withTabScrollReset(scroller: HTMLElement, write: () => void): void {
  scroller.dataset.tabReset = "1"
  try {
    write()
  } finally {
    delete scroller.dataset.tabReset
  }
}

type RowBox = { blockSize: number; inlineSize: number }
type RowEntry = { borderBoxSize?: ReadonlyArray<RowBox> } | undefined
type RowInstance = {
  options: {
    horizontal?: boolean
    getItemKey: (index: number) => unknown
    estimateSize: (index: number) => number
  }
  indexFromElement: (element: never) => number
  itemSizeCache: { get: (key: never) => number | undefined }
}

/**
 * A hidden stage reports row height 0. Keep the last real measurement so the
 * list does not fall back to the estimate and open gaps between cards.
 */
export function measureTabRow(element: object, entry: RowEntry, instance: RowInstance): number {
  const node = element as { offsetHeight?: number; offsetWidth?: number }
  const box = entry?.borderBoxSize?.[0]
  const measured = box
    ? Math.round(instance.options.horizontal ? box.inlineSize : box.blockSize)
    : (instance.options.horizontal ? node.offsetWidth : node.offsetHeight) ?? 0
  if (measured > 0) return measured
  const index = instance.indexFromElement(element as never)
  const key = instance.options.getItemKey(index)
  const cached = instance.itemSizeCache.get(key as never)
  return cached || instance.options.estimateSize(index)
}

/** Move the virtualizer to offset 0. Does not clear row measurements. */
export function parkVirtualizer(scroller: HTMLElement, virtualizer: { scrollToOffset: (offset: number) => void }): void {
  const apply = () => {
    withTabScrollReset(scroller, () => {
      virtualizer.scrollToOffset(0)
      scroller.scrollTop = 0
    })
  }
  apply()
  const view = scroller.ownerDocument?.defaultView
  view?.requestAnimationFrame(() => {
    if (scroller.isConnected && scroller.clientHeight > 0 && scroller.scrollTop !== 0) apply()
  })
}

/**
 * Park a tab at scroll top. A hidden stage is shifted off-screen and laid out
 * first, because a display:none scroller ignores the write and reports 0.
 * Overflow is held for the write so an in-flight fling cannot put it back.
 */
export function resetStageScroll(stage: HTMLElement | null): void {
  if (!stage) return
  const scroller = stage.querySelector<HTMLElement>(".scroller")
  if (!scroller) return
  // Already parked and not scrolled since: skip the forced layout of a hidden stage.
  if (stage.dataset?.atTop === "1" && scroller.scrollTop === 0) return
  const parked = stage.hidden || scroller.clientHeight === 0
  const transform = stage.style.transform
  const overflow = scroller.style.overflow
  if (parked) {
    stage.style.transform = "translate3d(120vw,0,0)"
    stage.hidden = false
  }
  scroller.style.overflow = "hidden"
  withTabScrollReset(scroller, () => {
    if (scroller.scrollTop !== 0) scroller.scrollTop = 0
    scroller.dispatchEvent(new Event(TAB_SCROLL_RESET))
  })
  scroller.style.overflow = overflow
  if (parked) {
    stage.hidden = true
    stage.style.transform = transform
  }
  if (stage.dataset) stage.dataset.atTop = "1"
}

/** Clears a stage's parked mark once the user scrolls it. Returns the unbind. */
export function trackStageScroll(root: HTMLElement): () => void {
  const onScroll = (event: Event) => {
    const target = event.target as HTMLElement | null
    if (!target?.classList?.contains("scroller") || target.dataset.tabReset) return
    if (target.scrollTop <= 0) return
    const stage = target.closest<HTMLElement>(".stage")
    if (stage?.dataset.atTop) delete stage.dataset.atTop
  }
  root.addEventListener("scroll", onScroll, { capture: true, passive: true })
  return () => root.removeEventListener("scroll", onScroll, { capture: true })
}
