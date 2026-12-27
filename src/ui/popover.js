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

/**
 * Show and pin a menu in the top layer beside its trigger.
 *
 * @param {boolean} open Whether the menu is rendered.
 * @param {{ current: HTMLElement | null }} anchorRef Trigger element ref.
 * @param {{ current: HTMLElement | null }} menuRef Menu element ref.
 * @param {{
 *   align?: 'left' | 'right',
 *   placement?: 'above' | 'below',
 *   offset?: number,
 *   gap?: number,
 *   margin?: number,
 *   maxHeight?: number | null,
 *   removeWhenUnavailable?: boolean,
 * }} [options] Position and visibility options.
 * @returns {void}
 */
export function useAnchoredPopover(open, anchorRef, menuRef, options = {}) {
  const {
    align = 'left',
    placement = 'below',
    offset = 0,
    gap = 6,
    margin = 8,
    maxHeight = null,
    removeWhenUnavailable = false,
  } = options;

  useIsomorphicLayoutEffect(() => {
    if (!open) return undefined;
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (anchor === null || menu === null) return undefined;

    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      if (maxHeight !== null) {
        menu.style.maxHeight = `${Math.max(0, Math.min(maxHeight, viewportHeight - 2 * margin))}px`;
      }
      const width = menu.offsetWidth || 128;
      const height = menu.offsetHeight || 0;
      const maxLeft = Math.max(margin, viewportWidth - width - margin);
      const requestedLeft = align === 'right'
        ? rect.right - width + offset
        : rect.left + offset;
      const left = Math.min(Math.max(margin, requestedLeft), maxLeft);
      const below = rect.bottom + gap;
      const above = rect.top - height - gap;
      const preferredTop = placement === 'above'
        ? (above >= margin ? above : below)
        : (below + height + margin <= viewportHeight ? below : above);
      const maxTop = Math.max(margin, viewportHeight - height - margin);
      const top = Math.min(Math.max(margin, preferredTop), maxTop);

      menu.style.position = 'fixed';
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(top)}px`;
      menu.style.right = 'auto';
      menu.style.bottom = 'auto';
    };

    if (!openPopover(menu, removeWhenUnavailable)) return undefined;
    return trackPopover(menu, place);
  }, [open, anchorRef, menuRef, align, placement, offset, gap, margin, maxHeight, removeWhenUnavailable]);
}
