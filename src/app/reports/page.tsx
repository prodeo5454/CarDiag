'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Upload, FileText, Loader2, Plug, Scan, Search } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useOBD } from '@/lib/obd/OBDContext';
import { useScan } from '@/lib/use-scan';
import { codesIn, importReports, loadReports, pendingReport, REPORTS_KEY, type ScanReport } from '@/lib/scan-reports';
import { downloadReport } from '@/lib/scan-export';
import { APP_VERSION } from '@/lib/app-info';
import { loadOEMDatabase } from '@/lib/oem-database';
import ReportDetails from '@/components/reports/ReportDetails';

export default function ReportsPage() {
  const { connectionState } = useOBD();
  const { start, scanning, error } = useScan();
  const [history, setHistory] = useState<ScanReport[]>([]);
  const [unsaved, setUnsaved] = useState<ScanReport>();
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState('');
  const [selectedId, select] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [days, setDays] = useState(0);
  const [, setLookupReady] = useState(false);

  const reload = useCallback(() => {
    try {
      const { reports, skipped } = loadReports();
      setHistory(reports);
      setUnsaved(latest => pendingReport(reports, latest));
      setWarning(skipped ? `${skipped} unreadable records were left untouched and excluded from this view.` : '');
    } catch {
      setWarning('Saved history cannot be read. Check browser storage before scanning again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    select(new URLSearchParams(window.location.hash.slice(1)).get('scan') || '');
    void loadOEMDatabase().then(data => setLookupReady(!!data));
    const refresh = (event: StorageEvent) => {
      if (!event.key || event.key === REPORTS_KEY) reload();
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [reload]);

  // Keep the current report on reload without sending local IDs to the server.
  const setSelectedId = (id: string) => {
    select(id);
    const hash = id ? '#scan=' + encodeURIComponent(id) : '';
    if (window.location.hash !== hash) window.history.replaceState(null, '', window.location.pathname + hash);
  };

  const clearFilters = () => {
    setSearch('');
    setDays(0);
    setStatus('all');
    setSelectedId('');
  };

  const newScan = async () => {
    const result = await start();
    if (result) {
      // Keep a copy across adapter disconnects until reload confirms the write.
      setUnsaved(result);
      reload();
      clearFilters();
      setSelectedId(result.id);
    }
  };

  const exportHistory = () => {
    const data = {
      reports: unsaved ? [unsaved, ...history] : history,
      exportDate: new Date().toISOString(), version: APP_VERSION,
    };
    downloadReport(JSON.stringify(data, null, 2), 'cardiag-reports-' + data.exportDate.slice(0, 10) + '.json', 'application/json');
  };

  const restore = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Choose a scan backup under 10 MB.');
      const result = importReports(JSON.parse(await file.text()));
      reload();
      clearFilters();
      toast.success(`Imported ${result.added} scans · ${result.duplicates} duplicates skipped`);
    } catch (err) {
      toast.error(err instanceof SyntaxError ? 'Invalid JSON. Check the backup and saved history.'
        : err instanceof Error ? err.message : 'Import failed. Check storage space.');
    }
  };

  const query = search.trim().toLowerCase();
  const cutoff = Date.now() - days * 86400000;
  const matches = history.filter(r => {
    if (days && r.timestamp < cutoff) return false;
    const codes = Array.from(codesIn(r).keys());
    if (status === 'issues' && !codes.length) return false;
    if (status === 'empty' && (codes.length || r.unavailable?.length !== 0)) return false;
    if (status === 'partial' && !r.unavailable?.length) return false;
    return !query || [r.vehicle, r.vin, r.make, ...codes].some(v => v?.toLowerCase().includes(query));
  });
  const scores = matches.flatMap(r => r.healthScore == null ? [] : [r.healthScore]);
  const average = scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : '—';
  const selected = unsaved?.id === selectedId ? unsaved : matches.find(r => r.id === selectedId);
  const current = selected ?? matches[0];

  return (
    <div className="report-page space-y-4 sm:space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">Diagnostic Reports</h1>
          <p className="text-surface-400 text-sm mt-1">Saved on this device · <Link href="/advanced" className="text-brand-400 hover:underline">Advanced diagnostics</Link></p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <label className="btn-secondary flex items-center gap-2 px-3 cursor-pointer focus-within:ring-2 focus-within:ring-brand-400">
            <Upload size={16} /> Import scans
            <input type="file" className="sr-only" accept=".json,application/json" onChange={e => void restore(e.currentTarget)} />
          </label>
          <button title="All scans including any unsaved scan, with VINs (JSON)" onClick={exportHistory} disabled={!history.length && !unsaved}
            className="btn-secondary flex items-center gap-2 px-3 disabled:opacity-50">
            <Download size={16} /> Export scans
          </button>
          {connectionState.status === 'connected' ? (
            <button onClick={newScan} disabled={scanning || !!unsaved} className="btn-primary flex gap-2 items-center px-4 disabled:opacity-50">
              {scanning ? <Loader2 className="animate-spin" size={16} /> : <Scan size={16} />}
              {scanning ? 'Scanning…' : 'New scan'}
            </button>
          ) : (
            <Link href="/connection" className="btn-primary flex gap-2 items-center px-3">
              <Plug size={16} /> Connect to scan
            </Link>
          )}
        </div>
      </div>

      {(error || warning) && <p className="text-warning text-sm print:hidden" role="alert">{error || warning}</p>}
      {unsaved && <p role="alert" className="text-warning text-sm print:hidden">
        Latest scan unsaved. Choose Export scans before leaving. Import the file after freeing space.{' '}
        <button onClick={() => setSelectedId(unsaved.id)} className="underline">View scan</button>
      </p>}

      {loading ? <p role="status" className="text-sm text-surface-400">Loading scans…</p> :
        !history.length && !unsaved ? (
          <div className="glass-card p-8 text-center">
            <FileText size={36} className="text-brand-400 mx-auto mb-4" />
            <h2 className="text-lg font-semibold text-white">No saved scans yet</h2>
            <p className="text-sm text-surface-400 max-w-md mx-auto mt-2">Run a scan here or in Diagnostics to save a snapshot. Return after a repair to compare results for the same vehicle.</p>
          </div>
        ) : (
          <>
            <div className={cn('space-y-4 print:hidden', selected && 'hidden xl:block')}>
              <div className="grid gap-2 grid-cols-2 md:grid-cols-[1fr_auto_auto]">
                <label className="relative col-span-2 md:col-span-1">
                  <Search size={16} className="absolute top-3.5 left-3 text-surface-400" />
                  <input type="search" aria-label="Search reports" value={search} placeholder="Vehicle, VIN or trouble code"
                    className="input-field text-sm pl-10 w-full" onChange={e => { setSearch(e.target.value); setSelectedId(''); }} />
                </label>
                <select aria-label="Code status" className="select-field text-sm appearance-auto px-2" value={status}
                  onChange={e => { setStatus(e.target.value); setSelectedId(''); }}>
                  <option value="all">All results</option>
                  <option value="issues">With codes</option>
                  <option value="empty">No codes</option>
                  <option value="partial">Partial scans</option>
                </select>
                <select aria-label="Date range" className="select-field text-sm appearance-auto px-2" value={days}
                  onChange={e => { setDays(Number(e.target.value)); setSelectedId(''); }}>
                  <option value={0}>All dates</option>
                  {[7, 30, 90, 365].map(n => <option key={n} value={n}>Last {n} days</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4">
                {[
                  ['Scans', matches.length],
                  ['Avg. score', average],
                  ['With codes', matches.filter(r => codesIn(r).size > 0).length],
                  ['Partial scans', matches.filter(r => r.unavailable?.length).length],
                ].map(([label, value]) => (
                  <div key={label} className="stat-card px-4 py-3 gap-1">
                    <span className="text-xs text-surface-400">{label}</span>
                    <span className="text-2xl font-semibold text-white">{value}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="report-panels grid grid-cols-1 xl:grid-cols-[minmax(19rem,0.9fr)_minmax(0,1.6fr)] items-start gap-4">
              <div className={cn('glass-card min-w-0 overflow-hidden print:hidden', selected && 'hidden xl:block')}>
                <h2 className="section-title p-4">Scan history</h2>
                {!matches.length && (
                  <div className="p-4 text-sm text-surface-400">No matching reports. <button className="text-brand-400 underline" onClick={clearFilters}>Reset filters</button></div>
                )}
                <div className="xl:max-h-[70vh] xl:overflow-y-auto">
                  {matches.map(r => {
                    const count = codesIn(r).size;
                    return (
                      <button key={r.id} onClick={() => { setSelectedId(r.id); window.scrollTo({ top: 0 }); }}
                        aria-pressed={r.id === selected?.id} className={cn('block w-full text-left px-4 py-3 border-t border-surface-700/50 hover:bg-surface-800/30',
                          r.id === current?.id && 'xl:bg-brand-500/10 xl:border-l-2 xl:border-l-brand-400')}>
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-white truncate">{r.vehicle}</span>
                          <span className={cn('badge shrink-0', count ? 'badge-warning' : 'badge-pending')}>{count} {count === 1 ? 'code' : 'codes'}</span>
                        </span>
                        <span className="block text-xs font-mono text-surface-400 mt-1 truncate">{r.vin}</span>
                        <span className="block text-xs text-surface-400 mt-2">
                          {new Date(r.timestamp).toLocaleString()}
                          {!r.unavailable ? ' · Legacy' : r.unavailable.length ? <span className="text-warning"> · Partial</span> : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {current && <div className={cn('min-w-0 print:block', !selected && 'hidden xl:block')}>
                <ReportDetails key={current.id} report={current} history={history} close={() => setSelectedId('')} />
              </div>}
            </div>
          </>
        )}
    </div>
  );
}
