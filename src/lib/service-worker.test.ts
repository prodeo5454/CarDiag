import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function worker() {
  const events = new Map<string, (event: unknown) => void>();
  const addAll = vi.fn(async (_paths: string[]) => {});
  const skipWaiting = vi.fn();
  const cache = {
    addAll,
    match: async (path: string) => ({
      text: async () => [
        '<link rel="stylesheet" href="/_next/static/css/shared-abc.css">',
        '<script src="/_next/static/chunks/main-abc.js"></script>',
        '<script src="https://example.com/external.js"></script>',
        path === '/reports' ? '<script src="/_next/static/chunks/app/reports/page-123.js"></script>' : '',
      ].join(''),
    }),
  };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    URL,
    caches: { open: async () => cache },
    self: {
      location: { origin: 'https://cardiag.test' },
      addEventListener: (type: string, listener: (event: unknown) => void) => events.set(type, listener),
      skipWaiting,
    },
  });
  return { events, addAll, skipWaiting };
}

describe('offline application', () => {
  it('caches shared assets once and includes the Reports bundle on first install', async () => {
    const { events, addAll, skipWaiting } = worker();
    const waitUntil = vi.fn();
    events.get('install')!({ waitUntil });
    await waitUntil.mock.calls[0][0];
    expect(addAll.mock.calls[0][0]).toContain('/reports');
    expect(addAll.mock.calls[1][0]).toEqual([
      '/_next/static/css/shared-abc.css', '/_next/static/chunks/main-abc.js',
      '/_next/static/chunks/app/reports/page-123.js',
    ]);
    expect(skipWaiting).toHaveBeenCalledOnce();
  });

  it('leaves authenticated and third-party POST requests out of background sync', () => {
    const { events } = worker();
    const respondWith = vi.fn();
    for (const request of [
      new Request('https://cardiag.test/api', { method: 'POST', headers: { Authorization: 'test' } }),
      new Request('https://example.com/api', { method: 'POST' }),
    ]) {
      events.get('fetch')!({ request, respondWith });
    }
    expect(respondWith).not.toHaveBeenCalled();
  });
});
