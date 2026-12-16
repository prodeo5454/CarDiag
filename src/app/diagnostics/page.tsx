'use client';

import { useState, useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import {
  Search,
  Scan,
  Trash2,
  Download,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  XCircle,
  Info,
  Clock,
  DollarSign,
  Wrench,
  ListChecks,
  ArrowRight,
  Plug,
  Loader2,
} from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { searchDTCByCode, searchDTCByKeyword, interpretDTCCode } from '@/lib/dtc-database';
import { getOEMDatabaseStats, loadOEMDatabase } from '@/lib/oem-database';
import { useOBD } from '@/lib/obd/OBDContext';
import { VehicleManager } from '@/lib/vehicle-manager';
import { downloadReport } from '@/lib/scan-export';
import { useScan } from '@/lib/use-scan';
import { codeGroups, groups, scanIdentity } from '@/lib/scan-reports';
import type { DTCCode, DTCCategory, DTCSeverity } from '@/types';

export default function DiagnosticsPage() {
  const { connectionState, clearDTCs, manager } = useOBD();
  const { start, scanning, report, error, saved, reset } = useScan();
  const isConnected = connectionState.status === 'connected';
  const identity = report ?? scanIdentity(connectionState.vin, VehicleManager.getVehicles(), VehicleManager.getActiveVehicle());
  const vehicleMake = identity.make;
  const scanComplete = !!report;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<DTCCategory | 'all'>('all');
  const [selectedSeverity, setSelectedSeverity] = useState<DTCSeverity | 'all'>('all');
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [oemCodes, setOemCodes] = useState<number | null>(null);

  useEffect(() => {
    void loadOEMDatabase().then(() => setOemCodes(getOEMDatabaseStats()?.uniqueCodes ?? null));
  }, []);

  // Resolve raw DTC codes against the reference database
  const resolveCode = (code: string, tag: 'stored' | 'pending' | 'permanent'): DTCCode & { tag: string } => {
    const lookup = searchDTCByCode(code, vehicleMake);
    if (lookup) return { ...lookup, tag };
    return {
      code,
      description: `Unknown DTC — ${code}`,
      category: (code.startsWith('P')
        ? 'powertrain'
        : code.startsWith('C')
          ? 'chassis'
          : code.startsWith('B')
            ? 'body'
            : 'network') as DTCCategory,
      severity: tag === 'permanent' ? 'critical' : tag === 'stored' ? 'warning' : 'pending',
      system: 'Unknown',
      possibleCauses: ['Refer to vehicle service manual'],
      symptoms: ['Check engine light may be on'],
      solutions: ['Diagnose with full service manual procedure'],
      tag,
    };
  };

  const activeCodes = report ? [
    ...report.codesStored.map(c => resolveCode(c, 'stored')),
    ...report.codesPending.map(c => resolveCode(c, 'pending')),
    ...report.codesPermanent.map(c => resolveCode(c, 'permanent')),
  ] : [];

  const matches: (DTCCode & { tag?: string })[] = searchQuery.trim()
    ? searchDTCByKeyword(searchQuery, vehicleMake)
    : activeCodes;
  const filteredCodes = matches.filter(c =>
    (selectedCategory === 'all' || c.category === selectedCategory) &&
    (selectedSeverity === 'all' || c.severity === selectedSeverity)
  );

  const startScan = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedSeverity('all');
    setExpandedCode(null);
    void start();
  };

  const exportScan = useCallback(() => {
    if (!report) return;
    const data = {
      ...report,
      timestamp: new Date(report.timestamp).toISOString(),
      stored: report.codesStored,
      pending: report.codesPending,
      permanent: report.codesPermanent,
    };
    downloadReport(JSON.stringify(data, null, 2), `dtc-scan-${report.timestamp}.json`, 'application/json');
  }, [report]);

  const handleClear = useCallback(async () => {
    if (!report || !saved || !manager.isConnected() || scanning || clearing) return;
    if (!window.confirm(`Clear codes for ${report.vehicle} (${report.vin})? This can reset readiness monitors and erase freeze-frame data. The saved report will remain. Permanent codes may still be present.`)) return;
    setClearing(true);
    try {
      const ok = await clearDTCs();
      if (ok) {
        reset();
        toast.success('ECU acknowledged the request. Scan again to check remaining codes.');
      } else {
        toast.error('Clear unconfirmed. Scan again to check the current codes.');
      }
    } catch (err) {
      console.error('[Diagnostics] Clear error:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to clear DTCs');
    } finally {
      setClearing(false);
    }
  }, [manager, report, saved, scanning, clearing, clearDTCs, reset]);

  const severityIcon = (severity: DTCSeverity) => {
    switch (severity) {
      case 'critical': return <XCircle className="w-4 h-4 text-danger" />;
      case 'warning': return <AlertTriangle className="w-4 h-4 text-warning" />;
      case 'info': return <Info className="w-4 h-4 text-info" />;
      case 'pending': return <Clock className="w-4 h-4 text-surface-400" />;
    }
  };

  const severityBadge = (severity: DTCSeverity) => {
    const classes: Record<DTCSeverity, string> = {
      critical: 'badge-critical',
      warning: 'badge-warning',
      info: 'badge-info',
      pending: 'badge-pending',
    };
    return classes[severity];
  };

  const categoryLabel: Record<DTCCategory, string> = {
    powertrain: 'Powertrain (P)',
    body: 'Body (B)',
    chassis: 'Chassis (C)',
    network: 'Network (U)',
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Diagnostics</h1>
          <p className="text-surface-400 text-sm mt-1">
            Read and clear DTCs from the ECU — or use{' '}
            <Link href="/advanced" className="text-brand-400 hover:underline">Advanced AI</Link> for full analysis
            {oemCodes != null && (
              <span className="text-success"> · {oemCodes.toLocaleString()} OEM codes offline</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <button
            onClick={handleClear}
            disabled={!isConnected || !saved || scanning || clearing || !report || !(report.codesStored.length || report.codesPending.length)}
            className="btn-danger flex items-center gap-2 text-xs sm:text-sm py-2 px-3 sm:px-5 disabled:opacity-50"
          >
            {clearing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            {clearing ? 'Clearing...' : 'Clear'}
          </button>
          <button
            onClick={exportScan}
            className="btn-secondary flex items-center gap-2 text-xs sm:text-sm py-2 px-3 sm:px-5"
            disabled={!scanComplete}
          >
            <Download className="w-4 h-4" /> Export
          </button>
          {isConnected ? (
            <button
              onClick={startScan}
              disabled={scanning || clearing}
              className="btn-primary flex items-center gap-2 text-xs sm:text-sm py-2 px-3 sm:px-5 disabled:opacity-50"
            >
              <Scan className={cn('w-4 h-4', scanning && 'animate-spin')} />
              {scanning ? 'Reading...' : 'Scan'}
            </button>
          ) : (
            <Link href="/connection" className="btn-primary flex items-center gap-2 text-xs sm:text-sm py-2 px-3 sm:px-5">
              <Plug className="w-4 h-4" /> Connect
            </Link>
          )}
        </div>
      </div>

      {/* Connection Banner */}
      {!isConnected && (
        <div className="glass-card p-6 sm:p-8 text-center border-l-4 border-l-brand-500">
          <Plug className="w-10 h-10 sm:w-12 sm:h-12 text-surface-600 mx-auto mb-3" />
          <h3 className="text-base sm:text-lg font-medium text-white mb-2">Connect to Your Vehicle</h3>
          <p className="text-surface-400 text-xs sm:text-sm max-w-md mx-auto mb-4">
            Plug your OBD-II adapter into the vehicle, then pair it on the Connection page to read and clear DTCs.
          </p>
          <Link href="/connection" className="btn-primary inline-flex items-center gap-2 text-sm">
            <Plug className="w-4 h-4" /> Go to Connection
          </Link>
        </div>
      )}

      {error && <p role="alert" className="glass-card p-4 text-danger text-sm">{error}</p>}
      {report && (
        <div className="glass-card p-4 space-y-3 text-sm" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-white">{report.vehicle} · {new Date(report.timestamp).toLocaleTimeString()}</h2>
              <p className="text-xs text-surface-400">{report.vin}{report.source === 'profile' && ' · Active profile only, VIN unverified'}</p>
            </div>
            {saved ? (
              <Link href={`/reports#scan=${encodeURIComponent(report.id)}`} className="text-brand-400 hover:underline">Saved in Reports →</Link>
            ) : <span className="text-warning">Unsaved. Export now. Clearing disabled.</span>}
          </div>
          <div className="flex flex-wrap gap-4">
            {groups.map(key => (
              <span className="text-surface-300" key={key}>{codeGroups[key]} · {report.unavailable?.includes(key)
                ? <span className="text-warning">Unavailable</span> : report[key].length}</span>
            ))}
          </div>
          {!!report.unavailable?.length && <p className="text-warning">Partial scan. Unavailable lists could contain additional codes.</p>}
        </div>
      )}

      {/* Search & Filters */}
      <div className="glass-card p-3 sm:p-4 space-y-3 sm:space-y-0">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3 sm:gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by code or keyword..."
              className="input-field w-full pl-10 text-sm py-2"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as DTCCategory | 'all')}
              className="select-field text-xs sm:text-sm py-2 px-3 flex-1 lg:flex-initial"
            >
              <option value="all">All Categories</option>
              <option value="powertrain">Powertrain (P)</option>
              <option value="body">Body (B)</option>
              <option value="chassis">Chassis (C)</option>
              <option value="network">Network (U)</option>
            </select>
            <select
              value={selectedSeverity}
              onChange={(e) => setSelectedSeverity(e.target.value as DTCSeverity | 'all')}
              className="select-field text-xs sm:text-sm py-2 px-3 flex-1 lg:flex-initial"
            >
              <option value="all">All Severity</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
              <option value="pending">Pending</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results Count */}
      {(searchQuery || scanComplete) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-xs sm:text-sm text-surface-400">
            {searchQuery.trim() ? 'Reference matches · ' : 'Scan matches · '}<span className="text-white font-medium">{filteredCodes.length}</span> trouble code{filteredCodes.length !== 1 ? 's' : ''}
          </p>
          <div className="flex items-center gap-3 text-[10px] sm:text-xs">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-danger" /> Critical: {filteredCodes.filter(c => c.severity === 'critical').length}</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-warning" /> Warning: {filteredCodes.filter(c => c.severity === 'warning').length}</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-info" /> Info: {filteredCodes.filter(c => c.severity === 'info').length}</span>
          </div>
        </div>
      )}

      {/* DTC List */}
      <div className="space-y-3">
        {filteredCodes.map((code) => {
          const id = `${code.code}-${code.tag}`;
          const isExpanded = expandedCode === id;
          const interpretation = interpretDTCCode(code.code);
          const tag = code.tag;
          return (
            <div key={`${code.code}-${tag}`} className={cn('glass-card overflow-hidden transition-all duration-300', isExpanded && 'glow-brand')}>
              {/* Code Header */}
              <button
                onClick={() => setExpandedCode(isExpanded ? null : id)}
                className="w-full p-3 sm:p-4 flex items-center gap-3 sm:gap-4 hover:bg-surface-800/30 transition-colors text-left"
              >
                {severityIcon(code.severity)}
                <span className={cn('badge font-mono text-[10px] sm:text-xs', severityBadge(code.severity))}>{code.code}</span>
                {tag && (
                  <span className={cn('text-[9px] sm:text-[10px] px-1.5 sm:px-2 py-0.5 rounded-full',
                    tag === 'stored' ? 'bg-warning/10 text-warning' :
                    tag === 'pending' ? 'bg-info/10 text-info' :
                    'bg-danger/10 text-danger'
                  )}>{tag}</span>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs sm:text-sm font-medium text-white truncate">{code.description}</p>
                  <p className="text-[9px] sm:text-xs text-surface-400 mt-0.5">{code.system} | {categoryLabel[code.category]}</p>
                </div>
                {isExpanded ? <ChevronUp className="w-4 h-4 text-surface-400" /> : <ChevronDown className="w-4 h-4 text-surface-400" />}
              </button>

              {/* Expanded Detail */}
              {isExpanded && (
                <div className="px-3 sm:px-4 pb-4 border-t border-surface-700/50 animate-slide-up">
                  {/* Code Interpretation */}
                  {interpretation && (
                    <div className="mt-4 p-3 rounded-xl bg-surface-800/50 border border-surface-700/30">
                      <h4 className="text-[9px] sm:text-xs font-semibold text-surface-400 uppercase tracking-wider mb-2">Code Breakdown</h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <span className="text-surface-500 text-[10px] block">Prefix</span>
                          <span className="text-white font-mono font-bold">{interpretation.prefix}</span>
                          <span className="text-[10px] text-surface-400 ml-1">({interpretation.category})</span>
                        </div>
                        <div>
                          <span className="text-surface-500 text-[10px] block">Type</span>
                          <span className="text-white text-[10px]">{interpretation.type}</span>
                        </div>
                        <div>
                          <span className="text-surface-500 text-[10px] block">Subsystem</span>
                          <span className="text-white font-mono">{interpretation.number.substring(0, 1)}xx</span>
                        </div>
                        <div>
                          <span className="text-surface-500 text-[10px] block">Specific Fault</span>
                          <span className="text-white font-mono">x{interpretation.number.substring(1)}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                    {/* Possible Causes */}
                    <div>
                      <h4 className="text-[9px] sm:text-xs font-semibold text-surface-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <AlertTriangle className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> Possible Causes
                      </h4>
                      <ul className="space-y-1">
                        {code.possibleCauses.map((cause, i) => (
                          <li key={i} className="text-[11px] sm:text-sm text-surface-300 flex items-start gap-2">
                            <ArrowRight className="w-3 h-3 text-surface-500 mt-1 flex-shrink-0" />
                            {cause}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Symptoms */}
                    <div>
                      <h4 className="text-[9px] sm:text-xs font-semibold text-surface-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <ListChecks className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> Symptoms
                      </h4>
                      <ul className="space-y-1">
                        {code.symptoms.map((symptom, i) => (
                          <li key={i} className="text-[11px] sm:text-sm text-surface-300 flex items-start gap-2">
                            <ArrowRight className="w-3 h-3 text-surface-500 mt-1 flex-shrink-0" />
                            {symptom}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Solutions */}
                    <div>
                      <h4 className="text-[9px] sm:text-xs font-semibold text-surface-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <Wrench className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> Recommended Solutions
                      </h4>
                      <ul className="space-y-1">
                        {code.solutions.map((solution, i) => (
                          <li key={i} className="text-[11px] sm:text-sm text-surface-300 flex items-start gap-2">
                            <span className="text-brand-400 font-bold text-[10px] mt-0.5">{i + 1}.</span>
                            {solution}
                          </li>
                        ))}
                      </ul>
                      {code.estimatedCost && (
                        <div className="mt-3 p-2 rounded-lg bg-surface-800/50 flex items-center gap-2">
                          <DollarSign className="w-3.5 h-3.5 text-success" />
                          <span className="text-[11px] sm:text-sm text-surface-300">
                            Est: <span className="text-white font-medium">${code.estimatedCost.min} - ${code.estimatedCost.max}</span>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Empty State */}
      {isConnected && !scanning && !scanComplete && !searchQuery && (
        <div className="glass-card p-12 text-center">
          <Scan className="w-16 h-16 text-surface-600 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-white mb-2">Ready to Scan</h3>
          <p className="text-surface-400 text-sm max-w-md mx-auto mb-6">
            Scan stored, pending and permanent codes. Results are saved in Reports on this device.
          </p>
          <button onClick={startScan} className="btn-primary inline-flex items-center gap-2">
            <Scan className="w-4 h-4" /> Start Scan
          </button>
        </div>
      )}
    </div>
  );
}
