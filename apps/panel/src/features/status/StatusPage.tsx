import type { Snapshot } from '@kairos/contracts';
import { OctagonX } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SnapshotError, useSnapshot } from '@/lib/snapshot';
import { AuditTable } from './AuditTable';
import { CommandsTable, IntentsTable } from './IntentsAndCommands';
import { PositionsTable } from './PositionsTable';
import { StatusAlerts, StatusHeader } from './StatusHeader';
import { BlockReasonsCard, ExposureCard, KpiRow } from './SummaryCards';

function DetailTabs({ snapshot: s }: { snapshot: Snapshot }) {
  return (
    <Card>
      <Tabs defaultValue="audit">
        <div data-ui-control>
          <TabsList aria-label="Details">
            <TabsTrigger value="intents">Open intents ({s.openIntents.length})</TabsTrigger>
            <TabsTrigger value="audit">Audit trace ({s.audit.length})</TabsTrigger>
            <TabsTrigger value="commands">Commands ({s.commands.length})</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="intents">
          <IntentsTable snapshot={s} />
        </TabsContent>
        <TabsContent value="audit">
          <AuditTable snapshot={s} />
        </TabsContent>
        <TabsContent value="commands">
          <CommandsTable snapshot={s} />
        </TabsContent>
      </Tabs>
    </Card>
  );
}

/** Pure presentation of a validated snapshot. Read-only by construction: it has no way to write. */
export function StatusView({ snapshot }: { snapshot: Snapshot }) {
  return (
    <>
      <StatusHeader snapshot={snapshot} />
      <StatusAlerts snapshot={snapshot} />
      <div className="grid gap-4">
        <KpiRow snapshot={snapshot} />
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <BlockReasonsCard snapshot={snapshot} />
          </div>
          <div className="lg:col-span-5">
            <ExposureCard snapshot={snapshot} />
          </div>
        </div>
        <PositionsTable snapshot={snapshot} />
        <DetailTabs snapshot={snapshot} />
      </div>
    </>
  );
}

export function StatusPage() {
  const q = useSnapshot();
  return (
    <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-8">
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
