import { useState } from 'react';

/** A preview belongs only to the current editor and never changes its draft. */
export function useTourPlacePreview(scope: string) {
  const [preview, setPreview] = useState<{ scope: string; id: number | null }>({ scope, id: null });
  if (preview.scope !== scope) setPreview({ scope, id: null });
  return [preview.scope === scope ? preview.id : null, (id: number | null) => setPreview({ scope, id })] as const;
}
