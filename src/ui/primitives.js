import * as React from 'react';

const h = React.createElement;

let formatLocale;
const decimalFormatters = new Map();
const BYTE_UNITS = ['KB', 'MB', 'GB', 'TB'];

function createCountFormatter(locale) {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  } catch {
    return null;
  }
}

let countFormatter = createCountFormatter(undefined);

/**
 * Apply the active DSH locale to number formatting.
 *
 * @param {unknown} locale Locale id, if known.
 * @returns {void}
 */
export function setFormatLocale(locale) {
  formatLocale = typeof locale === 'string' && locale !== '' ? locale : undefined;
  countFormatter = createCountFormatter(formatLocale);
  decimalFormatters.clear();
}

/**
 * @param {number} value Number to format.
 * @param {number} digits Fraction digits.
 * @returns {string} Locale-aware decimal.
 */
function formatDecimal(value, digits) {
  let formatter = decimalFormatters.get(digits);
  if (formatter === undefined) {
    try {
      formatter = new Intl.NumberFormat(formatLocale, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
    } catch {
      formatter = null;
    }
    decimalFormatters.set(digits, formatter);
  }
  if (formatter !== null) {
    return formatter.format(value);
  }
  return value.toFixed(digits);
}

/**
 * Format a mesh/vertex/triangle count once with a shared formatter.
 *
 * @param {number} value Count to format.
 * @returns {string} Localized count.
 */
export function formatCount(value) {
  return countFormatter === null ? String(value) : countFormatter.format(value);
}

/**
 * Format a byte count using binary units.
 *
 * @param {number} bytes Byte count.
 * @returns {string} Localized size such as `1.36 KB` or `2.52 MB`.
 */
export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return `${formatCount(Math.round(value))} B`;

  let scaled = value;
  let unit = -1;
  do {
    scaled /= 1024;
    unit += 1;
  } while (scaled >= 1024 && unit < BYTE_UNITS.length - 1);

  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return `${formatDecimal(scaled, digits)} ${BYTE_UNITS[unit]}`;
}

/**
 * Format an animation time with two decimals under ten seconds.
 *
 * @param {number} value Seconds.
 * @returns {string} Formatted seconds.
 */
export function formatSeconds(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return '0.00';
  return formatDecimal(seconds, seconds < 10 ? 2 : 1);
}

/**
 * Map a viewer failure to a localized sentence.
 *
 * @param {{ code?: string } | null} failure Failure state.
 * @param {(key: string) => string} t Translator.
 * @returns {string} Localized message.
 */
export function errorText(failure, t) {
  if (failure === null || failure === undefined) return t('renderFailed');
  if (failure.code === 'webgl') return t('webglUnavailable');
  if (failure.code === 'context') return t('webglContextLost');
  if (failure.code === 'parse') return t('parseFailed');
  if (failure.code === 'texture') return t('textureFailed');
  if (failure.code === 'timeout') return t('loadTimeout', failure.params);
  return t('renderFailed');
}

export function ToolButton({ label, active, onClick, children, ...rest }) {
  const props = {
    type: 'button',
    className: 'dsh3dv-tool',
    title: label,
    'aria-label': label,
    onClick,
    ...rest,
  };
  if (active !== undefined) props['aria-pressed'] = active;
  return h('button', props, children);
}

export function StatRow({ label, value }) {
  return h('div', { className: 'dsh3dv-stat' },
    h('span', { className: 'dsh3dv-stat-label' }, label),
    h('span', { className: 'dsh3dv-stat-value' }, value));
}
