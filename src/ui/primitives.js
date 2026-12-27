import * as React from 'react';
import enDocument from '../../locale/en.json' with { type: 'json' };

const h = React.createElement;
const en = enDocument.messages;

const FORMAT_STATE_KEY = Symbol.for('dsh3d.viewer.format-state.v1');
const BYTE_UNITS = ['KB', 'MB', 'GB', 'TB'];

function createCountFormatter(locale) {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  } catch {
    return null;
  }
}

function getFormatState() {
  let state = globalThis[FORMAT_STATE_KEY];
  if (state === undefined) {
    state = {
      locale: undefined,
      countFormatter: createCountFormatter(undefined),
      decimalFormatters: new Map(),
    };
    Object.defineProperty(globalThis, FORMAT_STATE_KEY, {
      value: state,
      configurable: true,
    });
  }
  return state;
}

const formatState = getFormatState();

/**
 * Apply the active DSH locale to number formatting.
 *
 * @param {unknown} locale Locale id, if known.
 * @returns {void}
 */
export function setFormatLocale(locale) {
  const next = typeof locale === 'string' && locale !== '' ? locale : undefined;
  if (formatState.locale === next) return;
  formatState.locale = next;
  formatState.countFormatter = createCountFormatter(formatState.locale);
  formatState.decimalFormatters.clear();
}

/**
 * @param {number} value Number to format.
 * @param {number} digits Fraction digits.
 * @returns {string} Locale-aware decimal.
 */
function formatDecimal(value, digits) {
  let formatter = formatState.decimalFormatters.get(digits);
  if (formatter === undefined) {
    try {
      formatter = new Intl.NumberFormat(formatState.locale, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
    } catch {
      formatter = null;
    }
    formatState.decimalFormatters.set(digits, formatter);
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
  return formatState.countFormatter === null
    ? String(value)
    : formatState.countFormatter.format(value);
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

/**
 * Translate a key without an active locale subscription.
 *
 * @param {string} key Dictionary key.
 * @param {Record<string, unknown>} [params] Placeholder values.
 * @returns {string} English fallback text.
 */
export function fallbackTranslate(key, params) {
  const template = en[key] ?? key;
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (_match, name) => String(params[name] ?? ''));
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

export function LoadingPanel({ label }) {
  return h('div', {
    className: 'dsh3dv-panel dsh3dv-panel--loading',
    role: 'status',
    'aria-live': 'polite',
  },
  h('span', { className: 'dsh3dv-spinner', 'aria-hidden': true },
    h('svg', { className: 'dsh3dv-spinner-ring', viewBox: '0 0 16 16' },
      h('circle', {
        cx: 8,
        cy: 8,
        r: 6,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeDasharray: '28 10',
      }))),
  h('span', null, label));
}
