'use client';

import { useState } from 'react';
import { Download, Printer, GitCompareArrows, ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { codesIn, codeGroups, groups, compareScans, sameVehicle, sensorKeys, sensors, type ScanReport } from '@/lib/scan-reports';
import { describeCode, downloadReport, reportText } from '@/lib/scan-export';

type Props = { report: ScanReport; history: ScanReport[]; close: () => void };

export default function ReportDetails({ report, history, close }: Props) {
  const [choice, setChoice] = useState<string>();
  const earlier = history.filter(r => r.timestamp < report.timestamp && sameVehicle(r, report)
    && report.unavailable && r.unavailable && groups.some(k => !r.unavailable?.includes(k) && !report.unavailable?.includes(k)));
  const baseline = earlier.find(r => r.id === choice) ?? earlier[0];
  const diff = baseline && compareScans(baseline, report);
  const codes = codesIn(report);
  const readings = sensorKeys.filter(key => report.sensorData[key] != null);
  const lamp = report.milOn == null ? 'Unavailable' : report.milOn ? 'On' : 'Off';
  const text = () => downloadReport(reportText(report, baseline), 'diagnostic-report-' + report.timestamp + '.txt', 'text/plain;charset=utf-8');

  return (
    <article className="report-details glass-card p-4 sm:p-6 space-y-5 min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button onClick={close} className="flex items-center gap-1 text-sm text-brand-400 mb-3 xl:hidden print:hidden">
            <ArrowLeft className="w-4 h-4" /> Scan history
          </button>
          <div className="text-xs text-surface-400">CarDiag · {new Date(report.timestamp).toLocaleString()}</div>
          <h2 className="text-xl font-bold text-white break-words mt-1">{report.vehicle}</h2>
          <p className="text-xs text-surface-400 mt-1 break-all"><span className="font-mono">{report.vin}</span> · {report.protocol}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <button onClick={text} className="btn-secondary text-xs px-3 py-2 flex items-center gap-2">
            <Download size={15} /> Text
          </button>
          <button onClick={() => window.print()} className="btn-secondary text-xs px-3 py-2 flex items-center gap-2">
            <Printer size={15} /> Print / PDF
          </button>
        </div>
      </header>
      {report.source === 'profile' && <p className="text-warning text-sm">VIN from the active profile. The ECU did not confirm this vehicle.</p>}
      {!report.unavailable && <p className="text-warning text-sm">Legacy scan. Code accuracy and coverage are unverified. Run a new scan for comparison.</p>}
      {!!report.unavailable?.length && <p className="text-warning text-sm">Partial scan. Unavailable lists · {report.unavailable.map(k => codeGroups[k]).join(', ')}</p>}

      <dl className="grid grid-cols-3 gap-2">
        {[
          ['Scan score', report.healthScore == null ? '—' : report.healthScore + '/100'],
          ['Engine light', lamp],
          ['Ready tests', report.readinessTotal ? report.readinessComplete + '/' + report.readinessTotal : '—'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-surface-800/40 p-2 sm:p-3">
            <dt className="text-xs text-surface-400">{label}</dt>
            <dd className="font-semibold text-sm sm:text-lg mt-1 text-white break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <section className="space-y-3">
        <h3 className="section-title">Trouble codes <span className="text-surface-400">· {codes.size}</span></h3>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-surface-400">
          {groups.map(k => <span key={k}>{codeGroups[k]} · {report.unavailable?.includes(k) ? 'Unavailable' : report[k].length}</span>)}
        </div>
        {!codes.size && <p className="text-sm text-surface-300">No codes recorded in the available lists.</p>}
        {Array.from(codes, ([code, labels]) => (
          <div key={code} className="rounded-xl bg-surface-800/40 p-3 space-y-2 break-inside-avoid">
            <div className="flex gap-2 items-center flex-wrap">
              <strong className="font-mono text-white">{code}</strong>
              {labels.map(label => <span key={label} className={cn('badge', label === 'Pending' ? 'badge-info' : 'badge-warning')}>{label}</span>)}
            </div>
            <p className="text-sm text-surface-300">{describeCode(code, report.make)}</p>
          </div>
        ))}
      </section>

      <section className="border-t border-surface-700/50 pt-4 space-y-3">
        <h3 className="section-title flex items-center gap-2"><GitCompareArrows size={17} className="text-brand-400" /> Compare scans</h3>
        {diff ? (
          <>
            <label className="block text-xs text-surface-400 print:hidden">
              Compare with an earlier scan
              <select className="select-field w-full text-sm mt-1 appearance-auto" value={baseline.id} onChange={e => setChoice(e.target.value)}>
                {earlier.map(r => <option key={r.id} value={r.id}>{new Date(r.timestamp).toLocaleString()} · {codesIn(r).size} codes</option>)}
              </select>
            </label>
            <p className="hidden print:block">Compared with {new Date(baseline.timestamp).toLocaleString()}</p>
            {baseline.source === 'profile' && <p className="text-warning text-xs">The earlier VIN came from the active profile.</p>}
            <p className="text-surface-400 text-xs">Lists read in both scans · {diff.shared.map(k => codeGroups[k]).join(', ')}</p>
            {!diff.changes.length && <p className="text-sm text-surface-300">Neither scan recorded codes in those lists.</p>}
            {diff.changes.map(({ code, from, to, change }) => (
              <div key={code} className="flex items-center flex-wrap gap-2 text-sm break-inside-avoid">
                <span className="font-mono font-semibold text-white">{code}</span>
                <span className={cn('text-xs font-medium', change === 'New' ? 'text-warning' : 'text-brand-400')}>{change}</span>
                <span className="text-xs text-surface-300 ml-auto">{from || '—'} → {to || '—'}</span>
              </div>
            ))}
            <p className="text-xs text-surface-400">A code disappearing does not establish that the fault was repaired.</p>
          </>
        ) : <p className="text-sm text-surface-400">{report.source === 'unidentified'
          ? 'No vehicle ID. Select a matching profile before the next scan.'
          : 'No earlier scan for this vehicle with comparable code lists.'}</p>}
      </section>

      <div className="grid sm:grid-cols-2 gap-5 border-t border-surface-700/50 pt-4">
        <section className="space-y-2">
          <h3 className="section-title">Readiness</h3>
          {!report.readinessTotal && <p className="text-surface-400 text-sm">Unavailable</p>}
          {report.readinessMonitors.filter(m => m.available).map(m => (
            <div key={m.name} className="flex justify-between gap-2 text-xs text-surface-300 break-inside-avoid">
              <span>{m.name}</span><span className={m.complete ? 'text-success' : 'text-warning'}>{m.complete ? 'Ready' : 'Incomplete'}</span>
            </div>
          ))}
        </section>
        <section className="space-y-2">
          <h3 className="section-title">Sensor snapshot</h3>
          {!readings.length && <p className="text-surface-400 text-sm">Unavailable</p>}
          {readings.map(key => (
            <div key={key} className="flex justify-between gap-2 text-xs text-surface-300 break-inside-avoid">
              <span>{sensors[key][1]}</span>
              <span className="font-mono">{Number(report.sensorData[key]?.toFixed(2))} {sensors[key][2]}</span>
            </div>
          ))}
        </section>
      </div>
      <p className="text-xs text-surface-400">The scan score estimates code and readiness status. It cannot certify vehicle safety.</p>
    </article>
  );
}
