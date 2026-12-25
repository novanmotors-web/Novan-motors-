import React from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { useOnlineSyncStatus } from '../../hooks/usePWAInstall.ts';

export const OfflineIndicator: React.FC = () => {
  const { isOnline, syncing, pendingCount, triggerSync } = useOnlineSyncStatus();

  if (isOnline && pendingCount === 0 && !syncing) return null;

  return (
    <div
      className={`fixed bottom-4 left-4 z-40 flex items-center gap-2.5 rounded-lg px-3.5 py-2 text-xs font-medium text-white shadow-lg no-print ${
        !isOnline ? 'bg-amber-600' : syncing ? 'bg-slate-800' : 'bg-[#7A0C1B]'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            Offline Mode — Drafts saved locally
            {pendingCount > 0 ? ` (${pendingCount} queued)` : ''}
          </span>
        </>
      ) : syncing ? (
        <>
          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Syncing {pendingCount} offline record(s)...</span>
        </>
      ) : (
        <>
          <span>{pendingCount} pending offline draft(s) ready to sync</span>
          <button
            type="button"
            onClick={() => void triggerSync()}
            className="underline font-semibold hover:text-slate-200"
          >
            Sync Now
          </button>
        </>
      )}
    </div>
  );
};
