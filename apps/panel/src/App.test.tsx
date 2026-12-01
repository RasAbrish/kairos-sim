import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
// The real replay export (zod-valid) and the design-time sample (has the A17 code deviation).
import designSample from '../../../blueprint/design/sample-snapshot.json';
import exported from '../public/snapshot.json';
import App from './App';

function serve(body: unknown) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(body), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('read-only status panel (R-DEL-02)', () => {
  it('R-DEL-02 renders mode, block reasons, cash/reservations, 1 / 100, held qty, stop ref and exit state', async () => {
    serve(exported);
    const { container } = render(<App />);

    expect(await screen.findByText('Mode: EXIT_ONLY')).toBeTruthy();
    expect(screen.getByText('Simulated')).toBeTruthy();
    expect(screen.getByText('1 / 100')).toBeTruthy();
    expect(screen.getByText('MODE_BLOCKS_BUY')).toBeTruthy();
    expect(screen.getByText('UNKNOWN_ORDER_ON_CONTRACT')).toBeTruthy();
    expect(screen.getAllByText('$496.68').length).toBe(2); // cash and free cash
    expect(screen.getByText('79.00¢')).toBeTruthy();
    expect(screen.getByText('SELL_UNKNOWN')).toBeTruthy();
    const positionRow = screen.getByText('KXA', { selector: 'td span' }).closest('tr');
    expect(positionRow?.textContent).toContain('4'); // held
    expect(container.textContent).toContain('474/6');
  });

  it('is read-only by construction: no forms, only UI-only controls, one GET /snapshot.json', async () => {
    const fetchMock = serve(exported);
    const { container } = render(<App />);
    await screen.findByText('Mode: EXIT_ONLY');

    expect(container.querySelectorAll('form')).toHaveLength(0);
    const controls = [...container.querySelectorAll('button, input, select, textarea')];
    expect(controls.length).toBeGreaterThan(0);
    for (const el of controls) expect(el.closest('[data-ui-control]'), el.outerHTML).not.toBeNull();
    for (const b of container.querySelectorAll('button'))
      expect(b.getAttribute('type') === 'button' || b.getAttribute('role') === 'tab').toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/snapshot.json');
  });

  it('shows the sticky halt and the recovery gate as alerts', async () => {
    serve({
      ...exported,
      riskHalt: { halted: true, atMs: exported.generatedAtMs, lossCents: 2_500, thresholdCents: 2_500 },
      recovery: { resumeRequired: true, reason: 'restart: 1 open order(s) marked UNKNOWN' },
    });
    render(<App />);
    expect(await screen.findByText('Risk halt: new buys blocked')).toBeTruthy();
    expect(screen.getByText('Risk halted')).toBeTruthy();
    expect(screen.getByText('Recovery: operator RESUME required')).toBeTruthy();
  });

  it('never renders an invalid snapshot: zod issue path shown instead (design sample, A17)', async () => {
    serve(designSample);
    render(<App />);
    expect(await screen.findByText('snapshot.json does not match the UI contract')).toBeTruthy();
    expect(screen.getByText(/audit\.17\.code/)).toBeTruthy();
    expect(screen.queryByText('Mode: EXIT_ONLY')).toBeNull();
  });
});
