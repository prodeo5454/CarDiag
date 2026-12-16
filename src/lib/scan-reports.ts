import type { OBDConnectionManager } from './obd/connection';
import type { Monitor } from './obd/monitor-status';
import type { Vehicle } from './vehicle-manager';
import { generateId } from './utils';

export const REPORTS_KEY = 'cardiag-scan-reports';
export const codeGroups = {
  codesStored: 'Stored',
  codesPending: 'Pending',
  codesPermanent: 'Permanent',
} as const;
export type CodeGroup = keyof typeof codeGroups;
export const groups = Object.keys(codeGroups) as CodeGroup[];
export const sensors = {
  coolantTemp: ['05', 'Coolant', '°C'],
  rpm: ['0C', 'Engine speed', 'rpm'],
  speed: ['0D', 'Vehicle speed', 'km/h'],
  fuelLevel: ['2F', 'Fuel level', '%'],
  batteryVoltage: ['42', 'Module voltage', 'V'],
} as const;
type Sensor = keyof typeof sensors;
export const sensorKeys = Object.keys(sensors) as Sensor[];

type Identity = {
  vehicle: string;
  vehicleId?: string;
  make?: string;
  vin: string;
  source?: 'ecu' | 'profile' | 'unidentified';
};

export type ScanReport = Identity & Record<CodeGroup, string[]> & {
  id: string;
  timestamp: number;
  protocol: string;
  // Legacy reports lack read status. Preserve them without assuming complete coverage.
  unavailable?: CodeGroup[];
  healthScore: number | null;
  milOn?: boolean | null;
  readinessComplete: number;
  readinessTotal: number;
  readinessMonitors: Monitor[];
  sensorData: Partial<Record<Sensor, number>>;
};

export function validVin(value?: string | null) {
  const vin = value?.trim().toUpperCase();
  return vin && /^[A-HJ-NPR-Z0-9]{17}$/.test(vin) && !/^(.)\1+$/.test(vin) ? vin : undefined;
}

export function scanIdentity(vin: string | null, vehicles: Vehicle[], active: Vehicle | null): Identity {
  const ecuVin = validVin(vin);
  const profile = ecuVin ? vehicles.find(v => validVin(v.vin) === ecuVin) : active;
  return {
    vehicle: profile?.name || (ecuVin ? 'Vehicle from ECU' : 'Unidentified vehicle'),
    vehicleId: profile?.id,
    make: profile?.make,
    vin: ecuVin ?? validVin(profile?.vin) ?? 'Unknown',
    source: ecuVin ? 'ecu' : profile ? 'profile' : 'unidentified',
  };
}

export function sameVehicle(a: Pick<Identity, 'vehicleId' | 'vin'>, b: Pick<Identity, 'vehicleId' | 'vin'>) {
  const first = validVin(a.vin);
  const second = validVin(b.vin);
  if (first && second) return first === second;
  return !!a.vehicleId && a.vehicleId === b.vehicleId;
}

type Reader = Pick<OBDConnectionManager,
  'readDTCs' | 'readPendingDTCs' | 'readPermanentDTCs' | 'getSessionId' | 'isConnected' |
  'readMonitorStatus' | 'getSupportedPIDDefinitions' | 'readPIDValue' | 'getState'>;

