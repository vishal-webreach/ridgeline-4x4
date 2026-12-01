/** Fullscreen and screen rotation. No game imports, so anything may use it. */

export type ScreenMode = 'auto' | 'portrait' | 'landscape'

type LockableOrientation = ScreenOrientation & { lock?: (o: 'portrait' | 'landscape') => Promise<void> }

export const isPortrait = () => window.matchMedia('(orientation: portrait)').matches

/** Fullscreen (mobile browsers need a user gesture). */
export async function enterFullscreen() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }
  try {
    if (!document.fullscreenElement) await (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.())
  } catch {
    // not supported (e.g. iOS Safari) – the game still works in the browser UI
  }
}

export function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen?.()
  else void enterFullscreen()
}

export const fullscreenSupported = () =>
  !!(document.documentElement.requestFullscreen || (document.documentElement as unknown as { webkitRequestFullscreen?: unknown }).webkitRequestFullscreen)

let busy = false

/** Turns the screen. False if the browser does not allow it and the device is held the other way. */
export async function applyScreenMode(mode: ScreenMode): Promise<boolean> {
  const o = (typeof screen === 'undefined' ? undefined : screen.orientation) as LockableOrientation | undefined
  if (mode === 'auto') {
    try {
      o?.unlock?.()
    } catch {
      // was not locked
    }
    return true
  }
  const already = () => isPortrait() === (mode === 'portrait')
  if (!o?.lock) return already()
  busy = true
  try {
    // browsers only turn the screen in fullscreen
    await enterFullscreen()
    await o.lock(mode)
    return true
  } catch {
    return already()
  } finally {
    busy = false
  }
}

/** Leaving fullscreen drops the rotation: put it back whenever the game goes fullscreen again. */
export function keepScreenMode(get: () => ScreenMode) {
  const on = () => {
    if (document.fullscreenElement && !busy && get() !== 'auto') void applyScreenMode(get())
  }
  document.addEventListener('fullscreenchange', on)
  return () => document.removeEventListener('fullscreenchange', on)
}
