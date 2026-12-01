import type { AuditEntry, Command, Snapshot } from '@kairos/contracts';
import { Sheet } from '@/components/ui/sheet';
import type { Navigate } from './DetailParts';
import { intentView, positionView } from './EntityViews';
import { findSelected, type Intent, type Position, type Selection } from './related';
import { auditView, commandView } from './TraceViews';
import type { View } from './views-shared';

function viewFor(s: Snapshot, sel: Selection, go: Navigate): View | null {
  const row = findSelected(s, sel);
  if (row === null) return null;
  switch (sel.kind) {
    case 'position':
      return positionView(s, row as Position, go);
    case 'intent':
      return intentView(s, row as Intent, go);
    case 'audit':
      return auditView(s, row as AuditEntry, go);
    case 'command':
      return commandView(s, row as Command, go);
  }
}

/** Side sheet with every field of the clicked row plus the rows it links to. Display only. */
export function RowDetails({
  snapshot,
  selection,
  onSelect,
}: {
  snapshot: Snapshot;
  selection: Selection | null;
  onSelect: (sel: Selection | null) => void;
}) {
  const view = selection === null ? null : viewFor(snapshot, selection, onSelect);
  return (
    <Sheet
      open={view !== null}
      onOpenChange={(open) => !open && onSelect(null)}
      title={view?.title ?? ''}
      description={view?.description ?? ''}
      badge={view?.badge}
    >
      {view?.body}
    </Sheet>
  );
}