export async function captureScan(reader: Reader, vehicles: Vehicle[], active: Vehicle | null): Promise<ScanReport> {
  const session = reader.getSessionId();
  const checkSession = () => {
    if (!reader.isConnected() || reader.getSessionId() !== session) {
      throw new Error('Connection changed during the scan. Reconnect and scan again.');
    }
  };
  checkSession();
  const { vin, protocol } = reader.getState();
  const identity = scanIdentity(vin, vehicles, active);
  const unavailable: CodeGroup[] = [];
  async function read(group: CodeGroup, command: () => Promise<string[]>) {
    checkSession();
    try {
      return await command();
    } catch {
      unavailable.push(group);
      return [];
    }
  }
  // Keep one request in flight on the adapter. A failed service is unknown, never a zero.
  const codesStored = await read('codesStored', () => reader.readDTCs());
  const codesPending = await read('codesPending', () => reader.readPendingDTCs());
  const codesPermanent = await read('codesPermanent', () => reader.readPermanentDTCs());
  checkSession();
  if (unavailable.length === groups.length) throw new Error('No code lists could be read. Check the connection and retry.');

  const status = await reader.readMonitorStatus().catch(() => null);
  const readinessMonitors = status?.monitors ?? [];
  const available = readinessMonitors.filter(m => m.available);
  const readinessComplete = available.filter(m => m.complete).length;
  const sensorData: ScanReport['sensorData'] = {};
  const supported = reader.getSupportedPIDDefinitions();
  for (const key of sensorKeys) {
    const pid = supported.find(p => p.mode === '01' && p.pid === sensors[key][0]);
    if (!pid) continue;
    checkSession();
    const reading = await reader.readPIDValue(pid);
    if (reading && Number.isFinite(reading.value)) sensorData[key] = reading.value;
  }
  checkSession();

  // Keep the score a rough summary of observed codes and monitors only.
  const penalty = codesStored.length * 10 + codesPending.length * 3 + codesPermanent.length * 15
    + (available.length - readinessComplete) * 2 + (status?.milOn ? 15 : 0);
  return {
    ...identity, id: generateId(), timestamp: Date.now(), protocol: protocol || 'Unknown',
    codesStored, codesPending, codesPermanent, unavailable,
    healthScore: unavailable.length || !available.length ? null : Math.max(0, 100 - penalty),
    milOn: status?.milOn ?? null, readinessComplete, readinessTotal: available.length,
    readinessMonitors, sensorData,
  };
}

export function codesIn(report: ScanReport, include = groups) {
  const result = new Map<string, string[]>();
  for (const key of include) {
    for (const code of report[key]) {
      const labels = result.get(code) ?? [];
      if (!labels.includes(codeGroups[key])) labels.push(codeGroups[key]);
      result.set(code, labels);
    }
  }
  return result;
}

export function compareScans(before: ScanReport, after: ScanReport) {
  if (!sameVehicle(before, after) || !before.unavailable || !after.unavailable
    || before.timestamp >= after.timestamp) return null;
  const shared = groups.filter(key => !before.unavailable?.includes(key) && !after.unavailable?.includes(key));
  if (!shared.length) return null;

  const previous = codesIn(before, shared);
  const current = codesIn(after, shared);
  const codes = new Set([...Array.from(previous.keys()), ...Array.from(current.keys())]);
  const changes = Array.from(codes).sort().map(code => {
    const from = previous.get(code)?.join(', ');
    const to = current.get(code)?.join(', ');
    const change = !from ? 'New' : !to ? 'No longer seen' : from === to ? 'Unchanged' : 'Status changed';
    return { code, from, to, change };
  });
  return { shared, changes };
}

export function isReport(value: unknown): value is ScanReport {
  if (!value || typeof value !== 'object') return false;
  const r = value as ScanReport;
  return typeof r.id === 'string' && !!r.id && typeof r.vehicle === 'string' && typeof r.vin === 'string'
    && typeof r.protocol === 'string' && typeof r.timestamp === 'number' && Number.isFinite(new Date(r.timestamp).getTime())
    && (r.vehicleId === undefined || typeof r.vehicleId === 'string')
    && (r.make === undefined || typeof r.make === 'string')
    && (r.healthScore === null || Number.isFinite(r.healthScore))
    && (r.milOn == null || typeof r.milOn === 'boolean')
    && Number.isFinite(r.readinessTotal) && Number.isFinite(r.readinessComplete)
    && groups.every(key => Array.isArray(r[key]) && r[key].every(c => typeof c === 'string' && /^[PCBU][0-3][0-9A-F]{3}$/.test(c)))
    && (r.unavailable === undefined || (Array.isArray(r.unavailable) && r.unavailable.every(k => groups.includes(k) && !r[k].length)))
    && !!r.sensorData && typeof r.sensorData === 'object' && Object.values(r.sensorData).every(Number.isFinite)
    && Array.isArray(r.readinessMonitors) && r.readinessMonitors.every(m => m && typeof m.name === 'string'
      && typeof m.available === 'boolean' && typeof m.complete === 'boolean');
}

