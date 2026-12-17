/**
 * OfflineLine: one quiet line above the composer while the browser says it is offline
 * (Round 20 CHATUI D23, SPEC 5.8, 6.10). It informs and never blocks: Send still tries,
 * and a request that fails takes the existing failure path ("Connection lost" or "The
 * assistant could not answer", with Retry). The `online` event removes it; nothing is
 * queued or sent automatically. The composer's field description carries the same
 * sentence (the placeholder stays the normal one). Not a live region: the shell announcer
 * stays the chat's only one.
 */
import { WifiOff } from 'lucide-react';

import { cn } from '@/lib/cn';

/** D23, exact. */
export const OFFLINE_LINE = 'You seem to be offline. Sending may fail until the connection is back.';

export function OfflineLine({ className }: { className?: string }) {
  return (
    <p className={cn('flex items-center gap-1.5 text-xs text-muted-foreground', className)} data-testid="chat-offline-line">
      <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
      {OFFLINE_LINE}
    </p>
  );
}
