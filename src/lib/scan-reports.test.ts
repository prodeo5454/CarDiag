import { describe, it, expect, vi, afterEach } from 'vitest';
import { OBDConnectionManager } from './obd/connection';
import { STANDARD_PIDS } from './obd/pids';
import { decodeMonitorStatus } from './obd/monitor-status';
import { Analytics } from './analytics';
import { VehicleManager, type Vehicle } from './vehicle-manager';
import {
  captureScan, codesIn, compareScans, importReports, loadReports, pendingReport, REPORTS_KEY, saveReport, scanIdentity,
  type ScanReport,
} from './scan-reports';
import { reportText } from './scan-export';

const vin = '1ABCDEF23GH456789';
const secondVin = '2ABCDEF23GH456780';
const vehicle = { id: 'a', vin, name: 'First car', make: 'Nissan', year: 2002, currentMileage: 100 } as Vehicle;
const other = { ...vehicle, id: 'b', vin: secondVin, name: 'Second car', make: 'Honda' };
const replies: Record<string, string> = {
  '03': '7E80443010133000000',
  '07': '7E80447010301000000',
  '0A': '7E8044A010420000000',
  '0101': '7E80641018107010100',
  '010D': '7E803410D0000000000',
};

function adapter(overrides: Record<string, string> = {}) {
  const manager = new OBDConnectionManager();
  const state = manager.getState();
  vi.spyOn(manager, 'isConnected').mockReturnValue(true);
  vi.spyOn(manager, 'getState').mockReturnValue({ ...state, vin, status: 'connected' });
  vi.spyOn(manager, 'getSupportedPIDDefinitions').mockReturnValue(STANDARD_PIDS.filter(p => p.pid === '0D'));
  vi.spyOn(manager, 'sendCommand').mockImplementation(async cmd => overrides[cmd] ?? replies[cmd] ?? 'NO DATA');
  return manager;
}

