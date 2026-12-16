import { describe, it, expect, vi } from 'vitest';
import { DiagnosticAI } from './diagnostic-ai';

describe('DiagnosticAI.runExpertAnalysis', () => {
  it('returns analysis for stored DTCs', () => {
    const result = DiagnosticAI.runExpertAnalysis({
      storedDtcs: ['P0300'],
      pendingDtcs: [],
      permanentDtcs: [],
      vehicle: { make: 'Toyota', model: 'Camry', year: 2018, fuelType: 'gasoline' },
    });

    expect(result.rootCauses.length).toBeGreaterThan(0);
    expect(result.repairPlan.length).toBeGreaterThan(0);
    expect(result.proFeatures.length).toBeGreaterThan(3);
    expect(result.aiMode).toBe('expert');
  });

  it('detects EV powertrain', () => {
    const result = DiagnosticAI.runExpertAnalysis({
      storedDtcs: [],
      pendingDtcs: [],
      permanentDtcs: [],
      vehicle: { make: 'Tesla', model: 'Model 3', year: 2022, fuelType: 'electric' },
      evReadings: { '0C': 45, '0D': 28, '0A': 380 },
    });

    expect(result.powertrain).toBe('electric');
    expect(result.evInsights).toBeDefined();
  });
});

it('excludes the VIN from the optional cloud prompt while retaining code coverage', async () => {
  const vin = '1ABCDEF23GH456789';
  const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({
    enableCloudAI: true, apiKey: 'fixture-only', apiBaseUrl: 'https://example.invalid/v1',
  }) });
  try {
    const result = await DiagnosticAI.analyze({
      vehicle: { vin, make: 'Nissan', model: 'Altima', year: 2002 },
      storedDtcs: ['P0133'], pendingDtcs: ['P0133'], permanentDtcs: [], unavailableLists: ['Permanent'],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = fetchMock.mock.calls[0][1].body;
    expect(body).not.toContain(vin);
    expect(body).toContain('Nissan');
    expect(body).toContain('Permanent');
    expect(result.aiMode).toBe('expert');
    expect(result.summary).toContain('1 code');
  } finally {
    vi.unstubAllGlobals();
  }
});
