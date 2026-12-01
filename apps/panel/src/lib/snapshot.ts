import { type Snapshot, SnapshotSchema } from '@kairos/contracts';
import { useQuery } from '@tanstack/react-query';

/** The panel's only data source (and only network request): the static, exported snapshot file. */
export const SNAPSHOT_URL = '/snapshot.json';

export class SnapshotError extends Error {
  constructor(
    message: string,
    readonly issues: string[] = [],
  ) {
    super(message);
  }
}

/** GET /snapshot.json and validate it against the UI contract (zod). Never trusts the file blindly. */
export async function fetchSnapshot(): Promise<Snapshot> {
  const res = await fetch(SNAPSHOT_URL, { cache: 'no-store' });
  if (!res.ok) throw new SnapshotError(`GET ${SNAPSHOT_URL} failed: HTTP ${res.status}`);
  const parsed = SnapshotSchema.safeParse(await res.json());
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new SnapshotError('snapshot.json does not match the UI contract', issues);
  }
  return parsed.data;
}

/** TanStack Query wrapper: one load, no polling, no retries (a bad file stays visibly bad). */
export const useSnapshot = () =>
  useQuery({ queryKey: ['snapshot'], queryFn: fetchSnapshot, staleTime: Number.POSITIVE_INFINITY, retry: false });
