import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useOBD } from './obd/OBDContext';
import { VehicleManager } from './vehicle-manager';
import { captureScan, codesIn, saveReport, type ScanReport } from './scan-reports';

export function useScan() {
  const { manager, connectionState } = useOBD();
  const session = manager.getSessionId();
  const isConnected = connectionState.status === 'connected';
  const busy = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<{ report: ScanReport; saved: boolean; session: number } | null>(null);
  const [error, setError] = useState('');
  const reset = useCallback(() => {
    setResult(null);
    setError('');
  }, []);

  useEffect(() => { if (!isConnected) reset(); }, [isConnected, reset]);

  const start = useCallback(async (persist = true) => {
    if (busy.current || !manager.isConnected()) return;
    busy.current = true;
    setScanning(true);
    reset();
    try {
      const report = await captureScan(manager, VehicleManager.getVehicles(), VehicleManager.getActiveVehicle());
      let saved = false;
      if (persist) {
        try {
          saveReport(report);
          saved = true;
        } catch {
          toast.error('Could not save this scan. Export a copy before leaving.');
        }
        if (report.unavailable?.length) toast.warning('Partial scan. Some code lists are unavailable.');
        else toast.success(`Scan complete · ${codesIn(report).size} distinct codes`);
      }
      setResult({ report, session, saved });
      return report;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed. Check the adapter and retry.');
    } finally {
      busy.current = false;
      setScanning(false);
    }
  }, [manager, reset, session]);

  const current = isConnected && result?.session === session ? result : null;
  return { start, scanning, report: current?.report, saved: current?.saved, error, reset };
}
