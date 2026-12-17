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
  value: number; // Earned GBP base
  expectedValue: number; // Unfinished/expected GBP base
  totalValue: number; // Earned + Expected
  hours: number;
  completedHours: number;
}

export interface WeeklyHistoryRow {
  label: string;
  rangeLabel: string;
  hours: number;
  completedHours: number;
  earned: number; // Completed GBP base
  expected: number; // Remaining scheduled GBP base
  earnings: number; // Total GBP base
  completedBlocks: number;
  totalBlocks: number;
}

export function useXFlowMetrics() {
  const { projects, resolvedBlocks, monthlyGoal, settings } = useXFlow();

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

    // Today's metrics (Earned = completed, Expected = upcoming/unfinished)
    const todayBlocks = resolvedBlocks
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
    const todayExpected = Math.round(
      todayBlocks
        .filter((b) => b.status !== 'completed')
        .reduce((sum, b) => sum + blockValue(b), 0)
    );
    const todayProjected = todayEarned + todayExpected;

    // Weekly earnings spline points (Earned + Expected per day)
    const thisWeekDates = getWeekDates(0, now, weekStart);
    const weeklySpline: SplinePoint[] = thisWeekDates.map((date) => {
      const dayBlocks = resolvedBlocks.filter((b) => b.date === date);
      const earned = Math.round(
        dayBlocks.filter((b) => b.status === 'completed').reduce((s, b) => s + blockValue(b), 0)
      );
      const expected = Math.round(
        dayBlocks.filter((b) => b.status !== 'completed').reduce((s, b) => s + blockValue(b), 0)
      );
      const hrs = Math.round(dayBlocks.reduce((s, b) => s + b.durationHours, 0) * 10) / 10;
      const completedHours =
        Math.round(
          dayBlocks
            .filter((b) => b.status === 'completed')
            .reduce((s, b) => s + b.durationHours, 0) * 10
        ) / 10;
      return {
        label: getShortDayLabel(date),
        subLabel: getShortMonthDay(date),
        date,
        value: earned,
        expectedValue: expected,
        totalValue: earned + expected,
        hours: hrs,
        completedHours,
      };
    });

    // Monthly cumulative earnings spline points
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const todayDay = now.getDate();
    let runningMonthEarned = 0;
    let runningMonthExpected = 0;
    let runningMonthHours = 0;
    let runningMonthCompletedHours = 0;
    const monthlySpline: SplinePoint[] = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${monthPrefix}-${String(day).padStart(2, '0')}`;
      const dayBlocks = resolvedBlocks.filter((b) => b.date === iso);
      for (const b of dayBlocks) {
        const val = blockValue(b);
        if (b.status === 'completed') {
          runningMonthEarned += val;
          runningMonthCompletedHours += b.durationHours;
        } else {
          runningMonthExpected += val;
        }
        runningMonthHours += b.durationHours;
      }
      if (day <= todayDay || dayBlocks.length > 0) {
        const earnedInt = Math.round(runningMonthEarned);
        const expectedInt = Math.round(runningMonthExpected);
        monthlySpline.push({
          label: `${day}`,
          subLabel: getShortMonthDay(iso),
          date: iso,
          value: earnedInt,
          expectedValue: expectedInt,
          totalValue: earnedInt + expectedInt,
          hours: Math.round(runningMonthHours * 10) / 10,
          completedHours: Math.round(runningMonthCompletedHours * 10) / 10,
        });
      }
    }

    // Monthly totals
    const monthBlocks = resolvedBlocks.filter((b) => b.date.startsWith(monthPrefix));
    const monthEarned = Math.round(
      monthBlocks
        .filter((b) => b.status === 'completed')
        .reduce((s, b) => s + blockValue(b), 0)
    );
    const monthExpected = Math.round(
      monthBlocks
        .filter((b) => b.status !== 'completed')
        .reduce((s, b) => s + blockValue(b), 0)
    );
    const monthProjected = monthEarned + monthExpected;
    const monthHours =
      Math.round(monthBlocks.reduce((s, b) => s + b.durationHours, 0) * 10) / 10;
    const monthCompletedHours =
      Math.round(
        monthBlocks
          .filter((b) => b.status === 'completed')
          .reduce((s, b) => s + b.durationHours, 0) * 10
      ) / 10;
    const goalPct =
      monthlyGoal > 0 ? Math.min(100, Math.round((monthEarned / monthlyGoal) * 100)) : 0;

    // Weekly history (4 weeks)
    const buildHistoryRow = (offset: number, label: string): WeeklyHistoryRow => {
      const dates = getWeekDates(offset, now, weekStart);
      const dateSet = new Set(dates);
      const wBlocks = resolvedBlocks.filter((b) => dateSet.has(b.date));
      const hours = Math.round(wBlocks.reduce((s, b) => s + b.durationHours, 0) * 10) / 10;
      const completedHours =
        Math.round(
          wBlocks
            .filter((b) => b.status === 'completed')
            .reduce((s, b) => s + b.durationHours, 0) * 10
        ) / 10;
      const earned = Math.round(
        wBlocks.filter((b) => b.status === 'completed').reduce((s, b) => s + blockValue(b), 0)
      );
      const expected = Math.round(
        wBlocks.filter((b) => b.status !== 'completed').reduce((s, b) => s + blockValue(b), 0)
      );
      const completedBlocks = wBlocks.filter((b) => b.status === 'completed').length;

      return {
        label,
        rangeLabel: `${getShortMonthDay(dates[0])} – ${getShortMonthDay(dates[6])}`,
        hours,
        completedHours,
        earned,
        expected,
        earnings: earned + expected,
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
      todayExpected,
      todayProjected,
      weeklySpline,
      monthlySpline,
      monthEarned,
      monthExpected,
      monthProjected,
      monthHours,
      monthCompletedHours,
      goalPct,
      weeklyHistory,
    };
  }, [projects, resolvedBlocks, monthlyGoal, settings.rates.roundingRule, settings.profile.weekStartDay]);
}
