import {
  Bell,
  Check,
  Clock,
  Download,
  EyeOff,
  Moon,
  Palette,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Type,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AppearanceSettings,
  BgPresetId,
  FontPresetId,
  ImagePrivacySettings,
  ThemeMode,
} from '../types';
import { formatDurationLabel } from '../utils/mediaPrivacy';
import {
  ensureWebPushSubscription,
  fetchServerPushConfig,
  getNotificationPermission,
  loadNotificationEnabled,
  toggleSystemNotifications,
  type NotifPermissionState,
} from '../utils/notifications';
import { BG_PRESETS, FONT_PRESETS } from '../utils/themeSettings';

interface SettingsModalProps {
  settings: ImagePrivacySettings;
  appearance: AppearanceSettings;
  currentUsername?: string | null;
  hideDeleteIcons?: boolean;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeBgPreset: (preset: BgPresetId) => void;
  onChangeFontPreset: (font: FontPresetId) => void;
  onToggleHideDelete?: () => void;
  onChange: (next: ImagePrivacySettings) => void;
  onClose: () => void;
}

const TIMER_PRESETS: Array<{ label: string; sec: number }> = [
  { label: 'Off', sec: 0 },
  { label: '10s', sec: 10 },
  { label: '30s', sec: 30 },
  { label: '1m', sec: 60 },
  { label: '5m', sec: 300 },
  { label: '1h', sec: 3600 },
  { label: '24h', sec: 86400 },
];

type TimeUnit = 'sec' | 'min' | 'hr';

function decomposeDuration(seconds: number): { value: string; unit: TimeUnit } {
  if (seconds <= 0) return { value: '', unit: 'min' };
  if (seconds % 3600 === 0) return { value: String(seconds / 3600), unit: 'hr' };
  if (seconds % 60 === 0) return { value: String(seconds / 60), unit: 'min' };
  return { value: String(seconds), unit: 'sec' };
}

