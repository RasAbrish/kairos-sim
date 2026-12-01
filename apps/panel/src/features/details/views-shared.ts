import type { ReactNode } from 'react';

/** What one detail sheet renders. */
export type View = { title: ReactNode; description: string; badge?: ReactNode; body: ReactNode };
