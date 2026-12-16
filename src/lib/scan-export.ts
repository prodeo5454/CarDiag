import { APP_VERSION } from './app-info';
import { searchDTCByCode } from './dtc-database';
import { codeGroups, compareScans, groups, sensorKeys, sensors, type ScanReport } from './scan-reports';

export function describeCode(code: string, make?: string) {
  return searchDTCByCode(code, make)?.description || 'Definition unavailable';
}

export function reportText(report: ScanReport, baseline?: ScanReport) {
  const diff = baseline && compareScans(baseline, report);
  const lines = [
    'CarDiag • Diagnostic report', new Date(report.timestamp).toLocaleString(),
    report.vehicle, report.vin, report.protocol,
    report.source === 'profile' ? 'Profile selected manually. ECU VIN unavailable.' : '',
    report.unavailable ? '' : 'Legacy scan. Code accuracy and coverage unverified.',
    'Estimated scan score  ' + (report.healthScore == null ? 'Unavailable' : report.healthScore + '/100'),
    'Check engine light  ' + (report.milOn == null ? 'Unavailable' : report.milOn ? 'On' : 'Off'),
  ];
  for (const key of groups) {
    lines.push('', codeGroups[key] + ' codes');
    if (report.unavailable?.includes(key)) lines.push('Unavailable');
    else if (!report[key].length) lines.push('None recorded');
    else report[key].forEach(code => lines.push(code + '  ' + describeCode(code, report.make)));
  }
  if (baseline && diff) {
    lines.push('', 'Compared with ' + new Date(baseline.timestamp).toLocaleString(),
      'Shared lists  ' + diff.shared.map(k => codeGroups[k]).join(', '));
    if (baseline.source === 'profile') lines.push('Earlier VIN from active profile only.');
    diff.changes.forEach(c => lines.push([c.code, c.change, (c.from || '—') + ' → ' + (c.to || '—')].join('  ')));
    lines.push('A code disappearing does not establish that the fault was repaired.');
  }
  lines.push('', 'Readiness');
  if (!report.readinessTotal) lines.push('Unavailable');
  report.readinessMonitors.filter(m => m.available).forEach(m => lines.push(m.name + '  ' + (m.complete ? 'Ready' : 'Incomplete')));
  lines.push('', 'Sensor snapshot');
  if (!sensorKeys.some(k => report.sensorData[k] != null)) lines.push('Unavailable');
  for (const key of sensorKeys) {
    const value = report.sensorData[key];
    if (value != null) lines.push(sensors[key][1] + '  ' + Number(value.toFixed(2)) + ' ' + sensors[key][2]);
  }
  return [...lines, '', 'CarDiag v' + APP_VERSION].join('\n');
}

export function downloadReport(contents: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
