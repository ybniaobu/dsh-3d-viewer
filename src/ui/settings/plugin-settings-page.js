import * as React from 'react';
import {
  detectQualityProfile,
  resolveSsaoLevel,
} from '../../scene/quality.js';
import {
  APPEARANCE_THEMES,
  CUSTOM_QUALITY_DEFAULTS,
  DOCUMENT_CACHE_BUDGETS,
  EXPOSURE_RANGE,
  MEMORY_BUDGET_MODES,
  MODEL_FILE_LIMITS,
  MSAA_OPTIONS,
  PREVIEW_CACHE_BUDGETS,
  QUALITY_MODES,
  RENDER_EFFECT_DEFAULTS,
  SHADOW_MAP_SIZES,
  SSAO_LEVELS,
  TEXTURE_MEMORY_BUDGETS,
  TEXTURE_RESOLUTION_LIMITS,
  TEXTURE_WORKER_COUNTS,
  TONE_MAPPING_MODES,
} from '../../../config/plugin-options.js';
import { memoryPresetSettings } from '../../core/limits.js';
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
  'memoryBudgetMode',
  'textureMemoryBudget',
  'textureResolutionLimit',
  'previewCacheBudget',
  'modelFileLimit',
  'documentCacheBudget',
  'textureWorkerCount',
  'memoryCustomTouched',
  'toneMapping',
  'exposure',
  'ssao',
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

const MEMORY_MODE_LABEL_KEYS = Object.freeze({
  auto: 'settingsMemoryModeAuto',
  low: 'settingsMemoryModeLow',
  balanced: 'settingsMemoryModeBalanced',
  high: 'settingsMemoryModeHigh',
  custom: 'settingsMemoryModeCustom',
});

const TONE_MAPPING_LABEL_KEYS = Object.freeze({
  aces: 'settingsToneMappingAces',
  neutral: 'settingsToneMappingNeutral',
  agx: 'settingsToneMappingAgx',
  reinhard: 'settingsToneMappingReinhard',
});

const EFFECT_LEVEL_LABEL_KEYS = Object.freeze({
  low: 'settingsLevelLow',
  medium: 'settingsLevelMedium',
  high: 'settingsLevelHigh',
});

