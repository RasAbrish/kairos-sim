import type { Snapshot } from '@kairos/contracts';
import type { ReactNode } from 'react';
import { CodeChip } from '@/components/ui/badge';
import { Card, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatCents } from '@/lib/format';
import { cn } from '@/lib/utils';

function KpiCard({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <Card>
      <p className="mb-2 font-medium text-[13.5px] text-muted-foreground">{label}</p>
      <p className="num font-semibold text-[32px] leading-9 tracking-[-0.04em]">{value}</p>
      {children !== undefined && <div className="mt-1.5 text-[12.5px] text-muted-foreground">{children}</div>}
    </Card>
  );
}

/** R-DEL-02: cash / reservations and filled buys out of 100. */
export function KpiRow({ snapshot: s }: { snapshot: Snapshot }) {
  const { cash, quota } = s;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <KpiCard label="Cash" value={formatCents(cash.cashCents)}>
        D <span className="num">{formatCents(cash.openingCashDCents)}</span> · per-buy{' '}
        <span className="num">{formatCents(cash.perBuyLimitCents)}</span>
      </KpiCard>
      <KpiCard label="Reserved" value={formatCents(cash.reservedCents)}>
        gross buys today <span className="num">{formatCents(cash.grossBuySpendTodayCents)}</span> /{' '}
        <span className="num">{formatCents(cash.dailyGrossBuyCapCents)}</span>
      </KpiCard>
      <KpiCard label="Free cash" value={formatCents(cash.freeCents)}>
        cash − reserved (reservations never debit twice)
      </KpiCard>
      <KpiCard
        label="Filled buys today"
        value={
          <>
            {quota.filledBuysToday} / {quota.max}
          </>
        }
      >
        <Progress value={quota.filledBuysToday + quota.pendingEntrySlots} max={quota.max} label="Daily buy quota" />
        <p className="mt-1.5">
          +<span className="num">{quota.pendingEntrySlots}</span> pending entry slot
          {quota.pendingEntrySlots === 1 ? '' : 's'}
        </p>
      </KpiCard>
    </div>
  );
}

/** R-DEL-02: every reason a new BUY would be refused, with the engine's own message. */
export function BlockReasonsCard({ snapshot: s, className }: { snapshot: Snapshot; className?: string }) {
  return (
    <Card className={className}>
      <CardTitle hint={`${s.entryBlockReasons.length} active`}>Entry-block reasons</CardTitle>
      {s.entryBlockReasons.length === 0 ? (
        <p className="text-[13px] text-subtle-foreground">None: new entries are allowed when a valid signal crosses.</p>
      ) : (
        <ul className="grid gap-2">
          {s.entryBlockReasons.map((r) => (
            <li key={`${r.scope}-${r.ticker ?? ''}-${r.code}`} className="grid gap-1 rounded-[4px] bg-card-2 p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-[10.5px] text-subtle-foreground tracking-[0.05em]">
                  {r.scope === 'GLOBAL' ? 'GLOBAL' : r.ticker}
                </span>
                <CodeChip>{r.code}</CodeChip>
              </div>
              <p className="text-[13px] text-muted-foreground">{r.message}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Cost-based exposure (total + per game), contract slots, and the daily-loss inputs. */
export function ExposureCard({ snapshot: s, className }: { snapshot: Snapshot; className?: string }) {
  const { exposure: e, loss } = s;
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardTitle hint={`slots ${e.activeSlots} / ${e.maxSlots}`}>Exposure</CardTitle>
      <div className="flex justify-between text-[13px]">
        <span>Total</span>
        <span className="num text-muted-foreground">
          {formatCents(e.totalCents)} / {formatCents(e.totalCapCents)}
        </span>
      </div>
      <Progress value={e.totalCents} max={e.totalCapCents} label="Total exposure" />
      {e.byGame.map((g) => (
        <div key={g.gameId} className="mt-3">
          <div className="flex justify-between text-[13px]">
            <span className="num">{g.gameId}</span>
            <span className="num text-muted-foreground">
              {formatCents(g.cents)} / {formatCents(g.capCents)}
            </span>
          </div>
          <Progress value={g.cents} max={g.capCents} label={`Exposure ${g.gameId}`} />
        </div>
      ))}
      <div aria-hidden className="min-h-4 flex-1" />
      <div className="border-border border-t pt-3 text-[12.5px] text-muted-foreground">
        Daily loss{' '}
        <span className="num text-foreground">
          {loss.dailyLossCents === null ? 'n/a' : formatCents(loss.dailyLossCents)}
        </span>{' '}
        / halt at <span className="num">{formatCents(loss.haltThresholdCents)}</span>
        <span className="num mt-1 block text-subtle-foreground">
          E0 {formatCents(loss.E0)} + F {formatCents(loss.F)} − C {formatCents(loss.C)} − L{' '}
          {loss.L === null ? 'n/a' : formatCents(loss.L)}
        </span>
      </div>
    </Card>
  );
}
