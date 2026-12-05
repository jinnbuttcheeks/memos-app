const stack: Array<() => void> = []

/** The Android back button closes the newest overlay before it leaves the screen. */
export function pushBack(close: () => void): () => void {
  stack.push(close)
  return () => {
    const index = stack.lastIndexOf(close)
    if (index >= 0) stack.splice(index, 1)
  }
}

export function takeBack(): boolean {
  const close = stack.pop()
  if (!close) return false
  close()
  return true
}
