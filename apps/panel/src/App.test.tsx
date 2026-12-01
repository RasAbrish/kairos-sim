import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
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

  it('theme picker switches light / dark (UI-only, remembered locally, no extra fetch)', async () => {
    const fetchMock = serve(exported);
    render(<App />);
    await screen.findByText('Mode: EXIT_ONLY');

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('kairos-panel-theme')).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('clicking a position row opens a read-only detail sheet with its commands and audit timeline', async () => {
    const fetchMock = serve(exported);
    render(<App />);
    await screen.findByText('Mode: EXIT_ONLY');

    const row = screen.getByText('KXA', { selector: 'td span' }).closest('tr');
    if (row === null) throw new Error('position row missing');
    fireEvent.click(row);

    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Position KXA')).toBeTruthy();
    expect(within(sheet).getByText(/= 474¢ \/ 6/)).toBeTruthy();
    for (const id of ['cmd-000001', 'cmd-000002', 'cmd-000003', 'cmd-000004'])
      expect(within(sheet).getByRole('button', { name: `Command ${id}` })).toBeTruthy();

    // Follow a link inside the sheet: the reconcile command is labelled read-only.
    fireEvent.click(within(sheet).getByRole('button', { name: 'Command cmd-000004' }));
    expect(await screen.findByText('Command cmd-000004')).toBeTruthy();
    expect(screen.getByText('Read-only status query sent to the simulated exchange')).toBeTruthy();

    // Read-only by construction: no form, every control is a UI-only control, still one fetch.
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('form, input, textarea, select')).toHaveLength(0);
    for (const b of dialog.querySelectorAll('button')) expect(b.getAttribute('type')).toBe('button');
    expect(dialog.hasAttribute('data-ui-control')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close details' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('clicking an audit row opens its detail fields and linked entries', async () => {
    serve(exported);
    render(<App />);
    await screen.findByText('Mode: EXIT_ONLY');

    fireEvent.click(screen.getByRole('button', { name: 'Open details: audit #9' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Audit #9')).toBeTruthy();
    expect(within(sheet).getByText('releasedCents')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Command cmd-000001' })).toBeTruthy();
  });
});
