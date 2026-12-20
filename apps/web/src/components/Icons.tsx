import React from 'react';

export function FirebreakMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="12" height="28" rx="3" fill="#4E07C9" stroke="#171124" strokeWidth="2.5" />
      <rect x="18" y="2" width="12" height="28" rx="3" fill="#C8FF3E" stroke="#171124" strokeWidth="2.5" />
      <line x1="16" y1="0" x2="16" y2="32" stroke="#171124" strokeWidth="2" strokeDasharray="3 3" />
    </svg>
  );
}

export function StatusGlyph({ status }: { status: 'PendingApproval' | 'Active' | 'Quarantined' }) {
  if (status === 'Active') {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <circle cx="5" cy="5" r="4.5" fill="currentColor" />
      </svg>
    );
  }
  if (status === 'Quarantined') {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <polygon points="5,0 10,5 5,10 0,5" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <circle cx="5" cy="5" r="3.75" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 1.8" />
    </svg>
  );
}

export function WarningTriangle({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.6L14.8 14H1.2L8 1.6Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <line x1="8" y1="6" x2="8" y2="9.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="8" cy="12" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function CopyIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5" y="5" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M3 10.5V3.5A1.5 1.5 0 0 1 4.5 2H11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
