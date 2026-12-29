import { useCallback, useState } from 'react';

export interface LiveAnnouncement {
  text: string;
  seq: number;
}

/**
 * Manages polite screen-reader announcement state with a monotonic sequence
 * counter so repeated identical messages mount a fresh keyed node.
 */
export function useLiveAnnouncer() {
  const [announcement, setAnnouncement] = useState<LiveAnnouncement>({
    text: '',
    seq: 0,
  });

  const announce = useCallback((text: string) => {
    setAnnouncement((prev) => ({ text, seq: prev.seq + 1 }));
  }, []);

  const clear = useCallback(() => {
    setAnnouncement((prev) => (prev.text ? { text: '', seq: prev.seq } : prev));
  }, []);

  return { announcement, announce, clear };
}
