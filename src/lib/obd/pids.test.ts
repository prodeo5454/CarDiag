import { describe, it, expect } from 'vitest';
import { parseDTCCodes, parseSupportedPIDs } from './pids';
import { parseELMResponse, parseVIN } from './elm327';

describe('ELM327 response decoding', () => {
  it('preserves digits in legacy codes and ignores zero pairs', () => {
    expect(parseDTCCodes('43 01 33 04 20 00 00')).toEqual(['P0133', 'P0420']);
    expect(parseDTCCodes('48 6B 10 43 01 33 00 00 00 00 3A')).toEqual(['P0133']);
    expect(parseDTCCodes('43 00 00 00 00 00 00')).toEqual([]);
  });

  it('preserves carriage-return boundaries and deduplicates multiple ECUs', () => {
    const reply = parseELMResponse('03\r7E80643020301412300\r7E80443010301AAAAAA\r>');
    expect(reply.split('\n')).toHaveLength(3);
    expect(parseDTCCodes(reply, '03')).toEqual(['P0301', 'C0123']);
  });

  it('understands pending and permanent replies, counts and 29-bit CAN', () => {
    expect(parseDTCCodes('47 02 81 34 C1 00')).toEqual(['B0134', 'U0100']);
    expect(parseDTCCodes('18 DA F1 10 04 4A 01 04 30 AA AA AA')).toEqual(['P0430']);
    expect(parseDTCCodes('7E8 02 4A 00 00 00 00 00 00')).toEqual([]);
  });

  it('assembles interleaved ISO-TP messages by ECU, excluding padding', () => {
    const reply = '7E8 10 0A 43 04 04 20 01 33\r7E9 02 43 00\r7E8 21 03 01 C1 00 AA AA AA';
    expect(parseDTCCodes(reply)).toEqual(['P0420', 'P0133', 'P0301', 'U0100']);
    expect(parseDTCCodes('00A\r0: 43 04 04 20 01 33\r1: 03 01 C1 00')).toEqual(parseDTCCodes(reply));
  });

  it.each(['NO DATA', '7F 03 11', '7E8 04 43 01 01', '43 02 01 33', '43 01 G3', '43', '43 01 00 00',
    '7E8100A430404200133', '7E8100A430404200133\n7E8220301C100', '43 00\r7E9 03 7F 03 22'])(
    'does not interpret an unreadable reply as a clean scan (%s)', reply => {
      expect(() => parseDTCCodes(reply)).toThrow();
    });

  it('unions PID bitmaps without counting the response marker, PID or header', () => {
    expect(parseSupportedPIDs('7E80641008000000100\r7E90641004100000000', 1)).toEqual(['01','02','08','20']);
    expect(parseSupportedPIDs('41 20 00 00 00 04', 0x21)).toEqual(['3E']);
    expect(parseSupportedPIDs('41 20 FF FF FF FF', 1)).toEqual([]);
  });

  it('uses only validated VIN payloads and rejects conflicting module replies', () => {
    const vin = '1ABCDEF23GH456789';
    const payload = Buffer.from(vin).toString('hex');
    const reply = '7E81014490201' + payload.slice(0,6) + '\r7E821' + payload.slice(6,20) + '\r7E822' + payload.slice(20);
    expect(parseVIN(reply)).toBe(vin);
    expect(parseVIN('49 02 01 ' + payload)).toBe(vin);
    expect(parseVIN('490201' + payload + '\r490201' + payload.slice(0,-2) + '30')).toBeNull();
    expect(parseVIN('NO DATA')).toBeNull();
  });
});