function CompactSwitch({
  checked,
  disabled,
  label,
  onClick,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      disabled={disabled}
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
        checked ? 'bg-emerald-500' : 'bg-zinc-400/50 dark:bg-zinc-700'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-4.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export function SettingsModal({
  settings,
  appearance,
  currentUsername,
  hideDeleteIcons = false,
  onChangeTheme,
  onChangeBgPreset,
  onChangeFontPreset,
  onToggleHideDelete,
  onChange,
  onClose,
}: SettingsModalProps) {
  const initial = decomposeDuration(settings.viewDurationSec);
  const [customValue, setCustomValue] = useState(initial.value);
  const [customUnit, setCustomUnit] = useState<TimeUnit>(initial.unit);
  const [notifPerm, setNotifPerm] = useState<NotifPermissionState>(() =>
    getNotificationPermission()
  );
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() =>
    loadNotificationEnabled() && getNotificationPermission() === 'granted'
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [notifBusy, setNotifBusy] = useState(false);

  useEffect(() => {
    const next = decomposeDuration(settings.viewDurationSec);
    setCustomValue(next.value);
    setCustomUnit(next.unit);
  }, [settings.viewDurationSec]);

  useEffect(() => {
    let cancelled = false;
    void fetchServerPushConfig().then((cfg) => {
      if (cancelled) return;
      setServerConfigured(cfg.configured);
      if (cfg.configured && notifEnabled && notifPerm === 'granted') {
        void ensureWebPushSubscription(currentUsername).then((res) => {
          if (!cancelled) setPushSubscribed(res.subscribed);
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentUsername, notifEnabled, notifPerm]);

  const handleToggleNotifications = async () => {
    if (notifBusy) return;
    setNotifBusy(true);
    try {
      const nextEnable = !(notifEnabled && notifPerm === 'granted');
      const res = await toggleSystemNotifications(nextEnable, currentUsername);
      setNotifPerm(res.permission);
      setNotifEnabled(res.enabled);
      setPushSubscribed(res.pushSubscribed);
      if (res.enabled) {
        setServerConfigured(res.serverConfigured);
      }
    } finally {
      setNotifBusy(false);
    }
  };

  const applyCustomTimer = (rawVal: string, unit: TimeUnit) => {
    const cleaned = rawVal.replace(/[^0-9]/g, '');
    setCustomValue(cleaned);
    setCustomUnit(unit);
    if (!cleaned) {
      onChange({ ...settings, viewDurationSec: 0 });
      return;
    }
    const num = Math.max(1, Math.min(999, parseInt(cleaned, 10) || 1));
    const multiplier = unit === 'hr' ? 3600 : unit === 'min' ? 60 : 1;
    const total = Math.min(num * multiplier, 60 * 60 * 24 * 30);
    onChange({ ...settings, viewDurationSec: total });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: 'var(--app-surface)',
          borderColor: 'var(--app-border)',
          color: 'var(--app-text)',
        }}
        className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Compact Header */}
        <div
          style={{ borderColor: 'var(--app-border)' }}
          className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3"
        >
          <h2 id="settings-modal-title" className="font-display text-sm font-semibold">
            Settings
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            style={{
              backgroundColor: 'var(--app-surface-2)',
              borderColor: 'var(--app-border)',
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-[var(--app-text-muted)] transition-colors hover:text-[var(--app-text)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Compact Scrollable Body */}
        <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-3.5">
          {/* Appearance Section (Theme, Background Color, Text Style) */}
          <div className="space-y-2">
            <p className="px-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-muted)]">
              Appearance
            </p>

            {/* Theme Switch */}
            <div
              style={{
                backgroundColor: 'var(--app-surface-2)',
                borderColor: 'var(--app-border)',
              }}
              className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
            >
              <span className="flex items-center gap-2 text-xs font-medium">
                {appearance.theme === 'dark' ? (
                  <Moon className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
                ) : (
                  <Sun className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                )}
                Theme
              </span>

              <div
                style={{
                  backgroundColor: 'var(--app-surface)',
                  borderColor: 'var(--app-border)',
                }}
                className="grid grid-cols-2 gap-0.5 rounded-lg border p-0.5"
              >
                <button
                  type="button"
                  onClick={() => onChangeTheme('dark')}
                  className={`flex h-6 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                    appearance.theme === 'dark'
                      ? 'bg-violet-600 text-white'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <Moon className="h-3 w-3" aria-hidden="true" />
                  Dark
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTheme('light')}
                  className={`flex h-6 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                    appearance.theme === 'light'
                      ? 'bg-violet-600 text-white'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <Sun className="h-3 w-3" aria-hidden="true" />
                  Light
                </button>
              </div>
            </div>

            {/* Background Color */}
            <div
              style={{
                backgroundColor: 'var(--app-surface-2)',
                borderColor: 'var(--app-border)',
              }}
              className="rounded-xl border px-3 py-2"
            >
              <p className="flex items-center gap-1.5 text-xs font-medium">
                <Palette className="h-3.5 w-3.5 text-fuchsia-500 dark:text-fuchsia-400" aria-hidden="true" />
                Background
              </p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {BG_PRESETS.map((preset) => {
                  const selected = appearance.bgPreset === preset.id;
                  const swatch =
                    appearance.theme === 'dark' ? preset.darkSwatch : preset.lightSwatch;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onChangeBgPreset(preset.id)}
                      style={{
                        backgroundColor: 'var(--app-surface)',
                        borderColor: selected ? preset.accentRing : 'var(--app-border)',
                      }}
                      className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-left text-[11px] font-medium transition-all ${
                        selected ? 'ring-1 ring-fuchsia-500/40' : 'hover:opacity-90'
                      }`}
                    >
                      <span
                        style={{
                          backgroundColor: swatch,
                          borderColor: preset.accentRing,
                        }}
                        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border"
                      >
                        {selected && (
                          <Check
                            className={`h-2.5 w-2.5 ${
                              appearance.theme === 'dark' ? 'text-white' : 'text-zinc-900'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <span className="truncate">{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Text Style */}
            <div
              style={{
                backgroundColor: 'var(--app-surface-2)',
                borderColor: 'var(--app-border)',
              }}
              className="rounded-xl border px-3 py-2"
            >
              <p className="flex items-center gap-1.5 text-xs font-medium">
                <Type className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" aria-hidden="true" />
                Text style
              </p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {FONT_PRESETS.map((font) => {
                  const selected = appearance.fontPreset === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => onChangeFontPreset(font.id)}
                      style={{
                        backgroundColor: selected ? 'var(--app-bubble-me)' : 'var(--app-surface)',
                        borderColor: selected ? 'rgb(168 85 247 / 0.7)' : 'var(--app-border)',
                      }}
                      className="flex h-10 flex-col items-center justify-center rounded-lg border px-1.5 text-center transition-all hover:opacity-95"
                    >
                      <span
                        style={{ fontFamily: font.fontFamily }}
                        className="text-xs font-semibold leading-none"
                      >
                        {font.sample}
                      </span>
                      <span className="mt-0.5 text-[10px] leading-none text-[var(--app-text-muted)]">
                        {font.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Preferences Section */}
          <div className="space-y-2">
            <p className="px-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-muted)]">
              Preferences
            </p>

            {notifPerm !== 'unsupported' && (
              <div
                style={{
                  backgroundColor: 'var(--app-surface-2)',
                  borderColor: 'var(--app-border)',
                }}
                className="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Bell className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium">Notifications</p>
                    <p className="truncate text-[11px] text-[var(--app-text-muted)]">
                      {notifPerm === 'denied'
                        ? 'Blocked in browser settings'
                        : notifEnabled
                          ? pushSubscribed
                            ? 'Web Push active · Set per chat in ⋮'
                            : serverConfigured === false
                              ? 'Active while open · Set per chat in ⋮'
                              : 'On · Choose contacts in chat ⋮ menu'
                          : 'Off · Enable alerts for important chats'}
                    </p>
                  </div>
                </div>
                <CompactSwitch
                  checked={notifEnabled && notifPerm === 'granted'}
                  disabled={notifBusy}
                  label="Enable notification tray alerts"
                  onClick={() => void handleToggleNotifications()}
                />
              </div>
            )}

            {onToggleHideDelete && (
              <div
                style={{
                  backgroundColor: 'var(--app-surface-2)',
                  borderColor: 'var(--app-border)',
                }}
                className="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium">Hide delete icons</p>
                    <p className="truncate text-[11px] text-[var(--app-text-muted)]">
                      {hideDeleteIcons
                        ? 'Locked — prevents accidental delete'
                        : 'Show delete buttons normally'}
                    </p>
                  </div>
                </div>
                <CompactSwitch
                  checked={hideDeleteIcons}
                  label="Hide all delete icons"
                  onClick={onToggleHideDelete}
                />
              </div>
            )}
          </div>

          {/* Photo Privacy Section */}
          <div className="space-y-2">
            <p className="px-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-muted)]">
              Sent Photo Privacy
            </p>

            <div
              style={{
                backgroundColor: 'var(--app-surface-2)',
                borderColor: 'var(--app-border)',
              }}
              className="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Download className="h-3.5 w-3.5 shrink-0 text-violet-500 dark:text-violet-300" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-medium">Allow gallery save</p>
                  <p className="truncate text-[11px] text-[var(--app-text-muted)]">
                    {settings.allowDownload ? 'Recipients can save uploads' : 'View-only · Save blocked'}
                  </p>
                </div>
              </div>
              <CompactSwitch
                checked={settings.allowDownload}
                label="Allow recipients to save sent photos"
                onClick={() => onChange({ ...settings, allowDownload: !settings.allowDownload })}
              />
            </div>

            <div
              style={{
                backgroundColor: 'var(--app-surface-2)',
                borderColor: 'var(--app-border)',
              }}
              className="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-300" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-medium">Screenshot shield</p>
                  <p className="truncate text-[11px] text-[var(--app-text-muted)]">
                    Watermark &amp; hide on capture keys
                  </p>
                </div>
              </div>
              <CompactSwitch
                checked={settings.protectScreenshot}
                label="Enable screenshot protection shield"
                onClick={() =>
                  onChange({ ...settings, protectScreenshot: !settings.protectScreenshot })
                }
              />
            </div>

            <div
              style={{
                backgroundColor: 'var(--app-surface-2)',
                borderColor: 'var(--app-border)',
              }}
              className="rounded-xl border px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-medium">
                  <Clock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300" aria-hidden="true" />
                  Auto-delete timer
                </span>
                <span className="text-[11px] font-medium text-[var(--app-text-muted)]">
                  {formatDurationLabel(settings.viewDurationSec)}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-1">
                {TIMER_PRESETS.map((preset) => {
                  const active = settings.viewDurationSec === preset.sec;
                  return (
                    <button
                      key={preset.sec}
                      type="button"
                      onClick={() => onChange({ ...settings, viewDurationSec: preset.sec })}
                      style={{
                        backgroundColor: active ? undefined : 'var(--app-surface)',
                        borderColor: active ? 'rgb(139 92 246 / 0.7)' : 'var(--app-border)',
                      }}
                      className={`h-7 rounded-lg border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-violet-600 text-white'
                          : 'text-[var(--app-text)] hover:border-violet-400/50'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 flex items-center gap-1.5">
                <input
                  id="custom-photo-timer"
                  type="text"
                  inputMode="numeric"
                  aria-label="Custom auto-delete time"
                  value={customValue}
                  onChange={(e) => applyCustomTimer(e.target.value, customUnit)}
                  placeholder="Custom"
                  style={{
                    backgroundColor: 'var(--app-surface)',
                    borderColor: 'var(--app-border)',
                    color: 'var(--app-text)',
                  }}
                  className="h-7 w-16 rounded-lg border px-2 text-xs font-medium tabular-nums outline-none focus:border-violet-400"
                />
                <div
                  style={{
                    backgroundColor: 'var(--app-surface)',
                    borderColor: 'var(--app-border)',
                  }}
                  className="grid flex-1 grid-cols-3 gap-0.5 rounded-lg border p-0.5"
                >
                  {(
                    [
                      { id: 'sec', label: 'Sec' },
                      { id: 'min', label: 'Min' },
                      { id: 'hr', label: 'Hr' },
                    ] as const
                  ).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => applyCustomTimer(customValue || '1', u.id)}
                      className={`h-6 rounded-md text-[11px] font-medium transition-colors ${
                        customUnit === u.id && settings.viewDurationSec > 0
                          ? 'bg-violet-600 text-white'
                          : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                      }`}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'var(--app-surface-2)',
                borderColor: 'var(--app-border)',
              }}
              className="flex items-center gap-2.5 rounded-xl border px-3 py-2"
            >
              <EyeOff className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-300" aria-hidden="true" />
              <p className="text-[11px] text-[var(--app-text-muted)]">
                Photos stay blurred in chat until the recipient taps them.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
