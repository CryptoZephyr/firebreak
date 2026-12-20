import React from 'react';
import { StatusGlyph } from './Icons';

export type PodState = 'PendingApproval' | 'Active' | 'Quarantined';

export function StatusChip({
  status,
  onSlab = false,
}: {
  status: PodState;
  onSlab?: boolean;
}) {
  const cls =
    status === 'Active'
      ? 'chip-active'
      : status === 'Quarantined'
        ? 'chip-quarantined'
        : 'chip-pending';

  return (
    <span className={`chip ${cls} ${onSlab ? 'chip-on-slab' : ''}`.trim()}>
      <StatusGlyph status={status} />
      {status}
    </span>
  );
}
