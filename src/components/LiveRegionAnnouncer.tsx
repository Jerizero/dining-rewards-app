import React from 'react';
import { LiveAnnouncement } from '../hooks/useLiveAnnouncer';

interface LiveRegionAnnouncerProps {
  announcement: LiveAnnouncement;
}

export const LiveRegionAnnouncer: React.FC<LiveRegionAnnouncerProps> = ({ announcement }) => (
  <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
    {announcement.text ? <span key={announcement.seq}>{announcement.text}</span> : null}
  </div>
);
