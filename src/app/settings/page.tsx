'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Settings,
  Save,
  Download,
  Upload,
  Trash2,
  Smartphone,
  Monitor,
  Bell,
  Shield,
  Database,
  Globe,
  Palette,
  Volume2,
  Wifi,
  Battery,
  Car,
  User,
  Moon,
  Sun,
  Languages,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { MaintenanceTracker } from '@/lib/obd/maintenance-tracker';
import { usePWA } from '@/components/PWAProvider';
import AISettingsCard from '@/components/settings/AISettingsCard';
import OEMDatabaseCard from '@/components/settings/OEMDatabaseCard';
import { usePreferences } from '@/components/providers/PreferencesProvider';
import {
  type CarDiagPreferences,
  DEFAULT_PREFERENCES,
  getPreferences,
} from '@/lib/preferences';
import { getKnownAdapters } from '@/lib/adapter-history';
import SettingsToggle from '@/components/ui/SettingsToggle';
import { APP_BUILD_DATE, APP_VERSION, getPlatformLabel, isNativeApp } from '@/lib/app-info';

export default function SettingsPage() {
  const { isInstalled, canInstall, install } = usePWA();
  const { setPreferences: applyPreferences, patchPreferences } = usePreferences();
  const [preferences, setPreferences] = useState<CarDiagPreferences>(DEFAULT_PREFERENCES);

  const [ready, setReady] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [knownAdapters, setKnownAdapters] = useState<{ id: string; name: string; type: string }[]>([]);

  useEffect(() => {
    setPreferences(getPreferences());
    setKnownAdapters(getKnownAdapters());
    setReady(true);
  }, []);

  // The device platform, downloaded OEM version and saved preferences are only
  // known in the browser. Keep the initial render consistent with the static page.
  if (!ready) return <p role="status" className="text-surface-400">Loading settings…</p>;

  const applyThemePreview = (theme: CarDiagPreferences['theme']) => {
    const next = { ...preferences, theme };
    setPreferences(next);
    setHasChanges(true);
    patchPreferences({ theme });
  };

  const updatePreference = <K extends keyof CarDiagPreferences,>(category: K, value: CarDiagPreferences[K]) => {
    setPreferences(prev => ({ ...prev, [category]: value }));
    setHasChanges(true);
  };

  const updateNestedPreference = <K extends 'notifications' | 'display' | 'obd', Field extends keyof CarDiagPreferences[K]>(
    category: K, key: Field, value: CarDiagPreferences[K][Field]
  ) => {
    setPreferences(prev => ({
      ...prev,
      [category]: { ...prev[category], [key]: value },
    }));
    setHasChanges(true);
  };

  const savePreferences = async () => {
    setIsSaving(true);
    try {
      applyPreferences(preferences);
      setKnownAdapters(getKnownAdapters());
      setHasChanges(false);
      setSaveStatus('success');
      setTimeout(() => setSaveStatus('idle'), 3000);
    } catch (error) {
      console.error('Failed to save preferences:', error);
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  const exportData = () => {
    const data = MaintenanceTracker.exportMaintenanceData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cardiag-backup-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const importData = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = JSON.parse(e.target?.result as string);
          if (!Array.isArray(data?.history) || !Array.isArray(data?.schedules)) {
            alert('Choose a maintenance backup. Use Reports to import scans.');
            return;
          }
          if (!MaintenanceTracker.importMaintenanceData(data)) throw new Error('Import failed');
          alert('Data imported successfully!');
        } catch (error) {
          alert('Failed to import data. Please check the file format.');
        }
      };
      reader.readAsText(file);
    }
  };

  const clearAllData = () => {
    if (confirm('Are you sure you want to clear all data? This action cannot be undone.')) {
      localStorage.clear();
      alert('All data cleared. The app will reload.');
      window.location.reload();
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Settings</h1>
          <p className="text-surface-400 text-sm mt-1">Configure your CarDiag Pro experience</p>
        </div>
        <div className="flex items-center gap-3">
          {hasChanges && (
            <button
              type="submit" form="obd-settings"
              disabled={isSaving}
              className="btn-primary flex items-center gap-2 text-sm disabled:opacity-50"
            >
              {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          )}
          {saveStatus === 'success' && (
            <div className="flex items-center gap-2 text-success">
              <CheckCircle2 className="w-4 h-4" />
              <span className="text-sm">Saved</span>
            </div>
          )}
          {saveStatus === 'error' && (
            <div className="flex items-center gap-2 text-danger">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-sm">Error</span>
            </div>
          )}
        </div>
      </div>

      {/* Settings Grid */}
      <div className="grid grid-cols-12 gap-y-6 lg:gap-x-6 [&>*]:min-w-0">
        {/* Appearance */}
        <div className="col-span-12 lg:col-span-4 glass-card p-5">
          <div className="flex items-center gap-3 mb-4">
            <Palette className="w-5 h-5 text-brand-400" />
            <h2 className="section-title">Appearance</h2>
          </div>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Theme</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: 'light', icon: Sun, label: 'Light' },
                  { value: 'dark', icon: Moon, label: 'Dark' },
                  { value: 'auto', icon: Monitor, label: 'Auto' },
                ].map(({ value, icon: Icon, label }) => (
                  <button
                    key={value}
                    onClick={() => applyThemePreview(value as CarDiagPreferences['theme'])}
                    className={`flex flex-col items-center gap-2 p-3 rounded-lg border transition-all ${
                      preferences.theme === value
                        ? 'bg-brand-500/20 border-brand-500'
                        : 'bg-surface-800/50 border-surface-700/30 hover:bg-surface-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-xs">{label}</span>
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-surface-500 mt-2">Light theme is beta — some screens may stay dark.</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Language</label>
              <select
                value={preferences.language}
                onChange={(e) => updatePreference('language', e.target.value)}
                className="select-field w-full text-sm"
              >
                <option value="en">English</option>
                <option value="es">Español</option>
                <option value="fr">Français</option>
                <option value="de">Deutsch</option>
                <option value="it">Italiano</option>
                <option value="pt">Português</option>
                <option value="ru">Pycckki</option>
                <option value="ja">Japanese</option>
                <option value="zh">Chinese</option>
                <option value="ko">Korean</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Units</label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { value: 'metric', label: 'Metric (km, °C)' },
                  { value: 'imperial', label: 'Imperial (mi, °F)' },
                ] as const).map(({ value, label }) => (
                  <button
                    key={value}
                    onClick={() => updatePreference('units', value)}
                    className={`px-3 py-2 rounded-lg border transition-all text-sm ${
                      preferences.units === value
                        ? 'bg-brand-500/20 border-brand-500'
                        : 'bg-surface-800/50 border-surface-700/30 hover:bg-surface-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Notifications */}
        <div className="col-span-12 lg:col-span-4 glass-card p-5">
          <div className="flex items-center gap-3 mb-4">
            <Bell className="w-5 h-5 text-brand-400" />
            <h2 className="section-title">Notifications</h2>
          </div>
          
          <div className="space-y-3">
            {([
              { key: 'enabled', label: 'Enable Notifications', description: 'Show system notifications' },
              { key: 'maintenance', label: 'Maintenance Reminders', description: 'Alert for upcoming service' },
              { key: 'diagnostics', label: 'Diagnostic Alerts', description: 'New DTCs detected' },
              { key: 'connection', label: 'Connection Status', description: 'Adapter connect/disconnect' },
              { key: 'updates', label: 'App Updates', description: 'New versions available' },
            ] as const).map(({ key, label, description }) => (
              <div key={key} className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-white">{label}</p>
                  <p className="text-xs text-surface-500">{description}</p>
                </div>
                <button
                  aria-label={label} aria-pressed={preferences.notifications[key]}
                  onClick={() => updateNestedPreference('notifications', key, !preferences.notifications[key])}
                  className={`w-12 h-6 rounded-full transition-all ${
                    preferences.notifications[key]
                      ? 'bg-brand-500'
                      : 'bg-surface-700'
                  }`}
                >
                  <div className={`w-5 h-5 bg-white rounded-full transition-transform ${
                    preferences.notifications[key] ? 'translate-x-6' : 'translate-x-0.5'
                  }`} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Data Management */}
        <div className="col-span-12 lg:col-span-4 glass-card p-5">
          <div className="flex items-center gap-3 mb-4">
            <Database className="w-5 h-5 text-brand-400" />
            <h2 className="section-title">Data Management</h2>
          </div>
          
          <div className="space-y-4">
            <p className="text-sm text-surface-300">
              Scans and maintenance records are saved on this device. Export both before clearing data or changing devices.
            </p>
            <Link href="/reports" className="btn-secondary flex items-center justify-center gap-2 text-sm">
              <Database className="w-4 h-4" /> Manage scan backups
            </Link>
            <p className="text-xs text-surface-400">
              Backups are manual. Scan files include vehicle identification numbers.
            </p>

            <div className="pt-3 border-t border-surface-700/50 space-y-2">
              <button
                onClick={exportData}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-surface-800/50 border border-surface-700/30 rounded-lg text-white hover:bg-surface-800 transition-all"
              >
                <Download className="w-4 h-4" />
                <span className="text-sm">Export maintenance</span>
              </button>
              
              <label className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-surface-800/50 border border-surface-700/30 rounded-lg text-white hover:bg-surface-800 transition-all cursor-pointer">
                <Upload className="w-4 h-4" />
                <span className="text-sm">Import maintenance</span>
                <input type="file" accept=".json" onChange={importData} className="hidden" />
              </label>
              
              <button
                onClick={clearAllData}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-danger/10 border border-danger/30 rounded-lg text-danger hover:bg-danger/20 transition-all"
              >
                <Trash2 className="w-4 h-4" />
                <span className="text-sm">Clear All Data</span>
              </button>
            </div>
          </div>
        </div>

        {/* Display Settings */}
        <div className="col-span-12 lg:col-span-4 glass-card p-5">
          <div className="flex items-center gap-3 mb-4">
            <Monitor className="w-5 h-5 text-brand-400" />
            <h2 className="section-title">Display</h2>
          </div>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Dashboard Layout</label>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { value: 'compact', label: 'Compact' },
                  { value: 'standard', label: 'Standard' },
                  { value: 'detailed', label: 'Detailed' },
                ] as const).map(({ value, label }) => (
                  <button
                    key={value}
                    onClick={() => updateNestedPreference('display', 'dashboardLayout', value)}
                    className={`px-3 py-2 rounded-lg border transition-all text-sm ${
                      preferences.display.dashboardLayout === value
                        ? 'bg-brand-500/20 border-brand-500'
                        : 'bg-surface-800/50 border-surface-700/30 hover:bg-surface-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Refresh Rate</label>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { value: 'fast', label: 'Fast' },
                  { value: 'normal', label: 'Normal' },
                  { value: 'slow', label: 'Slow' },
                ] as const).map(({ value, label }) => (
                  <button
                    key={value}
                    onClick={() => updateNestedPreference('display', 'refreshRate', value)}
                    className={`px-3 py-2 rounded-lg border transition-all text-sm ${
                      preferences.display.refreshRate === value
                        ? 'bg-brand-500/20 border-brand-500'
                        : 'bg-surface-800/50 border-surface-700/30 hover:bg-surface-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {([
              { key: 'showTooltips', label: 'Show Tooltips' },
              { key: 'animations', label: 'Enable Animations' },
            ] as const).map(({ key, label }) => (
              <div key={key} className="flex items-center justify-between">
                <p className="text-sm text-white">{label}</p>
                <button
                  aria-label={label} aria-pressed={preferences.display[key]}
                  onClick={() => updateNestedPreference('display', key, !preferences.display[key])}
                  className={`w-12 h-6 rounded-full transition-all ${
                    preferences.display[key]
                      ? 'bg-brand-500'
                      : 'bg-surface-700'
                  }`}
                >
                  <div className={`w-5 h-5 bg-white rounded-full transition-transform ${
                    preferences.display[key] ? 'translate-x-6' : 'translate-x-0.5'
                  }`} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* OBD Settings */}
        <div className="col-span-12 lg:col-span-4 glass-card p-5">
          <div className="flex items-center gap-3 mb-4">
            <Car className="w-5 h-5 text-brand-400" />
            <h2 className="section-title">OBD Settings</h2>
          </div>
          
          <form id="obd-settings" className="space-y-4" onSubmit={event => { event.preventDefault(); void savePreferences(); }}>
            <SettingsToggle
              label="Auto Connect"
              description="Reconnect to preferred or last adapter on launch"
              checked={preferences.obd.autoConnect}
              onChange={(v) => updateNestedPreference('obd', 'autoConnect', v)}
            />

            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Preferred adapter</label>
              <select
                value={preferences.obd.preferredAdapter}
                onChange={(e) => updateNestedPreference('obd', 'preferredAdapter', e.target.value)}
                className="select-field w-full text-sm"
              >
                <option value="">Any — use last connected</option>
                {knownAdapters.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.type})
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-surface-500 mt-1">
                Scan on Connection to populate. Star marks preferred in the list.
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Scan Interval (ms)</label>
              <input
                type="number" required
                value={Number.isFinite(preferences.obd.scanInterval) ? preferences.obd.scanInterval : ''}
                onChange={(e) => updateNestedPreference('obd', 'scanInterval', e.target.valueAsNumber)}
                className="w-full px-3 py-2 bg-surface-800 border border-surface-700/30 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                min="100"
                max="10000"
                step="100"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Command timeout (ms)</label>
              <input
                type="number" required
                value={Number.isFinite(preferences.obd.timeout) ? preferences.obd.timeout : ''}
                onChange={(e) =>
                  updateNestedPreference('obd', 'timeout', e.target.valueAsNumber)
                }
                className="input-field w-full text-sm"
                min={1000}
                max={30000}
                step={1000}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-surface-300 mb-2">Retry Attempts</label>
              <input
                type="number" required
                value={Number.isFinite(preferences.obd.retryAttempts) ? preferences.obd.retryAttempts : ''}
                onChange={(e) => updateNestedPreference('obd', 'retryAttempts', e.target.valueAsNumber)}
                className="w-full px-3 py-2 bg-surface-800 border border-surface-700/30 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                min="0"
                max="10"
                step="1"
              />
            </div>
          </form>
        </div>

        <AISettingsCard />
        <OEMDatabaseCard />

        {/* PWA Info */}
        <div className="col-span-12 lg:col-span-4 glass-card p-5">
          <div className="flex items-center gap-3 mb-4">
            <Smartphone className="w-5 h-5 text-brand-400" />
            <h2 className="section-title">App Info</h2>
          </div>
          
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-heading">Installed as PWA</p>
                <p className="text-xs text-surface-500">Native app experience</p>
              </div>
              <div className={`px-2 py-1 rounded-full text-xs ${
                isInstalled || isNativeApp() ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'
              }`}>
                {isNativeApp() ? 'Native' : isInstalled ? 'Installed' : 'Browser'}
              </div>
            </div>

            {!isNativeApp() && !isInstalled && canInstall && (
              <button
                onClick={install}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-brand-500/20 border border-brand-500 rounded-lg text-brand-400 hover:bg-brand-500/30 transition-all"
              >
                <Download className="w-4 h-4" />
                <span className="text-sm">Install App</span>
              </button>
            )}

            <div className="pt-3 border-t border-surface-700/50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-surface-500">Version</span>
                <span className="text-xs text-surface-300">{APP_VERSION}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-surface-500">Build</span>
                <span className="text-xs text-surface-300">{APP_BUILD_DATE}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-surface-500">Platform</span>
                <span className="text-xs text-surface-300">{getPlatformLabel()}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
