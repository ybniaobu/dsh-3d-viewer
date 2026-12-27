import * as React from 'react';

/** Layout effects are client-only; SSR has no measurable menu geometry. */
export const useIsomorphicLayoutEffect = typeof window === 'undefined'
  ? React.useEffect
  : React.useLayoutEffect;

/**
 * Show a manual popover and optionally clear the attribute when unavailable.
 *
 * @param {HTMLElement} menu Menu element.
 * @param {boolean} removeWhenUnavailable Remove popover fallback on failure.
 * @returns {boolean} Whether the top-layer popover is active.
 */
export function openPopover(menu, removeWhenUnavailable) {
  menu.setAttribute('popover', 'manual');
  if (typeof menu.showPopover !== 'function') {
    if (removeWhenUnavailable) menu.removeAttribute('popover');
    return !removeWhenUnavailable;
  }
  try {
    menu.showPopover();
    return true;
  } catch {
    menu.removeAttribute('popover');
    return false;
  }
}

/**
 * Keep one popover positioned while it is open.
 *
 * @param {HTMLElement} menu Menu element.
 * @param {() => void} place Position callback.
 * @returns {() => void} Cleanup callback.
 */
export function trackPopover(menu, place) {
  place();
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  return () => {
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place, true);
    if (typeof menu.hidePopover === 'function' && menu.isConnected) {
      try {
        menu.hidePopover();
      } catch {
        // Already hidden or removed from the top layer.
      }
    }
  };
}
