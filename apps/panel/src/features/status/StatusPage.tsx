import type { Snapshot } from '@kairos/contracts';
import { OctagonX } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RowDetails } from '@/features/details/RowDetails';
import type { Selection } from '@/features/details/related';
import { SnapshotError, useSnapshot } from '@/lib/snapshot';
import { AuditTable } from './AuditTable';
import { CommandsTable, IntentsTable } from './IntentsAndCommands';
import { PositionsTable } from './PositionsTable';
import { StatusAlerts, StatusHeader } from './StatusHeader';
import { BlockReasonsCard, ExposureCard, KpiRow } from './SummaryCards';

type SelectProps = { selection: Selection | null; onSelect: (s: Selection) => void };

function DetailTabs({ snapshot: s, ...sel }: { snapshot: Snapshot } & SelectProps) {
  return (
    <Card>
      <Tabs defaultValue="audit">
        <div data-ui-control className="flex flex-wrap items-center justify-between gap-2">
          <TabsList aria-label="Details">
            <TabsTrigger value="intents">Open intents ({s.openIntents.length})</TabsTrigger>
            <TabsTrigger value="audit">Audit trace ({s.audit.length})</TabsTrigger>
            <TabsTrigger value="commands">Commands ({s.commands.length})</TabsTrigger>
          </TabsList>
          <span className="text-[12px] text-subtle-foreground">click any row for details</span>
        </div>
        <TabsContent value="intents">
          <IntentsTable snapshot={s} {...sel} />
        </TabsContent>
        <TabsContent value="audit">
          <AuditTable snapshot={s} {...sel} />
        </TabsContent>
        <TabsContent value="commands">
          <CommandsTable snapshot={s} {...sel} />
        </TabsContent>
      </Tabs>
    </Card>
  );
}

/** Pure presentation of a validated snapshot. Read-only by construction: it has no way to write. */
export function StatusView({ snapshot }: { snapshot: Snapshot }) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const sel = { selection, onSelect: setSelection };
  return (
    <>
      <StatusHeader snapshot={snapshot} />
      <StatusAlerts snapshot={snapshot} />
      <div className="grid gap-4">
        <KpiRow snapshot={snapshot} />
        <div className="grid items-stretch gap-4 lg:grid-cols-12">
          <BlockReasonsCard snapshot={snapshot} className="lg:col-span-7" />
          <ExposureCard snapshot={snapshot} className="lg:col-span-5" />
        </div>
        <PositionsTable snapshot={snapshot} {...sel} />
        <DetailTabs snapshot={snapshot} {...sel} />
      </div>
      <RowDetails snapshot={snapshot} selection={selection} onSelect={setSelection} />
    </>
  );
}

export function StatusPage() {
  const q = useSnapshot();
  return (
    <main className="mx-auto w-full max-w-[1920px] px-4 py-8 sm:px-8 2xl:px-12">
      {q.isPending && (
        <div role="status" className="grid gap-4" aria-busy="true" aria-label="Loading snapshot">
          <Skeleton className="h-10 w-80" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {['a', 'b', 'c', 'd'].map((k) => (
              <Skeleton key={k} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-64" />
        </div>
      )}
      {q.isError && (
        <Alert tone="danger" icon={<OctagonX className="size-4" />} title={q.error.message}>
          {q.error instanceof SnapshotError && q.error.issues.length > 0 && (
            <ul className="num mt-1 list-disc pl-4">
              {q.error.issues.slice(0, 8).map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
          <p className="mt-1">Run `pnpm replay:demo` to export a fresh snapshot to apps/panel/public/snapshot.json.</p>
        </Alert>
      )}
      {q.isSuccess && <StatusView snapshot={q.data} />}
      <footer className="mt-6 text-center text-[12px] text-subtle-foreground">
        Simulation only · no exchange connection · this page can only read <code>/snapshot.json</code>
      </footer>
    </main>
  );
}