type ReportStorage = Pick<Storage, 'getItem' | 'setItem'>;

function readHistory(storage: ReportStorage) {
  const data: unknown = JSON.parse(storage.getItem(REPORTS_KEY) ?? '[]');
  if (!Array.isArray(data)) throw new Error('Invalid report history');
  return data as unknown[];
}

export function loadReports(storage: ReportStorage = localStorage) {
  const data = readHistory(storage);
  const reports = data.filter(isReport).sort((a, b) => b.timestamp - a.timestamp);
  return { reports, skipped: data.length - reports.length };
}

// Keep a failed write available for export until the exact scan appears in storage.
export function pendingReport(history: ScanReport[], latest?: ScanReport) {
  if (!latest) return undefined;
  const stored = history.find(r => r.id === latest.id);
  return stored && JSON.stringify(stored) === JSON.stringify(latest) ? undefined : latest;
}

export function saveReport(report: ScanReport, storage: ReportStorage = localStorage) {
  // Re-read at save time so a stale page cannot replace newer entries. Preserve unrecognized data.
  const data = readHistory(storage);
  const existing = data.find(item => isReport(item) && item.id === report.id);
  if (existing) {
    if (JSON.stringify(existing) !== JSON.stringify(report)) throw new Error('Conflicting report identifier');
    return;
  }
  if (!isReport(report)) throw new Error('Invalid scan report');
  storage.setItem(REPORTS_KEY, JSON.stringify([report, ...data]));
}

// Diagnostics downloads use an ISO timestamp and retain the original list names.
// Only the older, minimal format lacks an ID. Never upgrade its trust level.
function singleDownload(value: Record<string, unknown>): unknown {
  const { stored, pending, permanent, ...snapshot } = value;
  if (typeof snapshot.timestamp !== 'string') return null;
  const timestamp = Date.parse(snapshot.timestamp);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== snapshot.timestamp) return null;
  const lists = { codesStored: stored, codesPending: pending, codesPermanent: permanent };

  if ('id' in snapshot) {
    if (groups.some(k => JSON.stringify(snapshot[k]) !== JSON.stringify(lists[k]))) return null;
    return { ...snapshot, timestamp };
  }
  if (Object.keys(snapshot).some(k => k !== 'vin' && k !== 'timestamp')) return null;
  if (snapshot.vin != null && typeof snapshot.vin !== 'string') return null;
  return {
    ...lists, id: 'legacy-' + timestamp, timestamp,
    vehicle: 'Legacy scan', vin: validVin(snapshot.vin) ?? 'Unknown', protocol: 'Unknown',
    healthScore: null, readinessComplete: 0, readinessTotal: 0, readinessMonitors: [], sensorData: {},
  };
}

/** Import only scan history. Validate the entire file before making a single storage write. */
export function importReports(value: unknown, storage: ReportStorage = localStorage) {
  if (!value || typeof value !== 'object') throw new Error('Choose a CarDiag report backup.');
  const payload = value as Record<string, unknown>;
  const items = 'reports' in payload || 'diagnosticReports' in payload
    ? payload.reports ?? payload.diagnosticReports
    : [singleDownload(payload)];
  if (!Array.isArray(items) || !items.length || !items.every(isReport)) {
    throw new Error('Missing or invalid reports. No changes made.');
  }
  const existing = readHistory(storage);
  const byId = new Map(existing.filter(isReport).map(item => [item.id, item]));
  const added: ScanReport[] = [];
  for (const item of items) {
    const previous = byId.get(item.id);
    if (previous) {
      if (JSON.stringify(previous) !== JSON.stringify(item)) throw new Error('Conflicting scan ID. No changes made.');
      continue;
    }
    added.push(item);
    byId.set(item.id, item);
  }
  if (added.length) storage.setItem(REPORTS_KEY, JSON.stringify([...added, ...existing]));
  return { added: added.length, duplicates: items.length - added.length };
}