function formatMegabytes(value) {
  return value >= 1024 ? `${value / 1024} GB` : `${value} MB`;
}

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
.dsh3ds-select-wrap{position:relative;flex:0 0 180px;width:180px;margin-left:auto}
.dsh3ds-select-button{display:flex;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;width:100%;height:34px;padding:0 10px;border:1px solid var(--dsw-alias-border-l4);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.45;text-align:left;cursor:pointer}
.dsh3ds-select-button:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.dsh3ds-select-button:focus-visible,.dsh3ds-range:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh3ds-select-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh3ds-select-arrow{flex:none;width:6px;height:6px;margin:-3px 2px 0 0;border-right:1.5px solid var(--dsw-alias-label-secondary);border-bottom:1.5px solid var(--dsw-alias-label-secondary);transform:rotate(45deg);transition:transform .15s ease,margin .15s ease}
.dsh3ds-select-button[aria-expanded="true"] .dsh3ds-select-arrow{transform:rotate(225deg);margin-top:3px}
.dsh3ds-select-menu{position:absolute;top:calc(100% + 6px);left:0;right:0;z-index:20;box-sizing:border-box;max-height:224px;overflow-y:auto;margin:0;padding:4px;border:0;border-radius:12px;background:var(--dsw-alias-bg-layer-3);box-shadow:var(--dsw-elevation-prominent);font-family:inherit;font-size:13px;line-height:20px}
.dsh3ds-select-option{display:flex;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;width:100%;min-height:32px;padding:6px 8px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer}
.dsh3ds-select-option:hover,.dsh3ds-select-option[data-active="true"]{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.dsh3ds-select-option-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh3ds-select-check{flex:none;font-size:12px;line-height:1;color:var(--dsw-alias-label-primary)}
.dsh3ds-help{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.dsh3ds-advanced{display:flex;flex-direction:column;gap:15px;box-sizing:border-box;margin:0;padding:16px;border:1px solid var(--dsw-alias-border-l4);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dsh3ds-advanced legend{padding:0 6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsh3ds-group-title{margin:2px 0 -4px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsh3ds-range-control{display:flex;flex:0 0 180px;width:180px;align-items:center;gap:8px;margin-left:auto}
.dsh3ds-range{flex:1 1 auto;min-width:0;width:auto;accent-color:var(--dsw-alias-brand-primary)}
.dsh3ds-value{flex:none;min-width:38px;font-variant-numeric:tabular-nums;font-size:12px;text-align:right;color:var(--dsw-alias-label-secondary)}
.dsh3ds-switch{position:relative;flex:none;box-sizing:border-box;width:36px;height:20px;margin-left:auto;padding:2px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3);cursor:pointer}
.dsh3ds-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}
.dsh3ds-switch-thumb{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-primary-foreground);transition:transform .12s ease}
.dsh3ds-switch[aria-checked="false"] .dsh3ds-switch-thumb{background:var(--dsw-alias-switch-thumb)}
.dsh3ds-switch[aria-checked="true"] .dsh3ds-switch-thumb{transform:translateX(16px)}
.dsh3ds-switch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.dsh3ds-actions{display:flex;align-items:center;gap:12px;min-height:34px}
.dsh3ds-reset-row{display:flex;justify-content:flex-end}
.dsh3ds-reset{box-sizing:border-box;height:30px;padding:0 12px;border:1px solid var(--dsw-alias-border-l4);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.dsh3ds-reset:hover{background:var(--dsw-alias-interactive-bg-hover,transparent)}
.dsh3ds-reset:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh3ds-reset:disabled{opacity:.5;cursor:not-allowed}
.dsh3ds-switch:disabled,.dsh3ds-select-button:disabled,.dsh3ds-range:disabled{opacity:.5;cursor:not-allowed}
.dsh3ds-notice{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsh3ds-notice[data-kind="error"]{color:var(--dsw-alias-state-error-primary)}
.dsh3ds-state{padding:8px 0;font-size:13px;color:var(--dsw-alias-label-secondary)}
@media (prefers-reduced-motion:reduce){.dsh3ds-switch-thumb,.dsh3ds-select-arrow{transition:none}}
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
    const next = { ...draft, renderQuality };
    const hasDefaultCustom = baseline.renderQuality !== 'custom'
      && baseline.msaaSamples === CUSTOM_QUALITY_DEFAULTS.msaaSamples
      && baseline.shadowMapSize === CUSTOM_QUALITY_DEFAULTS.shadowMapSize;
    if (deviceProfile !== null && hasDefaultCustom) {
      next.msaaSamples = deviceProfile.samples;
      next.shadowMapSize = deviceProfile.shadowMapSize;
    }
    return next;
  }
  return {
    ...draft,
    renderQuality,
    msaaSamples: baseline.msaaSamples,
    shadowMapSize: baseline.shadowMapSize,
  };
}

/**
 * Switch memory budget mode while preserving saved custom controls.
 *
 * @param {ReturnType<typeof normalizePluginSettings>} draft Current draft.
 * @param {string} memoryBudgetMode Next memory mode.
 * @param {ReturnType<typeof normalizePluginSettings>} baseline Accepted settings.
 * @returns {ReturnType<typeof normalizePluginSettings>} Next draft.
 */
export function changeMemoryBudgetMode(draft, memoryBudgetMode, baseline) {
  if (memoryBudgetMode === 'custom') {
    if (baseline.memoryBudgetMode === 'custom' || baseline.memoryCustomTouched === true) {
      return { ...draft, memoryBudgetMode };
    }
    return {
      ...draft,
      memoryBudgetMode,
      ...memoryPresetSettings('auto'),
    };
  }
  return {
    ...draft,
    memoryBudgetMode,
    textureMemoryBudget: baseline.textureMemoryBudget,
    textureResolutionLimit: baseline.textureResolutionLimit,
    previewCacheBudget: baseline.previewCacheBudget,
    modelFileLimit: baseline.modelFileLimit,
    documentCacheBudget: baseline.documentCacheBudget,
    textureWorkerCount: baseline.textureWorkerCount,
  };
}

function stateMessage(t, key) {
  return h(React.Fragment, null,
    h('style', null, SETTINGS_CSS),
    h('div', { className: 'dsh3ds-state', role: 'status' }, t(key)));
}

/**
 * Styled select replacement whose popup follows the plugin's rounded,
 * token-driven surface instead of the operating system's square menu.
 *
 * @param {{
 *   id: string,
 *   value: string | number,
 *   options: Array<{ value: string | number, label: string }>,
 *   disabled?: boolean,
 *   describedBy?: string,
 *   onChange: (value: string | number) => void,
 * }} props Trigger identity, choices, and value change callback.
 * @returns {unknown} Combobox trigger and its listbox popup.
 */
function SettingsSelect({
  id,
  value,
  options,
  disabled = false,
  describedBy,
  onChange,
}) {
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(selectedIndex);
  const rootRef = React.useRef(null);
  const optionRefs = React.useRef([]);
  const menuId = `${id}-menu`;
  const optionId = (index) => `${id}-option-${index}`;
  const selected = options[selectedIndex] ?? options[0];
  const active = Math.max(0, Math.min(activeIndex, options.length - 1));

  React.useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  React.useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  React.useEffect(() => {
    if (!open) return;
    const option = optionRefs.current[active];
    if (typeof option?.scrollIntoView === 'function') {
      option.scrollIntoView({ block: 'nearest' });
    }
  }, [active, open]);

  const openMenu = (index) => {
    if (disabled) return;
    setActiveIndex(Math.max(0, Math.min(index, options.length - 1)));
    setOpen(true);
  };

  const choose = (index) => {
    const option = options[index];
    if (option === undefined) return;
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  };

  const handleKeyDown = (event) => {
    if (disabled || options.length === 0) return;
    const last = options.length - 1;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) openMenu(selectedIndex);
      else setActiveIndex(Math.min(active + 1, last));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) openMenu(selectedIndex);
      else setActiveIndex(Math.max(active - 1, 0));
    } else if (event.key === 'Home' && open) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End' && open) {
      event.preventDefault();
      setActiveIndex(last);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) choose(active);
      else openMenu(selectedIndex);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'Tab' && open) {
      setOpen(false);
    }
  };

  return h('div', { className: 'dsh3ds-select-wrap', ref: rootRef },
    h('button', {
      id,
      type: 'button',
      role: 'combobox',
      className: 'dsh3ds-select-button',
      'aria-haspopup': 'listbox',
      'aria-expanded': open,
      'aria-controls': open ? menuId : undefined,
      'aria-activedescendant': open ? optionId(active) : undefined,
      'aria-describedby': describedBy,
      disabled,
      'data-value': String(value),
      onClick: () => {
        if (open) setOpen(false);
        else openMenu(selectedIndex);
      },
      onKeyDown: handleKeyDown,
    },
    h('span', { className: 'dsh3ds-select-value' }, selected?.label ?? ''),
    h('span', { className: 'dsh3ds-select-arrow', 'aria-hidden': true })),
    open
      ? h('div', {
        id: menuId,
        className: 'dsh3ds-select-menu',
        role: 'listbox',
        'aria-label': selected?.label ?? '',
      }, options.map((option, index) => h('div', {
        key: String(option.value),
        id: optionId(index),
        ref: (node) => {
          optionRefs.current[index] = node;
        },
        role: 'option',
        className: 'dsh3ds-select-option',
        'aria-selected': option.value === value,
        'data-value': String(option.value),
        'data-active': index === active ? 'true' : undefined,
        onMouseEnter: () => setActiveIndex(index),
        onMouseDown: (event) => event.preventDefault(),
        onClick: () => choose(index),
      },
      h('span', { className: 'dsh3ds-select-option-label' }, option.label),
      option.value === value
        ? h('span', { className: 'dsh3ds-select-check', 'aria-hidden': true }, '✓')
        : null)))
      : null);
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
  const options = React.useMemo(() => {
    return {
      quality: QUALITY_MODES.map((mode) => ({ value: mode, label: t(QUALITY_LABEL_KEYS[mode]) })),
      theme: APPEARANCE_THEMES.map((mode) => ({ value: mode, label: t(THEME_LABEL_KEYS[mode]) })),
      msaa: MSAA_OPTIONS.map((samples) => ({
        value: samples,
        label: samples === 'auto'
          ? t('settingsQualityAuto')
          : samples === 0 ? t('settingsOff') : `${samples}×`,
      })),
      shadow: SHADOW_MAP_SIZES.map((size) => ({
        value: size,
        label: size === 'auto'
          ? t('settingsQualityAuto')
          : size === 0 ? t('settingsOff') : `${size} × ${size}`,
      })),
      memoryMode: MEMORY_BUDGET_MODES.map((mode) => ({
        value: mode,
        label: t(MEMORY_MODE_LABEL_KEYS[mode]),
      })),
      textureMemory: TEXTURE_MEMORY_BUDGETS.map((value) => ({
        value,
        label: value === 'auto' ? t('settingsMemoryOptionAuto') : formatMegabytes(value),
      })),
      textureResolution: TEXTURE_RESOLUTION_LIMITS.map((value) => ({
        value,
        label: value === 'auto'
          ? t('settingsMemoryOptionAuto')
          : value === 0 ? t('settingsMemoryOptionOriginal') : `${value / 1024}K`,
      })),
      previewCache: PREVIEW_CACHE_BUDGETS.map((value) => ({
        value,
        label: value === 'auto'
          ? t('settingsMemoryOptionAuto')
          : value === 'off' ? t('settingsMemoryOptionOff') : formatMegabytes(value),
      })),
      modelFile: MODEL_FILE_LIMITS.map((value) => ({
        value,
        label: value === 'auto' ? t('settingsMemoryOptionAuto') : formatMegabytes(value),
      })),
      documentCache: DOCUMENT_CACHE_BUDGETS.map((value) => ({
        value,
        label: value === 'auto'
          ? t('settingsMemoryOptionAuto')
          : value === 0 ? t('settingsMemoryOptionOff') : formatMegabytes(value),
      })),
      textureWorkers: TEXTURE_WORKER_COUNTS.map((value) => ({
        value,
        label: value === 0 ? t('settingsMemoryOptionAuto') : String(value),
      })),
      toneMapping: TONE_MAPPING_MODES.map((mode) => ({
        value: mode,
        label: t(TONE_MAPPING_LABEL_KEYS[mode]),
      })),
      ssaoLevels: SSAO_LEVELS.map((level) => ({
        value: level,
        label: level === 'auto'
          ? t('settingsQualityAuto')
          : level === 'off' ? t('settingsOff') : t(EFFECT_LEVEL_LABEL_KEYS[level]),
      })),
    };
  }, [t]);
  const [draft, setDraft] = React.useState(accepted);
  const [ssaoAutoVisible, setSsaoAutoVisible] = React.useState(false);
  const ssaoDisplayValue = draft.ssao === 'auto' && !ssaoAutoVisible
    ? resolveSsaoLevel('auto')
    : draft.ssao;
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
      setSsaoAutoVisible(false);
      setNotice(null);
    }
  }, [accepted]);

  if (snapshot.status === 'loading') return stateMessage(t, 'settingsLoading');
  if (snapshot.status === 'unavailable') return stateMessage(t, 'settingsUnavailable');

  const readOnly = snapshot.writable !== true;

  async function flushQueue() {
    if (savingRef.current) return;
    savingRef.current = true;
    let failed = false;
    let failedPatch = null;
    try {
      while (queueRef.current !== null) {
        const patch = queueRef.current;
        queueRef.current = null;
        failedPatch = patch;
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
        const desired = normalizePluginSettings({ ...currentAccepted, ...patch });
        if (samePluginSettings(desired, currentAccepted)) {
          const pendingAfter = queueRef.current;
          const nextDraft = normalizePluginSettings({
            ...currentAccepted,
            ...(pendingAfter ?? {}),
          });
          draftRef.current = nextDraft;
          if (mountedRef.current) setDraft(nextDraft);
          failedPatch = null;
          continue;
        }
        const acceptedWrite = await pluginConfigForm.mutate(
          buildSettingsOperations(currentAccepted, desired),
          currentSnapshot.revision,
        );
        if (!acceptedWrite) {
          failed = true;
          break;
        }
        failedPatch = null;
        const settledSnapshot = typeof pluginConfigForm?.getSnapshot === 'function'
          ? pluginConfigForm.getSnapshot()
          : snapshotRef.current;
        snapshotRef.current = settledSnapshot;
        const settledValue = settledSnapshot?.status === 'ready'
          ? normalizePluginSettings(settledSnapshot.value)
          : desired;
        const settledAccepted = samePluginSettings(settledValue, currentAccepted)
          ? desired
          : settledValue;
        acceptedRef.current = settledAccepted;
        baselineRef.current = settledAccepted;
        const pendingAfter = queueRef.current;
        const nextDraft = normalizePluginSettings({
          ...settledAccepted,
          ...(pendingAfter ?? {}),
        });
        draftRef.current = nextDraft;
        if (mountedRef.current) setDraft(nextDraft);
      }
    } catch {
      failed = true;
    } finally {
      savingRef.current = false;
      if (failed && failedPatch !== null) {
        // Keep the rejected fields ahead of any newer queued edits so an
        // explicit retry (or the next edit) cannot silently discard them.
        queueRef.current = { ...failedPatch, ...(queueRef.current ?? {}) };
      }
      if (failed) {
        if (mountedRef.current) setNotice('settingsSaveFailed');
      } else if (queueRef.current !== null) {
        void flushQueue();
      } else if (mountedRef.current) {
        setNotice(null);
      }
    }
  }

  const applyDraft = (next) => {
    const patch = Object.fromEntries(
      buildSettingsOperations(draftRef.current, next)
        .map((operation) => [operation.path[0], operation.value]),
    );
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
    if (Object.keys(patch).length === 0) return;
    // Queue only fields the user actually changed. Unsaved parts of the draft
    // stay out of the next mutation so newer values from other clients are not
    // silently reverted.
    queueRef.current = { ...(queueRef.current ?? {}), ...patch };
    void flushQueue();
  };

  const update = (patch) => {
    applyDraft({ ...draftRef.current, ...patch });
  };

  const updateMemory = (patch) => {
    update({ ...patch, memoryCustomTouched: true });
  };

  const memoryRow = (id, labelKey, helpKey, optionsKey, value, onChange) => h('div', {
    className: 'dsh3ds-row',
  },
  h('div', { className: 'dsh3ds-copy' },
    h('label', { className: 'dsh3ds-label', htmlFor: `dsh3ds-${id}` }, t(labelKey)),
    h('p', { id: `dsh3ds-${id}-help`, className: 'dsh3ds-help' }, t(helpKey))),
  h(SettingsSelect, {
    id: `dsh3ds-${id}`,
    value,
    options: options[optionsKey],
    describedBy: `dsh3ds-${id}-help`,
    onChange,
  }));

  return h(React.Fragment, null,
    h('style', null, SETTINGS_CSS),
    h('div', { className: 'dsh3ds-root', 'data-dsh3d-settings': '' },
      h('div', { className: 'dsh3ds-row' },
        h('div', { className: 'dsh3ds-copy' },
          h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-quality' }, t('settingsQuality')),
          h('p', { id: 'dsh3ds-quality-help', className: 'dsh3ds-help' }, t('settingsQualityHelp'))),
        h(SettingsSelect, {
          id: 'dsh3ds-quality',
          value: draft.renderQuality,
          options: options.quality,
          describedBy: 'dsh3ds-quality-help',
          disabled: readOnly,
          onChange: (value) => {
            setSsaoAutoVisible(false);
            applyDraft(changeQualityMode(
              draftRef.current,
              value,
              baselineRef.current,
              deviceProfile,
            ));
          },
        })),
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
          h(SettingsSelect, {
            id: 'dsh3ds-msaa',
            value: draft.msaaSamples,
            options: options.msaa,
            describedBy: 'dsh3ds-msaa-help',
            disabled: readOnly,
            onChange: (value) => update({ msaaSamples: value }),
          })),
        h('div', { className: 'dsh3ds-row' },
          h('div', { className: 'dsh3ds-copy' },
            h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-shadow' }, t('settingsShadow')),
            h('p', { id: 'dsh3ds-shadow-help', className: 'dsh3ds-help' }, t('settingsShadowHelp'))),
          h(SettingsSelect, {
            id: 'dsh3ds-shadow',
            value: draft.shadowMapSize,
            options: options.shadow,
            describedBy: 'dsh3ds-shadow-help',
            disabled: readOnly,
            onChange: (value) => update({ shadowMapSize: value }),
          })),
        h('h4', { className: 'dsh3ds-group-title' }, t('settingsPostProcessing')),
        h('div', { className: 'dsh3ds-row' },
          h('div', { className: 'dsh3ds-copy' },
            h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-tone-mapping' }, t('settingsToneMapping')),
            h('p', { id: 'dsh3ds-tone-mapping-help', className: 'dsh3ds-help' }, t('settingsToneMappingHelp'))),
          h(SettingsSelect, {
            id: 'dsh3ds-tone-mapping',
            value: draft.toneMapping,
            options: options.toneMapping,
            describedBy: 'dsh3ds-tone-mapping-help',
            disabled: readOnly,
            onChange: (value) => update({ toneMapping: value }),
          })),
        h('div', { className: 'dsh3ds-row' },
          h('div', { className: 'dsh3ds-copy' },
            h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-exposure' }, t('settingsExposure')),
            h('p', { id: 'dsh3ds-exposure-help', className: 'dsh3ds-help' }, t('settingsExposureHelp'))),
          h('div', { className: 'dsh3ds-range-control' },
            h('input', {
              id: 'dsh3ds-exposure',
              className: 'dsh3ds-range',
              type: 'range',
              min: EXPOSURE_RANGE.min,
              max: EXPOSURE_RANGE.max,
              step: EXPOSURE_RANGE.step,
              value: draft.exposure,
              'aria-describedby': 'dsh3ds-exposure-help',
              onChange: (event) => update({ exposure: Number(event.target.value) }),
            }),
            h('output', { className: 'dsh3ds-value', htmlFor: 'dsh3ds-exposure' }, Number(draft.exposure).toFixed(2)))),
        h('div', { className: 'dsh3ds-row' },
          h('div', { className: 'dsh3ds-copy' },
            h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-ssao' }, t('settingsSsao')),
            h('p', { id: 'dsh3ds-ssao-help', className: 'dsh3ds-help' }, t('settingsSsaoHelp'))),
          h(SettingsSelect, {
            id: 'dsh3ds-ssao',
            value: ssaoDisplayValue,
            options: options.ssaoLevels,
            describedBy: 'dsh3ds-ssao-help',
            disabled: readOnly,
            onChange: (value) => {
              setSsaoAutoVisible(value === 'auto');
              update({ ssao: value });
            },
          })),
        h('div', { className: 'dsh3ds-reset-row', 'data-dsh3d-quality-reset': '' },
          h('button', {
            type: 'button',
            className: 'dsh3ds-reset',
            onClick: () => {
              setSsaoAutoVisible(false);
              applyDraft({
                ...draftRef.current,
                ...RENDER_EFFECT_DEFAULTS,
                msaaSamples: deviceProfile.samples,
                shadowMapSize: deviceProfile.shadowMapSize,
              });
            },
          }, t('settingsRestoreDeviceDefaults'))))
        : null,
      h('div', { className: 'dsh3ds-row' },
        h('div', { className: 'dsh3ds-copy' },
          h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-memory-mode' }, t('settingsMemoryBudget')),
          h('p', { id: 'dsh3ds-memory-mode-help', className: 'dsh3ds-help' }, t('settingsMemoryBudgetHelp'))),
        h(SettingsSelect, {
          id: 'dsh3ds-memory-mode',
          value: draft.memoryBudgetMode,
          options: options.memoryMode,
          describedBy: 'dsh3ds-memory-mode-help',
          disabled: readOnly,
          onChange: (value) => applyDraft(changeMemoryBudgetMode(
            draftRef.current,
            value,
            baselineRef.current,
          )),
        })),
      draft.memoryBudgetMode === 'custom'
        ? h('fieldset', {
          className: 'dsh3ds-advanced',
          'data-dsh3d-memory-advanced': '',
          disabled: readOnly,
        },
        h('legend', null, t('settingsMemoryCustomTitle')),
        h('h4', { className: 'dsh3ds-group-title' }, t('settingsModelMemoryGroup')),
        memoryRow(
          'model-file',
          'settingsModelFileLimit',
          'settingsModelFileLimitHelp',
          'modelFile',
          draft.modelFileLimit,
          (value) => updateMemory({ modelFileLimit: value }),
        ),
        memoryRow(
          'document-cache',
          'settingsDocumentCacheBudget',
          'settingsDocumentCacheBudgetHelp',
          'documentCache',
          draft.documentCacheBudget,
          (value) => updateMemory({ documentCacheBudget: value }),
        ),
        h('h4', { className: 'dsh3ds-group-title' }, t('settingsTextureMemoryGroup')),
        memoryRow(
          'texture-memory',
          'settingsTextureMemoryBudget',
          'settingsTextureMemoryBudgetHelp',
          'textureMemory',
          draft.textureMemoryBudget,
          (value) => updateMemory({ textureMemoryBudget: value }),
        ),
        memoryRow(
          'texture-resolution',
          'settingsTextureResolutionLimit',
          'settingsTextureResolutionLimitHelp',
          'textureResolution',
          draft.textureResolutionLimit,
          (value) => updateMemory({ textureResolutionLimit: value }),
        ),
        memoryRow(
          'preview-cache',
          'settingsPreviewCacheBudget',
          'settingsPreviewCacheBudgetHelp',
          'previewCache',
          draft.previewCacheBudget,
          (value) => updateMemory({ previewCacheBudget: value }),
        ),
        memoryRow(
          'texture-workers',
          'settingsTextureWorkers',
          'settingsTextureWorkersHelp',
          'textureWorkers',
          draft.textureWorkerCount,
          (value) => updateMemory({ textureWorkerCount: value }),
        ),
        h('div', { className: 'dsh3ds-reset-row' },
          h('button', {
            type: 'button',
            className: 'dsh3ds-reset',
            onClick: () => applyDraft({
              ...draftRef.current,
              ...memoryPresetSettings('auto'),
              memoryCustomTouched: false,
            }),
          }, t('settingsRestoreDeviceDefaults'))))
        : null,
      h('div', { className: 'dsh3ds-row' },
        h('div', { className: 'dsh3ds-copy' },
          h('label', { className: 'dsh3ds-label', htmlFor: 'dsh3ds-theme' }, t('settingsAppearanceTheme')),
          h('p', { id: 'dsh3ds-theme-help', className: 'dsh3ds-help' }, t('settingsAppearanceThemeHelp'))),
        h(SettingsSelect, {
          id: 'dsh3ds-theme',
          value: draft.appearanceTheme,
          options: options.theme,
          describedBy: 'dsh3ds-theme-help',
          disabled: readOnly,
          onChange: (value) => update({ appearanceTheme: value }),
        })),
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
      h('div', { className: 'dsh3ds-reset-row', 'data-dsh3d-reset-all': '' },
        h('button', {
          type: 'button',
          className: 'dsh3ds-reset',
          disabled: readOnly,
          onClick: () => {
            setSsaoAutoVisible(false);
            applyDraft({ ...DEFAULT_PLUGIN_SETTINGS });
          },
        }, t('settingsRestoreAllDefaults'))),
      notice !== null || readOnly
        ? h('div', { className: 'dsh3ds-actions' },
          notice !== null
            ? h(React.Fragment, null,
              h('span', {
                className: 'dsh3ds-notice',
                'data-kind': 'error',
                role: 'status',
              }, t(notice)),
              notice === 'settingsSaveFailed'
                ? h('button', {
                  type: 'button',
                  className: 'dsh3ds-reset',
                  onClick: () => {
                    void flushQueue();
                  },
                }, t('retry'))
                : null)
            : null,
          readOnly
            ? h('span', { className: 'dsh3ds-notice', role: 'status' }, t('settingsReadOnly'))
            : null)
        : null));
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
