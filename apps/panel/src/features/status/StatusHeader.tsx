import type { Snapshot } from '@kairos/contracts';
import { ShieldAlert, TriangleAlert } from 'lucide-react';
import { ThemePicker } from '@/components/ThemePicker';
import { Alert } from '@/components/ui/alert';
import { StatusPill } from '@/components/ui/badge';
import { formatCents, formatUtcTime } from '@/lib/format';
import { modeTone } from '@/lib/status';

/** R-DEL-02: simulated tag + mode badge (+ halt badge) and the snapshot's provenance. */
export function StatusHeader({ snapshot: s }: { snapshot: Snapshot }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="font-semibold text-[24px] leading-8 tracking-[-0.03em]">Kairos · Simulation status</h1>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          fixture <span className="num text-foreground">{s.source.fixture}</span> · generated{' '}
          <span className="num">{formatUtcTime(s.generatedAtMs)}</span> · engine{' '}
          <span className="num">{s.source.engineVersion}</span> · read-only
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-6 items-center rounded-full bg-primary px-2.5 font-mono font-semibold text-[12px] text-primary-foreground uppercase tracking-[0.02em]">
          Simulated
        </span>
        <StatusPill tone={modeTone[s.mode]} dot>
          Mode: {s.mode}
        </StatusPill>
        {s.riskHalt.halted && (
          <StatusPill tone="danger" dot>
            Risk halted
          </StatusPill>
        )}
        <span aria-hidden className="mx-1 hidden h-5 w-px bg-border sm:block" />
        <ThemePicker />
      </div>
    </header>
  );
}

/** Sticky risk halt and the post-restart recovery gate, stated plainly at the top. */
export function StatusAlerts({ snapshot: s }: { snapshot: Snapshot }) {
  if (!s.riskHalt.halted && !s.recovery.resumeRequired) return null;
  return (
    <div className="mb-4 grid gap-3">
      {s.riskHalt.halted && (
        <Alert tone="danger" icon={<ShieldAlert className="size-4" />} title="Risk halt: new buys blocked">
          Daily loss <span className="num">{formatCents(s.riskHalt.lossCents ?? 0)}</span> reached the{' '}
          <span className="num">{formatCents(s.riskHalt.thresholdCents)}</span> threshold
          {s.riskHalt.atMs !== null && <> at {formatUtcTime(s.riskHalt.atMs)}</>}. The halt is sticky: restart,
          deposits, price recovery and RESUME cannot clear it. Latched exits continue.
        </Alert>
      )}
      {s.recovery.resumeRequired && (
        <Alert tone="warn" icon={<TriangleAlert className="size-4" />} title="Recovery: operator RESUME required">
          {s.recovery.reason ?? 'Restarted from disk'}. New entries stay blocked until an explicit RESUME.
        </Alert>
      )}
    </div>
  );
}
