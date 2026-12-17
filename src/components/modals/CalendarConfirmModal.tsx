import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useXFlow } from '../../context/XFlowContext';

export const CalendarConfirmModal: React.FC = () => {
  const { pendingCalendarAction, clearPendingCalendarAction, showToast } = useXFlow();
  const [isBusy, setIsBusy] = useState(false);

  if (!pendingCalendarAction) return null;

  const handleConfirm = async () => {
    setIsBusy(true);
    try {
      await pendingCalendarAction.onConfirm();
      clearPendingCalendarAction();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Calendar action failed');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-modal-in glass-panel w-full max-w-md rounded-3xl p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/5 text-white">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-white">{pendingCalendarAction.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-[#A1A1AA]">
                {pendingCalendarAction.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={clearPendingCalendarAction}
            aria-label="Dismiss confirmation"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[#71717A] transition-colors hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={clearPendingCalendarAction}
            className="min-h-[42px] rounded-2xl border border-white/15 px-4 py-2 text-sm font-medium text-[#A1A1AA] transition-colors hover:text-white active:scale-[0.97]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleConfirm}
            className="min-h-[42px] rounded-2xl bg-white px-5 py-2 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 disabled:opacity-50 active:scale-[0.97]"
          >
            {isBusy ? 'Syncing...' : pendingCalendarAction.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
