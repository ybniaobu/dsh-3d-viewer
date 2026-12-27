import * as React from 'react';
import {
  CUSTOM_QUALITY_DEFAULTS,
  MSAA_OPTIONS,
  QUALITY_MODES,
  SHADOW_MAP_SIZES,
  detectQualityProfile,
} from '../../scene/quality.js';
import { APPEARANCE_THEMES } from '../../../config/plugin-options.js';
import {
  DEFAULT_PLUGIN_SETTINGS,
  normalizePluginSettings,
  samePluginSettings,
} from '../../plugin-settings.js';

const h = React.createElement;

const FIELDS = Object.freeze([
  'renderQuality',
  'appearanceTheme',
  'rememberAppearance',
  'msaaSamples',
  'shadowMapSize',
]);

const QUALITY_LABEL_KEYS = Object.freeze({
  auto: 'settingsQualityAuto',
  high: 'settingsQualityHigh',
  balanced: 'settingsQualityBalanced',
  low: 'settingsQualityLow',
  custom: 'settingsQualityCustom',
});

const THEME_LABEL_KEYS = Object.freeze({
  follow: 'settingsAppearanceFollow',
  light: 'settingsAppearanceLight',
  dark: 'settingsAppearanceDark',
});

const UNAVAILABLE = Object.freeze({
  status: 'unavailable',
  value: undefined,
  base: undefined,
  user: undefined,
  revision: undefined,
  writable: false,
});

const SETTINGS_CSS = `
.dsh3ds-root{display:flex;flex-direction:column;gap:18px;box-sizing:border-box;max-width:620px;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family,"Segoe UI Variable Text","Segoe UI",Inter,-apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Arial,"Microsoft YaHei",sans-serif);font-size:13px;line-height:1.45}
.dsh3ds-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}
.dsh3ds-copy{display:flex;flex-direction:column;gap:4px;flex:1 1 220px;min-width:0}
.dsh3ds-label{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh3ds-select{box-sizing:border-box;flex:0 0 180px;width:180px;height:34px;margin-left:auto;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.dsh3ds-select:hover{border-color:var(--dsw-alias-border-l2)}
.dsh3ds-select:focus-visible,.dsh3ds-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh3ds-help{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.dsh3ds-advanced{display:flex;flex-direction:column;gap:15px;box-sizing:border-box;margin:0;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dsh3ds-advanced legend{padding:0 6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsh3ds-switch{position:relative;flex:none;box-sizing:border-box;width:36px;height:20px;margin-left:auto;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);cursor:pointer}
.dsh3ds-switch[aria-checked="true"]{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary)}
.dsh3ds-switch-thumb{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-switch-thumb,#fff);box-shadow:0 1px 2px rgba(0,0,0,.18);transition:transform .15s ease}
.dsh3ds-switch[aria-checked="true"] .dsh3ds-switch-thumb{transform:translateX(16px)}
.dsh3ds-actions{display:flex;align-items:center;gap:12px;min-height:34px}
.dsh3ds-switch:disabled,.dsh3ds-select:disabled{opacity:.5;cursor:not-allowed}
.dsh3ds-notice{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsh3ds-notice[data-kind="success"]{color:var(--dsw-alias-state-success-primary)}
.dsh3ds-notice[data-kind="error"]{color:var(--dsw-alias-state-error-primary)}
.dsh3ds-state{padding:8px 0;font-size:13px;color:var(--dsw-alias-label-secondary)}
@media (prefers-reduced-motion:reduce){.dsh3ds-switch-thumb{transition:none}}
`;

/**
 * Build atomic settings mutations for the fields that differ from the
 * accepted configuration. Exported for focused tests.
 *
 * @param {ReturnType<typeof normalizePluginSettings>} baseline Accepted settings.
 * @param {ReturnType<typeof normalizePluginSettings>} draft Edited settings.
 * @returns {Array<{ op: 'set', path: string[], value: string | number | boolean }>} Ordered mutations.
 */
export function buildSettingsOperations(baseline, draft) {
  return FIELDS
    .filter((field) => baseline[field] !== draft[field])
    .map((field) => ({ op: 'set', path: [field], value: draft[field] }));
}

/**
 * Apply the custom-field reset that happens when leaving custom quality mode.
 * Custom values are stored in the accepted configuration and restored from it.
 *
 * @param {ReturnType<typeof normalizePluginSettings>} draft Current draft.
 * @param {string} renderQuality Next quality mode.
 * @param {ReturnType<typeof normalizePluginSettings>} baseline Accepted settings.
 * @returns {ReturnType<typeof normalizePluginSettings>} Next draft.
 */
export function changeQualityMode(draft, renderQuality, baseline, deviceProfile = null) {
  if (renderQuality === 'custom') {
    const hasDefaultCustom = baseline.renderQuality !== 'custom'
      && baseline.msaaSamples === CUSTOM_QUALITY_DEFAULTS.msaaSamples
      && baseline.shadowMapSize === CUSTOM_QUALITY_DEFAULTS.shadowMapSize;
    if (deviceProfile !== null && hasDefaultCustom) {
      return {
        ...draft,
        renderQuality,
        msaaSamples: deviceProfile.samples,
        shadowMapSize: deviceProfile.shadowMapSize,
      };
    }
    return { ...draft, renderQuality };
  }
  return {
    ...draft,
    renderQuality,
    msaaSamples: baseline.msaaSamples,
    shadowMapSize: baseline.shadowMapSize,
  };
}

