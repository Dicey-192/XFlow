import React from 'react';
import { Check, Pause, Play, X } from 'lucide-react';
import { useXFlow } from '../context/XFlowContext';
import { formatCurrency, formatDurationClock } from '../utils/formatters';

export const ActiveTimerBanner: React.FC = () => {
  const {
    activeTimer,
    liveElapsedSeconds,
    projects,
    timeBlocks,
    settings,
    pauseTimer,
    resumeTimer,
    stopAndCommitTimer,
    discardTimer,
  } = useXFlow();

  if (!activeTimer) return null;

  const currency = settings.rates.currency;
  const project = projects.find((p) => p.id === activeTimer.projectId);
  const block = timeBlocks.find((b) => b.id === activeTimer.blockId);

  const effectiveMode = block?.billingMode ?? (project?.billable ? project.billingMode : undefined);
  let liveEarnedGbp = 0;
  if (effectiveMode === 'fixed') {
    liveEarnedGbp = block?.fixedPrice ?? project?.fixedPrice ?? 0;
  } else if (effectiveMode === 'hourly') {
    const rate = block?.hourlyRateOverride ?? project?.hourlyRate ?? 0;
    liveEarnedGbp = (liveElapsedSeconds / 3600) * rate;
  }

  return (
    <div className="animate-fade-up glass-panel rounded-3xl border-white/25 px-5 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-[#A1A1AA]">
            <span className="h-2 w-2 rounded-full bg-white" />
            <span>{activeTimer.isRunning ? 'Working now' : 'Paused'}</span>
            {project && (
              <>
                <span>·</span>
                <span className="truncate">{project.name}</span>
              </>
            )}
          </div>
          <p className="mt-1 truncate text-base font-medium text-white">{activeTimer.title}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono text-xl font-semibold text-white tabular-nums">
              {formatDurationClock(liveElapsedSeconds)}
            </span>
            {liveEarnedGbp > 0 && (
              <span className="font-mono text-sm text-[#A1A1AA] tabular-nums">
                {formatCurrency(liveEarnedGbp, currency, true)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {activeTimer.isRunning ? (
              <button
                type="button"
                onClick={pauseTimer}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-sm font-medium text-white transition-all duration-150 hover:bg-white/15 active:scale-[0.96]"
              >
                <Pause className="h-4 w-4" />
                Pause
              </button>
            ) : (
              <button
                type="button"
                onClick={resumeTimer}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-sm font-medium text-white transition-all duration-150 hover:bg-white/15 active:scale-[0.96]"
              >
                <Play className="h-4 w-4" />
                Resume
              </button>
            )}

            <button
              type="button"
              onClick={stopAndCommitTimer}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 active:scale-[0.96]"
            >
              <Check className="h-4 w-4" />
              Done
            </button>

            <button
              type="button"
              onClick={discardTimer}
              aria-label="Cancel focus session"
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] transition-all duration-150 hover:border-white/25 hover:text-white active:scale-[0.94]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
