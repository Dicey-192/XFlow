import React from 'react';
import { Check, Pencil, Play, Plus, Repeat } from 'lucide-react';
import { ActiveTimerBanner } from '../components/ActiveTimerBanner';
import { EarningsSplineChart } from '../components/charts/EarningsSplineChart';
import { useXFlow } from '../context/XFlowContext';
import { useXFlowMetrics } from '../hooks/useXFlowMetrics';
import { TimeBlock } from '../types/xflow';
import {
  computeBlockValueGbp,
  formatCurrency,
  formatHours,
  formatTimeDecimal,
  getReadableDate,
} from '../utils/formatters';

interface DashboardPageProps {
  onOpenNewBlock: (defaults?: { date?: string; startHour?: number; endHour?: number }) => void;
  onEditBlock: (block: TimeBlock) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onOpenNewBlock,
  onEditBlock,
}) => {
  const { projects, settings, activeTimer, toggleBlockStatus, startTimerForBlock } = useXFlow();
  const metrics = useXFlowMetrics();
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const currency = settings.rates.currency;

  return (
    <div className="space-y-6">
      <ActiveTimerBanner />

      {/* Centerpiece Today's Plan */}
      <section className="glass-panel rounded-3xl p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#A1A1AA]">
              {getReadableDate(metrics.todayIso)}
            </p>
            <h1 className="mt-1 text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              Today&apos;s Plan
            </h1>
          </div>

          <button
            type="button"
            onClick={() => onOpenNewBlock({ date: metrics.todayIso })}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-white px-5 py-2.5 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 active:scale-[0.96]"
          >
            <Plus className="h-4 w-4" />
            New Block
          </button>
        </div>

        {/* 3 Clear Today Numbers */}
        <div className="mt-6 grid grid-cols-3 gap-4 border-t border-white/10 pt-5">
          <div>
            <p className="text-xs sm:text-sm text-[#A1A1AA]">Hours</p>
            <p className="mt-1 font-mono text-xl sm:text-2xl font-semibold text-white tabular-nums">
              {formatHours(metrics.todayTotalHours)}
            </p>
          </div>
          <div>
            <p className="text-xs sm:text-sm text-[#A1A1AA]">Done</p>
            <p className="mt-1 font-mono text-xl sm:text-2xl font-semibold text-white tabular-nums">
              {metrics.todayCompletedCount}/{metrics.todayBlocks.length}
            </p>
          </div>
          <div>
            <p className="text-xs sm:text-sm text-[#A1A1AA]">Earned</p>
            <p className="mt-1 font-mono text-xl sm:text-2xl font-semibold text-white tabular-nums">
              {formatCurrency(metrics.todayEarned, currency)}
            </p>
            {metrics.todayExpected > 0 && (
              <p className="mt-0.5 font-mono text-xs text-[#A1A1AA] tabular-nums">
                {formatCurrency(metrics.todayExpected, currency)} expected
              </p>
            )}
          </div>
        </div>

        {/* Interactive Today Block Checklist */}
        <div className="mt-6 space-y-3">
          {metrics.todayBlocks.length === 0 ? (
            <div className="glass-card rounded-2xl border-dashed border-white/15 px-6 py-10 text-center">
              <p className="text-base text-[#A1A1AA]">Nothing planned for today yet.</p>
              <button
                type="button"
                onClick={() => onOpenNewBlock({ date: metrics.todayIso, startHour: 9 })}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-white/25 px-5 py-2.5 text-sm font-medium text-white transition-all duration-150 hover:bg-white hover:text-[#09090B] active:scale-[0.96]"
              >
                <Plus className="h-4 w-4" />
                Add Your First Block
              </button>
            </div>
          ) : (
            metrics.todayBlocks.map((block) => {
              const proj = projectMap.get(block.projectId);
              const isCompleted = block.status === 'completed';
              const isFocused = activeTimer?.blockId === block.id;
              const blockValueGbp = computeBlockValueGbp(
                block,
                proj,
                settings.rates.roundingRule
              );
              const isFixed = (block.billingMode ?? proj?.billingMode) === 'fixed';

              return (
                <div
                  key={block.id}
                  className={`group flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 transition-all duration-200 ${
                    isFocused
                      ? 'border-white/40 bg-white/[0.08] shadow-lg'
                      : 'border-white/10 bg-white/[0.025] hover:border-white/25 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleBlockStatus(block.id)}
                      aria-label={
                        isCompleted ? `Mark ${block.title} incomplete` : `Complete ${block.title}`
                      }
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-150 active:scale-[0.9]"
                    >
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-lg border transition-all duration-200 ${
                          isCompleted
                            ? 'border-white bg-white text-[#09090B] scale-100'
                            : 'border-white/35 bg-transparent text-transparent group-hover:border-white/70'
                        }`}
                      >
                        <Check className="h-4 w-4 stroke-[2.75]" />
                      </span>
                    </button>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p
                          className={`truncate text-base font-medium transition-all duration-200 ${
                            isCompleted ? 'text-[#71717A] line-through' : 'text-white'
                          }`}
                        >
                          {block.title}
                        </p>
                        {block.seriesId && (
                          <Repeat
                            className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]"
                            aria-label="Recurring series"
                          />
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-sm text-[#A1A1AA] tabular-nums">
                        <span className="font-mono">
                          {formatTimeDecimal(block.startHour)} –{' '}
                          {formatTimeDecimal(block.startHour + block.durationHours)}
                        </span>
                        <span className="mx-1.5 text-[#71717A]">·</span>
                        <span className="font-mono">{formatHours(block.durationHours)}</span>
                        {proj && (
                          <>
                            <span className="mx-1.5 text-[#71717A]">·</span>
                            <span>{proj.name}</span>
                          </>
                        )}
                        {blockValueGbp > 0 && (
                          <>
                            <span className="mx-1.5 text-[#71717A]">·</span>
                            <span className="font-mono text-white">
                              {formatCurrency(blockValueGbp, currency)}
                              {isFixed ? ' fixed' : ''} · {isCompleted ? 'Earned' : 'Expected'}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {!isCompleted && !isFocused && (
                      <button
                        type="button"
                        onClick={() => startTimerForBlock(block.id)}
                        aria-label={`Start ${block.title}`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] transition-all duration-150 hover:border-white/35 hover:bg-white hover:text-[#09090B] active:scale-[0.94]"
                      >
                        <Play className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEditBlock(block)}
                      aria-label={`Edit ${block.title}`}
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] transition-all duration-150 hover:border-white/35 hover:text-white active:scale-[0.94]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Single Visual Chart: Smooth Earned Spline */}
      <EarningsSplineChart
        weeklyPoints={metrics.weeklySpline}
        monthlyPoints={metrics.monthlySpline}
      />
    </div>
  );
};
