/**
 * Change the zoom while keeping the browsing area center anchored.
 *
 * The canvas is centered in the stage content box, so the stage center is
 * stable when the translation is scaled by the same ratio as the zoom. This
 * keeps the texture point under the viewport center fixed instead of zooming
 * around the image center after the user has panned.
 *
 * @param {{ scale: number, x: number, y: number }} view Current view transform.
 * @param {number} requestedScale Requested zoom scale.
 * @param {number} [maxScale] Maximum zoom.
 * @returns {{ scale: number, x: number, y: number }} Updated view.
 */
export function zoomAtCenter(view, requestedScale, maxScale = 16) {
  const next = Number.isFinite(requestedScale)
    ? Math.min(maxScale, Math.max(1, requestedScale))
    : view.scale;

  if (next <= 1.0001) {
    view.scale = 1;
    view.x = 0;
    view.y = 0;
    return view;
  }

  const ratio = next / view.scale;
  view.scale = next;
  view.x *= ratio;
  view.y *= ratio;
  return view;
}
