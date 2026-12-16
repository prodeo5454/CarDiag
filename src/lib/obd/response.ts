/** Normalize ELM replies without joining separate ECUs or treating padding as data. */
interface Payload {
  address: string;
  data: string;
  can: boolean;
}

type PartialMessage = { size: number; data: string; next: number };

function invalid(): never {
  throw new Error('Incomplete or invalid OBD response');
}

/** With headers on the ELM exposes ISO-TP frames, otherwise it may number rows itself. */
export function readPayloads(response: string, command?: string): Payload[] {
  const messages: Payload[] = [];
  const partial = new Map<string, PartialMessage>();
  const lines = response.toUpperCase().replace(/>/g, '').split(/[\r\n]+/);
  for (const raw of lines) {
    const line = raw.replace(/\s/g, '').replace(/^SEARCHING\.{3}/, '');
    if (!line || line === command) continue;

    if (/^[\dA-F]{3}$/.test(line)) {
      if (partial.has('')) invalid();
      partial.set('', { size: parseInt(line, 16) * 2, data: '', next: 0 });
      continue;
    }
    const numbered = line.match(/^([\dA-F]):([\dA-F]+)$/);
    if (numbered) {
      append('', parseInt(numbered[1], 16), numbered[2]);
      continue;
    }

    if (!/^[\dA-F]+$/.test(line)) invalid();
    // 11-bit CAN identifiers have three hex digits. OBD 29-bit replies start 18 DA F1.
    const width = line.length % 2 ? 3 : line.startsWith('18DAF1') ? 8 : 0;
    if (width) {
      const address = line.slice(0, width);
      const frame = line.slice(width);
      if (frame.length < 4 || frame.length > 16 || (width === 3 && parseInt(address, 16) > 0x7ff)) invalid();
      const pci = parseInt(frame.slice(0, 2), 16);
      if (pci < 0x10) {
        if (!pci || frame.length < 2 + pci * 2 || partial.has(address)) invalid();
        messages.push({ address, data: frame.slice(2, 2 + pci * 2), can: true });
      } else if (pci < 0x20) {
        const size = parseInt(frame.slice(1, 4), 16) * 2;
        if (size <= 14 || frame.length !== 16 || partial.has(address)) invalid();
        partial.set(address, { size, data: frame.slice(4), next: 1 });
      } else if (pci < 0x30) {
        append(address, pci & 0xf, frame.slice(2));
      } else invalid();
    } else if (/^(?:(?:41|48|68)6B|[89AB][\dA-F]F1)/.test(line) && line.length >= 10) {
      // J1850, ISO 9141 or KWP: three header bytes and one checksum byte.
      messages.push({ address: line.slice(0, 6), data: line.slice(6, -2), can: false });
    } else {
      messages.push({ address: '', data: line, can: false });
    }
  }
  if (partial.size || !messages.length) invalid();
  return messages;

  function append(address: string, index: number, chunk: string) {
    const current = partial.get(address);
    if (!current || current.next !== index || chunk.length % 2) invalid();
    current.next = (index + 1) & 0xf;
    current.data += chunk;
    if (current.data.length >= current.size) {
      messages.push({ address, data: current.data.slice(0, current.size), can: true });
      partial.delete(address);
    } else if (address && chunk.length !== 14) invalid();
  }
}
