import { createPortal } from 'react-dom'

/**
 * Renders NightLand screens into #nl-root (index.html): plain CSS pixels, outside #ui-root, which is scaled by --guiScale for
 * the in-game interface.
 */
export const NightlandLayer = ({ children }: { children: React.ReactNode }) => {
  const root = document.getElementById('nl-root')
  if (!root) return <>{children}</>
  return createPortal(children, root)
}