function storageStub() {
  const state = new Map<string, string>();
  return {
    getItem: (k: string) => state.get(k) ?? null,
    setItem: (k: string, v: string) => { state.set(k, v); },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('vehicle identification and scan capture', () => {
  it('uses the responding vehicle over an unrelated active profile, retaining a zero reading', async () => {
    const result = await captureScan(adapter(), [vehicle, other], other);
    expect(result).toMatchObject({
      vehicleId: 'a', vehicle: 'First car', source: 'ecu', vin, make: 'Nissan',
      codesStored: ['P0133'], codesPending: ['P0301'], codesPermanent: ['P0420'],
      milOn: true, readinessComplete: 3, readinessTotal: 4, sensorData: { speed: 0 }, unavailable: [],
    });
    expect(reportText(result)).toContain('Permanent codes\nP0420');
    expect(reportText(result)).toContain('0 km/h');
  });

  it('distinguishes profile-only, unknown and unregistered vehicles', () => {
    expect(scanIdentity(null, [vehicle], vehicle)).toMatchObject({ source: 'profile', vehicleId: 'a' });
    expect(scanIdentity(null, [], null).source).toBe('unidentified');
    expect(scanIdentity(vin, [other], other)).toMatchObject({ source: 'ecu', vin, vehicleId: undefined, make: undefined });
  });

  it('does not convert a missing service or monitor reply into a perfect score', async () => {
    const result = await captureScan(adapter({ '03': '43 00', '07': '47 00', '0A': 'NO DATA', '0101': '7F 01 11' }), [], null);
    expect(result).toMatchObject({ unavailable: ['codesPermanent'], healthScore: null, milOn: null });
    expect(reportText(result)).toContain('Permanent codes\nUnavailable');
  });

  it('rejects an all-failed scan and a session change mid-scan', async () => {
    await expect(captureScan(adapter({ '03': 'NO DATA', '07': '43 00', '0A': '4A 01' }), [], null)).rejects.toThrow(/No code lists/);
    const reader = adapter();
    vi.spyOn(reader, 'getSessionId').mockReturnValueOnce(1).mockReturnValueOnce(1).mockReturnValueOnce(1).mockReturnValue(2);
    await expect(captureScan(reader, [], null)).rejects.toThrow(/Connection changed/);
    expect(reader.sendCommand).toHaveBeenCalledTimes(1);
  });

  it('combines the engine light and readiness from all responding modules', async () => {
    const manager = adapter({ '0101': '7E80641010007010000\r7E90641018107010100' });
    const result = await captureScan(manager, [], null);
    expect(result).toMatchObject({ milOn: true, readinessComplete: 3, readinessTotal: 4 });
    expect(result.readinessMonitors.filter(m => m.name === 'Catalyst')).toEqual([
      { name: 'Catalyst', available: true, complete: false },
    ]);
  });

  it('rejects unrelated PIDs, recognizes compression ignition and checks every clear acknowledgement', async () => {
    expect(decodeMonitorStatus([0, 8, 64, 64]).monitors).toContainEqual({ name: 'PM Filter', available: true, complete: false });
    await expect(adapter({ '010D': '410C1234' }).readPID('01','0D')).rejects.toThrow();
    for (const reply of ['OK', 'NO DATA', '7E8037F0422', '44\r7F0422', '7E80143']) {
      expect(await adapter({ '04': reply }).clearDTCs()).toBe(false);
    }
    expect(await adapter({ '04': '7E80144000000000000' }).clearDTCs()).toBe(true);
  });
});

describe('scan history', () => {
  it('compares distinct codes by status and only across shared lists', async () => {
    const before = await captureScan(adapter(), [vehicle], vehicle);
    const after: ScanReport = { ...before, timestamp: before.timestamp + 1, codesStored: ['P0301', 'P0171'],
      codesPending: ['P0301'], codesPermanent: [], unavailable: ['codesPermanent'] };
    expect(codesIn(after).size).toBe(2);
    const result = compareScans(before, after);
    expect(result?.changes.map(item => [item.code, item.change])).toEqual([
      ['P0133', 'No longer seen'], ['P0171', 'New'], ['P0301', 'Status changed'],
    ]);
    expect(reportText(after, before)).toContain('Pending → Stored, Pending');
    expect(compareScans(before, { ...after, vin: secondVin })).toBeNull();
    expect(compareScans({ ...before, unavailable: undefined }, after)).toBeNull();
    expect(compareScans(after, before)).toBeNull();
    const unknown = { vin: 'Unknown', vehicleId: undefined };
    expect(compareScans({ ...before, ...unknown }, { ...after, ...unknown })).toBeNull();
  });

  it('keeps old records intact, ignores duplicate saves and does not overwrite corrupt history', async () => {
    const storage = storageStub();
    const r = await captureScan(adapter(), [], null);
    const old = { ...r, id: 'older', timestamp: r.timestamp - 1, unavailable: undefined, source: undefined };
    storage.setItem(REPORTS_KEY, JSON.stringify([old, null]));
    saveReport(r, storage);
    saveReport(r, storage);
    expect(loadReports(storage).reports.map(item => item.id)).toEqual([r.id, 'older']);
    expect(loadReports(storage).skipped).toBe(1);
    expect(JSON.parse(storage.getItem(REPORTS_KEY)!)).toContain(null);
    storage.setItem(REPORTS_KEY, '{broken');
    expect(() => saveReport(r, storage)).toThrow();
    expect(storage.getItem(REPORTS_KEY)).toBe('{broken');
    vi.spyOn(storage, 'setItem').mockImplementation(() => { throw new Error('Quota'); });
    vi.spyOn(storage, 'getItem').mockReturnValue(null);
    expect(() => saveReport(r, storage)).toThrow('Quota');
  });

  it('imports report backups atomically, skipping duplicates without restoring unrelated data', async () => {
    const storage = storageStub();
    const scan = await captureScan(adapter(), [], null);
    expect(importReports({ reports: [scan, scan], maintenanceHistory: [1] }, storage)).toEqual({ added: 1, duplicates: 1 });
    expect(importReports({ diagnosticReports: [scan] }, storage).added).toBe(0);
    expect(storage.getItem('cardiag-maintenance-history')).toBeNull();
    const another = { ...scan, id: 'new' };
    expect(() => importReports({ reports: [another, { ...scan, vin: secondVin }] }, storage)).toThrow(/Conflicting/);
    expect(() => importReports({ reports: [another, { ...scan, codesPending: [123] }] }, storage)).toThrow(/invalid/);
    expect(loadReports(storage).reports).toEqual([scan]);
  });

  it('retains a scan after a failed save until its full contents have been restored', async () => {
    const scan = await captureScan(adapter(), [vehicle], vehicle);
    const storage = storageStub();
    const earlier = { ...scan, id: 'older', timestamp: scan.timestamp - 1 };
    saveReport(earlier, storage);
    const { reports } = loadReports(storage);
    expect(pendingReport([], scan)).toBe(scan);
    expect(pendingReport(reports, scan)).toBe(scan);
    expect(pendingReport([{ ...scan, vin: secondVin }], scan)).toBe(scan);
    const backup = JSON.stringify({ reports: [scan, ...reports] });
    expect(importReports(JSON.parse(backup), storage)).toEqual({ added: 1, duplicates: 1 });
    expect(pendingReport(loadReports(storage).reports, scan)).toBeUndefined();
  });

  it('recovers a single Diagnostics download and recognizes a later history backup as a duplicate', async () => {
    const storage = storageStub();
    const scan = await captureScan(adapter({ '0A': 'NO DATA' }), [vehicle], vehicle);
    const download = {
      ...scan, timestamp: new Date(scan.timestamp).toISOString(),
      stored: scan.codesStored, pending: scan.codesPending, permanent: scan.codesPermanent,
    };
    expect(importReports(JSON.parse(JSON.stringify(download)), storage).added).toBe(1);
    expect(loadReports(storage).reports).toEqual([scan]);
    expect(importReports({ reports: [scan] }, storage).duplicates).toBe(1);
    expect(() => importReports({ ...download, stored: [] }, storage)).toThrow();
    expect(() => importReports({ ...download, timestamp: 'invalid' }, storage)).toThrow();
  });

  it('keeps old single-scan downloads unverified without inventing a vehicle or score', () => {
    const storage = storageStub();
    const legacy = { timestamp: '2025-05-01T09:00:00.000Z', vin: null, stored: ['P0133'], pending: [], permanent: [] };
    expect(importReports(legacy, storage).added).toBe(1);
    expect(importReports(legacy, storage).duplicates).toBe(1);
    const [report] = loadReports(storage).reports;
    expect(report).toMatchObject({ vin: 'Unknown', healthScore: null, codesStored: ['P0133'] });
    expect(report.unavailable).toBeUndefined();
    expect(() => importReports({ ...legacy, pending: [42] }, storage)).toThrow();
    expect(() => importReports({ ...legacy, permanent: undefined }, storage)).toThrow();
  });

  it('selects the right vehicle in Analytics and excludes absent scores', async () => {
    const storage = storageStub();
    vi.stubGlobal('window', { localStorage: storage });
    vi.stubGlobal('localStorage', storage);
    vi.spyOn(VehicleManager, 'getVehicle').mockReturnValue(vehicle);
    const scan = await captureScan(adapter(), [], null);
    saveReport(scan, storage);
    saveReport({ ...scan, id: 'unrelated', vin: secondVin, healthScore: 12 }, storage);
    saveReport({ ...scan, id: 'partial', healthScore: null, codesPending: [], unavailable: ['codesPending'] }, storage);
    expect(Analytics.generateAnalytics('a').healthTrends.scores.map(s => s.value)).toEqual([scan.healthScore]);
  });
});
