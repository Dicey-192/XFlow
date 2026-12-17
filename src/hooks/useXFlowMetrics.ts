import { useMemo } from 'react';
import { useXFlow } from '../context/XFlowContext';
import { Project, TimeBlock } from '../types/xflow';
import {
  computeBlockValueGbp,
  getShortDayLabel,
  getShortMonthDay,
  getWeekDates,
  toISODate,
} from '../utils/formatters';

export interface SplinePoint {
  label: string;
  subLabel: string;
  date: string;
  value: number; // GBP base
  hours: number;
}

export interface WeeklyHistoryRow {
  label: string;
  rangeLabel: string;
  hours: number;
  completedHours: number;
  earnings: number; // GBP base
  completedBlocks: number;
  totalBlocks: number;
}

export function useXFlowMetrics() {
  const { projects, timeBlocks, monthlyGoal, settings } = useXFlow();

  return useMemo(() => {
    const projectMap = new Map<string, Project>(projects.map((p) => [p.id, p]));
    const now = new Date();
    const todayIso = toISODate(now);
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
    const rounding = settings.rates.roundingRule;
    const weekStart = settings.profile.weekStartDay;

    const blockValue = (b: TimeBlock): number =>
      computeBlockValueGbp(b, projectMap.get(b.projectId), rounding);

    // Today's metrics
    const todayBlocks = timeBlocks
      .filter((b) => b.date === todayIso)
      .sort((a, b) => a.startHour - b.startHour);
    const todayTotalHours =
      Math.round(todayBlocks.reduce((sum, b) => sum + b.durationHours, 0) * 100) / 100;
    const todayCompletedCount = todayBlocks.filter((b) => b.status === 'completed').length;
    const todayEarned = Math.round(
      todayBlocks
        .filter((b) => b.status === 'completed')
        .reduce((sum, b) => sum + blockValue(b), 0)
    );
    const todayProjected = Math.round(
      todayBlocks.reduce((sum, b) => sum + blockValue(b), 0)
    );

    // Weekly earnings spline points (daily earnings)
    const thisWeekDates = getWeekDates(0, now, weekStart);
    const weeklySpline: SplinePoint[] = thisWeekDates.map((date) => {
      const dayBlocks = timeBlocks.filter((b) => b.date === date);
      const val = Math.round(dayBlocks.reduce((s, b) => s + blockValue(b), 0));
      const hrs = Math.round(dayBlocks.reduce((s, b) => s + b.durationHours, 0) * 10) / 10;
      return {
        label: getShortDayLabel(date),
        subLabel: getShortMonthDay(date),
        date,
        value: val,
        hours: hrs,
      };
    });

    // Monthly cumulative earnings spline points
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const todayDay = now.getDate();
    let runningMonthEarnings = 0;
    let runningMonthHours = 0;
    const monthlySpline: SplinePoint[] = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${monthPrefix}-${String(day).padStart(2, '0')}`;
      const dayBlocks = timeBlocks.filter((b) => b.date === iso);
      for (const b of dayBlocks) {
        runningMonthEarnings += blockValue(b);
        runningMonthHours += b.durationHours;
      }
      if (day <= todayDay || dayBlocks.length > 0) {
        monthlySpline.push({
          label: `${day}`,
          subLabel: getShortMonthDay(iso),
          date: iso,
          value: Math.round(runningMonthEarnings),
          hours: Math.round(runningMonthHours * 10) / 10,
        });
      }
    }

    // Monthly totals
    const monthBlocks = timeBlocks.filter((b) => b.date.startsWith(monthPrefix));
    const monthEarned = Math.round(
      monthBlocks
        .filter((b) => b.status === 'completed')
        .reduce((s, b) => s + blockValue(b), 0)
    );
    const monthProjected = Math.round(monthBlocks.reduce((s, b) => s + blockValue(b), 0));
    const monthHours =
      Math.round(monthBlocks.reduce((s, b) => s + b.durationHours, 0) * 10) / 10;
    const goalPct =
      monthlyGoal > 0 ? Math.min(100, Math.round((monthEarned / monthlyGoal) * 100)) : 0;

    // Weekly history (4 weeks)
    const buildHistoryRow = (offset: number, label: string): WeeklyHistoryRow => {
      const dates = getWeekDates(offset, now, weekStart);
      const dateSet = new Set(dates);
      const wBlocks = timeBlocks.filter((b) => dateSet.has(b.date));
      const hours = Math.round(wBlocks.reduce((s, b) => s + b.durationHours, 0) * 10) / 10;
      const completedHours =
        Math.round(
          wBlocks
            .filter((b) => b.status === 'completed')
            .reduce((s, b) => s + b.durationHours, 0) * 10
        ) / 10;
      const earnings = Math.round(wBlocks.reduce((s, b) => s + blockValue(b), 0));
      const completedBlocks = wBlocks.filter((b) => b.status === 'completed').length;

      return {
        label,
        rangeLabel: `${getShortMonthDay(dates[0])} – ${getShortMonthDay(dates[6])}`,
        hours,
        completedHours,
        earnings,
        completedBlocks,
        totalBlocks: wBlocks.length,
      };
    };

    const weeklyHistory: WeeklyHistoryRow[] = [
      buildHistoryRow(0, 'This Week'),
      buildHistoryRow(-1, 'Last Week'),
      buildHistoryRow(-2, '2 Weeks Ago'),
      buildHistoryRow(-3, '3 Weeks Ago'),
    ];

    return {
      todayIso,
      todayBlocks,
      todayTotalHours,
      todayCompletedCount,
      todayEarned,
      todayProjected,
      weeklySpline,
      monthlySpline,
      monthEarned,
      monthProjected,
      monthHours,
      goalPct,
      weeklyHistory,
    };
  }, [projects, timeBlocks, monthlyGoal, settings.rates.roundingRule, settings.profile.weekStartDay]);
}