function stateMessage(t, key) {
  return h(React.Fragment, null,
    h('style', null, SETTINGS_CSS),
    h('div', { className: 'dsh3ds-state', role: 'status' }, t(key)));
}

function SettingsForm({ pluginConfigForm, t }) {
  const subscribe = React.useCallback((listener) => (
    typeof pluginConfigForm?.subscribe === 'function'
      ? pluginConfigForm.subscribe(listener)
      : () => {}
  ), [pluginConfigForm]);
  const getSnapshot = React.useCallback(() => (
    typeof pluginConfigForm?.getSnapshot === 'function'
      ? pluginConfigForm.getSnapshot()
      : UNAVAILABLE
  ), [pluginConfigForm]);
  const snapshot = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const deviceProfile = React.useMemo(() => detectQualityProfile(), []);
  const accepted = React.useMemo(
    () => normalizePluginSettings(snapshot.value),
    [snapshot.value],
  );
  const acceptedRef = React.useRef(accepted);
  const snapshotRef = React.useRef(snapshot);
  snapshotRef.current = snapshot;
  const baselineRef = React.useRef(accepted);
  const draftRef = React.useRef(accepted);
  const queueRef = React.useRef(null);
  const savingRef = React.useRef(false);
  const mountedRef = React.useRef(false);
  const options = React.useMemo(() => ({
    quality: QUALITY_MODES.map((mode) => h('option', { key: mode, value: mode }, t(QUALITY_LABEL_KEYS[mode]))),
    theme: APPEARANCE_THEMES.map((mode) => h('option', { key: mode, value: mode }, t(THEME_LABEL_KEYS[mode]))),
    msaa: MSAA_OPTIONS.map((samples) => h('option', { key: samples, value: samples },
      samples === 0 ? t('settingsOff') : `${samples}×`)),
    shadow: SHADOW_MAP_SIZES.map((size) => h('option', { key: size, value: size },
      size === 0 ? t('settingsOff') : `${size} × ${size}`)),
  }), [t]);
  const [draft, setDraft] = React.useState(accepted);
  const [notice, setNotice] = React.useState(null);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    if (samePluginSettings(acceptedRef.current, accepted)) return;
    const previous = acceptedRef.current;
    acceptedRef.current = accepted;
    baselineRef.current = accepted;
    if (savingRef.current || queueRef.current !== null) return;
    if (samePluginSettings(draftRef.current, previous)) {
      draftRef.current = accepted;
      setDraft(accepted);
      setNotice(null);
    }
  }, [accepted]);

  if (snapshot.status === 'loading') return stateMessage(t, 'settingsLoading');
  if (snapshot.status === 'unavailable') return stateMessage(t, 'settingsUnavailable');

  const readOnly = snapshot.writable !== true;

  async function flushQueue() {
    if (savingRef.current) return;
    savingRef.current = true;
    if (mountedRef.current) setNotice('settingsSaving');
    let failed = false;
    try {
      while (queueRef.current !== null) {
        const desired = queueRef.current;
        queueRef.current = null;
        if (!mountedRef.current) break;
        const currentSnapshot = typeof pluginConfigForm?.getSnapshot === 'function'
          ? pluginConfigForm.getSnapshot()
          : snapshotRef.current;
        snapshotRef.current = currentSnapshot;
        if (
          currentSnapshot?.status !== 'ready'
          || currentSnapshot.writable !== true
          || typeof pluginConfigForm?.mutate !== 'function'
        ) {
          failed = true;
          break;
        }
        const currentAccepted = normalizePluginSettings(currentSnapshot.value);
        acceptedRef.current = currentAccepted;
        baselineRef.current = currentAccepted;
        if (samePluginSettings(desired, currentAccepted)) continue;
        const acceptedWrite = await pluginConfigForm.mutate(
          buildSettingsOperations(currentAccepted, desired),
          currentSnapshot.revision,
        );
        if (!mountedRef.current) return;
        if (!acceptedWrite) {
          failed = true;
          break;
        }
        baselineRef.current = desired;
      }
    } catch {
      failed = true;
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        if (failed) {
          setNotice('settingsSaveFailed');
          if (queueRef.current !== null) void flushQueue();
        } else if (queueRef.current !== null) {
          void flushQueue();
        } else {
          setNotice('settingsSaved');
        }
      }
    }
  }

  const applyDraft = (next) => {
    draftRef.current = next;
    setDraft(next);
    setNotice(null);
    if (
      snapshotRef.current?.status !== 'ready'
      || snapshotRef.current.writable !== true
      || typeof pluginConfigForm?.mutate !== 'function'
    ) {
      return;
    }
    queueRef.current = next;
    void flushQueue();
  };

  const update = (patch) => {
    applyDraft({ ...draftRef.current, ...patch });
  };

  return h(React.Fragment, null,
    h('style', null, SETTINGS_CSS),
    h('div', { className: 'dsh3ds-root', 'data-dsh3d-settings': '' },
      h('div', { className: 'dsh3ds-row' },
        h('div', { className: 'dsh3ds-copy' },
          h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-quality' }, t('settingsQuality')),
          h('p', { id: 'dsh3ds-quality-help', className: 'dsh3ds-help' }, t('settingsQualityHelp'))),
        h('select', {
          id: 'dsh3ds-quality',
          className: 'dsh3ds-select',
          value: draft.renderQuality,
          disabled: readOnly,
          'aria-describedby': 'dsh3ds-quality-help',
          onChange: (event) => {
            applyDraft(changeQualityMode(
              draftRef.current,
              event.target.value,
              baselineRef.current,
              deviceProfile,
            ));
          },
        }, options.quality)),
      draft.renderQuality === 'custom'
        ? h('fieldset', {
          className: 'dsh3ds-advanced',
          'data-dsh3d-advanced': '',
          disabled: readOnly,
        },
        h('legend', null, t('settingsCustomTitle')),
        h('div', { className: 'dsh3ds-row' },
          h('div', { className: 'dsh3ds-copy' },
            h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-msaa' }, t('settingsMsaa')),
            h('p', { id: 'dsh3ds-msaa-help', className: 'dsh3ds-help' }, t('settingsMsaaHelp'))),
          h('select', {
            id: 'dsh3ds-msaa',
            className: 'dsh3ds-select',
            value: draft.msaaSamples,
            'aria-describedby': 'dsh3ds-msaa-help',
            onChange: (event) => update({ msaaSamples: Number(event.target.value) }),
          }, options.msaa)),
        h('div', { className: 'dsh3ds-row' },
          h('div', { className: 'dsh3ds-copy' },
            h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-shadow' }, t('settingsShadow')),
            h('p', { id: 'dsh3ds-shadow-help', className: 'dsh3ds-help' }, t('settingsShadowHelp'))),
          h('select', {
            id: 'dsh3ds-shadow',
            className: 'dsh3ds-select',
            value: draft.shadowMapSize,
            'aria-describedby': 'dsh3ds-shadow-help',
            onChange: (event) => update({ shadowMapSize: Number(event.target.value) }),
          }, options.shadow)))
        : null,
      h('div', { className: 'dsh3ds-row' },
        h('div', { className: 'dsh3ds-copy' },
          h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-theme' }, t('settingsAppearanceTheme')),
          h('p', { id: 'dsh3ds-theme-help', className: 'dsh3ds-help' }, t('settingsAppearanceThemeHelp'))),
        h('select', {
          id: 'dsh3ds-theme',
          className: 'dsh3ds-select',
          value: draft.appearanceTheme,
          disabled: readOnly,
          'aria-describedby': 'dsh3ds-theme-help',
          onChange: (event) => update({ appearanceTheme: event.target.value }),
        }, options.theme)),
      h('div', { className: 'dsh3ds-row' },
        h('div', { className: 'dsh3ds-copy' },
          h('div', { id: 'dsh3ds-remember-label', className: 'dsh3ds-label' }, t('settingsRememberAppearance')),
          h('p', { id: 'dsh3ds-remember-help', className: 'dsh3ds-help' }, t('settingsRememberAppearanceHelp'))),
        h('button', {
          type: 'button',
          className: 'dsh3ds-switch',
          role: 'switch',
          'aria-checked': draft.rememberAppearance,
          'aria-labelledby': 'dsh3ds-remember-label',
          'aria-describedby': 'dsh3ds-remember-help',
          disabled: readOnly,
          onClick: () => update({ rememberAppearance: !draft.rememberAppearance }),
        }, h('span', { className: 'dsh3ds-switch-thumb', 'aria-hidden': true }))),
      h('div', { className: 'dsh3ds-actions' },
        notice !== null
          ? h('span', {
            className: 'dsh3ds-notice',
            'data-kind': notice === 'settingsSaved'
              ? 'success'
              : notice === 'settingsSaveFailed' ? 'error' : undefined,
            role: 'status',
          }, t(notice))
          : null,
        readOnly ? h('span', { className: 'dsh3ds-notice', role: 'status' }, t('settingsReadOnly')) : null)));
}

/**
 * DSH bundle settings page. The summary view is kept lightweight because the
 * bundle page may request it before the user opens the Settings tab.
 *
 * @param {{ view?: 'summary' | 'page', pluginConfigForm?: object, t?: Function }} props Slot props and injected config form.
 * @returns {unknown} React content.
 */
export function PluginSettingsPage(props) {
  const t = typeof props.t === 'function' ? props.t : (key) => key;
  if (props.view === 'summary') return t('settingsSummary');
  return h(SettingsForm, { pluginConfigForm: props.pluginConfigForm, t });
}

export { DEFAULT_PLUGIN_SETTINGS };
