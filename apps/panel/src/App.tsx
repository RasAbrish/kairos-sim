import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { StatusPage } from '@/features/status/StatusPage';

export default function App() {
  // One client per mounted app (tests mount fresh apps; nothing is shared between them).
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={client}>
      <StatusPage />
    </QueryClientProvider>
  );
}
