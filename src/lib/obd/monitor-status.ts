export type Monitor = { name: string; available: boolean; complete: boolean };

export function decodeMonitorStatus(bytes: number[]) {
  if (bytes.length !== 4) throw new Error('Invalid monitor status');
  const [status, continuous, supported, incomplete] = bytes;
  const monitors: Monitor[] = ['Misfire', 'Fuel System', 'Components'].map((name, bit) => ({
    name,
    available: !!(continuous & (1 << bit)),
    complete: !(continuous & (1 << (bit + 4))),
  }));
  const names = continuous & 8
    ? ['NMHC Catalyst', 'NOx Treatment', '', 'Boost Pressure', '', 'Exhaust Gas Sensor', 'PM Filter', 'EGR / VVT']
    : ['Catalyst', 'Heated Catalyst', 'Evaporative System', 'Secondary Air', 'A/C Refrigerant', 'Oxygen Sensor', 'Oxygen Sensor Heater', 'EGR / VVT'];
  names.forEach((name, bit) => {
    if (name) monitors.push({
      name,
      available: !!(supported & (1 << bit)),
      complete: !(incomplete & (1 << bit)),
    });
  });
  return { milOn: !!(status & 0x80), monitors };
}

/** A monitor is ready only if every responding ECU that supports it has completed it. */
export function combineMonitorStatus(replies: number[][]) {
  if (!replies.length) throw new Error('No monitor status');
  const monitors = new Map<string, Monitor>();
  let milOn = false;
  for (const reply of replies) {
    const status = decodeMonitorStatus(reply);
    milOn = milOn || status.milOn;
    for (const monitor of status.monitors) {
      const previous = monitors.get(monitor.name);
      if (!previous || !previous.available) monitors.set(monitor.name, monitor);
      else if (monitor.available && !monitor.complete) previous.complete = false;
    }
  }
  return { milOn, monitors: Array.from(monitors.values()) };
}
