import React, { useState } from 'react';
import { ArrowRight, Check, Pencil, Settings } from 'lucide-react';
import { EarningsSplineChart } from '../components/charts/EarningsSplineChart';
import { useXFlow } from '../context/XFlowContext';
import { useXFlowMetrics } from '../hooks/useXFlowMetrics';
import { SettingsSectionId } from './SettingsPage';
import {
  convertFromGbp,
  convertToGbp,
  formatCurrency,
  formatHours,
  getMonthLabel,
} from '../utils/formatters';

interface EarningsPageProps {
  onOpenSettings: (section?: SettingsSectionId) => void;
}

export const EarningsPage: React.FC<EarningsPageProps> = ({ onOpenSettings }) => {
  const { monthlyGoal, settings, setMonthlyGoal } = useXFlow();
  const metrics = useXFlowMetrics();
  const currency = settings.rates.currency;

  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(() =>
    monthlyGoal > 0 ? String(Math.round(convertFromGbp(monthlyGoal, currency))) : ''
  );

  const hasHistory = metrics.weeklyHistory.some((r) => r.totalBlocks > 0);

  const saveGoal = () => {
    const parsedDisplay = Number(goalDraft);
    const parsedGbp = convertToGbp(parsedDisplay, currency);
    if (Number.isFinite(parsedGbp) && parsedGbp > 0) {
      setMonthlyGoal(parsedGbp);
    }
    setEditingGoal(false);
  };

  return (
    <div className="space-y-6">
      {/* Monthly Earnings vs. Goal */}
      <section className="glass-panel rounded-3xl p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#A1A1AA]">{getMonthLabel()}</p>
            <h1 className="mt-1 font-mono text-4xl sm:text-5xl font-semibold tracking-tight text-white tabular-nums">
              {formatCurrency(metrics.monthEarned, currency)}
            </h1>
            <p className="mt-2 text-sm text-[#A1A1AA] tabular-nums">
              <span>{formatCurrency(metrics.monthProjected, currency)} scheduled</span>
              <span className="mx-2 text-[#71717A]">·</span>
              <span>{formatHours(metrics.monthHours)} worked</span>
            </p>
          </div>

          {!editingGoal ? (
            <button
              type="button"
              onClick={() => {
                setGoalDraft(
                  monthlyGoal > 0 ? String(Math.round(convertFromGbp(monthlyGoal, currency))) : ''
                );
                setEditingGoal(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-2 text-sm font-medium text-white transition-colors hover:border-white/30 active:scale-[0.97]"
            >
              <Pencil className="h-3.5 w-3.5" />
              {monthlyGoal > 0 ? (
                <>
                  Goal: <span className="font-mono">{formatCurrency(monthlyGoal, currency)}</span>
                </>
              ) : (
                'Set Goal'
              )}
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={100}
                step={250}
                placeholder="Target"
                value={goalDraft}
                onChange={(e) => setGoalDraft(e.target.value)}
                aria-label="Monthly earnings goal"
                className="w-32 rounded-2xl border border-white/25 bg-[#09090B]/80 px-3.5 py-2 font-mono text-sm text-white outline-none"
              />
              <button
                type="button"
                onClick={saveGoal}
                aria-label="Save monthly goal"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#09090B] active:scale-[0.95]"
              >
                <Check className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Progress Bar */}
        <div className="mt-6">
          <div className="flex items-center justify-between text-sm text-[#A1A1AA] tabular-nums">
            <span>{monthlyGoal > 0 ? 'Monthly Goal' : 'No monthly goal set'}</span>
            <span className="font-mono font-medium text-white">
              {monthlyGoal > 0 ? `${metrics.goalPct}%` : '—'}
            </span>
          </div>
          <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-white transition-all duration-500 ease-out"
              style={{ width: `${monthlyGoal > 0 ? metrics.goalPct : 0}%` }}
            />
          </div>
        </div>
      </section>

      {/* Switchable Weekly / Monthly Earnings Chart */}
      <EarningsSplineChart
        weeklyPoints={metrics.weeklySpline}
        monthlyPoints={metrics.monthlySpline}
        title="Earnings Trend"
      />

      {/* Weekly History */}
      <section className="glass-panel rounded-3xl p-5 sm:p-7">
        <h2 className="text-lg font-semibold text-white">Weekly History</h2>
        {!hasHistory ? (
          <div className="mt-4 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-8 text-center">
            <p className="text-sm text-[#A1A1AA]">
              No weekly history yet. Your logged weeks will appear here once you add time blocks.
            </p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-white/10">
            {metrics.weeklyHistory.map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
              >
                <div>
                  <p className="text-base font-medium text-white">{row.label}</p>
                  <p className="mt-0.5 text-sm text-[#A1A1AA] tabular-nums">
                    {row.rangeLabel}
                    <span className="mx-1.5 text-[#71717A]">·</span>
                    {row.completedBlocks}/{row.totalBlocks} done
                  </p>
                </div>

                <div className="text-right tabular-nums">
                  <p className="font-mono text-base font-semibold text-white">
                    {formatCurrency(row.earnings, currency)}
                  </p>
                  <p className="mt-0.5 font-mono text-sm text-[#A1A1AA]">
                    {formatHours(row.hours)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Settings Link */}
      <button
        type="button"
        onClick={() => onOpenSettings('rates')}
        className="glass-panel group flex w-full items-center justify-between rounded-3xl p-5 sm:p-6 text-left transition-all duration-200 hover:border-white/25 hover:bg-white/[0.06] active:scale-[0.985]"
      >
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.05] text-white">
            <Settings className="h-5 w-5" />
          </div>
          <div>
            <p className="text-base font-semibold text-white">Settings</p>
            <p className="mt-0.5 text-sm text-[#A1A1AA]">
              Rates, {currency} currency, projects &amp; preferences
            </p>
          </div>
        </div>
        <ArrowRight className="h-5 w-5 text-[#A1A1AA] transition-transform duration-150 group-hover:translate-x-1 group-hover:text-white" />
      </button>
    </div>
  );
};
