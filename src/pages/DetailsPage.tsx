import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  LogOut,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  X,
} from 'lucide-react';
import { useXFlow } from '../context/XFlowContext';
import { buildIcsCalendar, downloadIcsFile } from '../lib/icsExport';
import { TimeBlock } from '../types/xflow';
import {
  DAY_KEY_LABELS,
  getDayAvailabilitySummary,
  getWeekAvailabilitySummary,
} from '../utils/availability';
import {
  addDays,
  computeBlockValueGbp,
  formatCurrency,
  formatHours,
  formatTimeDecimal,
  getDayNumber,
  getMonthInfo,
  getReadableDate,
  getShortDayLabel,
  getShortMonthDay,
  getWeekDates,
  toISODate,
} from '../utils/formatters';

interface DetailsPageProps {
  onOpenNewBlock: (defaults?: { date?: string; startHour?: number; endHour?: number }) => void;
  onEditBlock: (block: TimeBlock) => void;
}

type ScheduleScope = 'day' | 'week' | 'month';

const GoogleMark: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const DetailsPage: React.FC<DetailsPageProps> = ({
  onOpenNewBlock,
  onEditBlock,
}) => {
  const {
    authUser,
    projects,
    timeBlocks,
    recurringSeries,
    resolvedBlocks,
    settings,
    activeTimer,
    googleConnected,
    googleEmail,
    calendarSources,
    visibleExternalEvents,
    isSyncingGoogle,
    toggleBlockStatus,
    startTimerForBlock,
    dismissConflictNote,
    connectGoogleCalendar,
    disconnectGoogleCalendar,
    syncGoogleCalendar,
    toggleCalendarVisibility,
    showToast,
  } = useXFlow();

  const now = new Date();
  const todayIso = toISODate(now);
  const currentDecimalHour = now.getHours() + now.getMinutes() / 60;
  const currency = settings.rates.currency;
  const weekStart = settings.profile.weekStartDay;

  const [scope, setScope] = useState<ScheduleScope>('week');
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [weekOffset, setWeekOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const [isConnecting, setIsConnecting] = useState(false);

  const weekDates = useMemo(
    () => getWeekDates(weekOffset, new Date(), weekStart),
    [weekOffset, weekStart]
  );
  const monthInfo = useMemo(() => getMonthInfo(monthOffset), [monthOffset]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const scopedBlocks = useMemo(() => {
    if (scope === 'day') {
      return resolvedBlocks.filter((b) => b.date === selectedDate);
    }
    if (scope === 'week') {
      const set = new Set(weekDates);
      return resolvedBlocks.filter((b) => set.has(b.date));
    }
    return resolvedBlocks.filter((b) => b.date.startsWith(monthInfo.monthPrefix));
  }, [scope, selectedDate, weekDates, monthInfo.monthPrefix, resolvedBlocks]);

  const { upcomingBlocks, pastBlocks } = useMemo(() => {
    const upcoming: TimeBlock[] = [];
    const past: TimeBlock[] = [];

    for (const block of scopedBlocks) {
      const isFutureDay = block.date > todayIso;
      const isLaterToday =
        block.date === todayIso && block.startHour + block.durationHours > currentDecimalHour;
      const isPending = block.status !== 'completed';

      if (isPending && (isFutureDay || isLaterToday || block.status === 'in_progress')) {
        upcoming.push(block);
      } else {
        past.push(block);
      }
    }

    upcoming.sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour);
    past.sort((a, b) => b.date.localeCompare(a.date) || b.startHour - a.startHour);

    return { upcomingBlocks: upcoming, pastBlocks: past };
  }, [scopedBlocks, todayIso, currentDecimalHour]);

  const summary = useMemo(() => {
    const totalHours =
      Math.round(scopedBlocks.reduce((s, b) => s + b.durationHours, 0) * 10) / 10;
    let earnedGbp = 0;
    let expectedGbp = 0;
    for (const b of scopedBlocks) {
      const val = computeBlockValueGbp(b, projectMap.get(b.projectId), settings.rates.roundingRule);
      if (b.status === 'completed') {
        earnedGbp += val;
      } else {
        expectedGbp += val;
      }
    }
    return {
      totalHours,
      earnedGbp: Math.round(earnedGbp),
      expectedGbp: Math.round(expectedGbp),
      upcomingCount: upcomingBlocks.length,
      pastCount: pastBlocks.length,
    };
  }, [scopedBlocks, upcomingBlocks.length, pastBlocks.length, projectMap, settings.rates.roundingRule]);

  const dayAvailability = useMemo(() => {
    const dayBlocks = resolvedBlocks.filter((b) => b.date === selectedDate);
    const dayExternal = googleConnected
      ? visibleExternalEvents.filter(
          (ev) => !ev.isAllDay && toISODate(new Date(ev.startUtc)) === selectedDate
        )
      : [];
    return getDayAvailabilitySummary(
      selectedDate,
      settings.availability,
      dayBlocks,
      dayExternal,
      settings.timeBlocks.bufferMinutes
    );
  }, [
    googleConnected,
    resolvedBlocks,
    selectedDate,
    settings.availability,
    settings.timeBlocks.bufferMinutes,
    visibleExternalEvents,
  ]);

  const weekAvailability = useMemo(
    () =>
      getWeekAvailabilitySummary(
        weekDates,
        settings.availability,
        resolvedBlocks,
        googleConnected ? visibleExternalEvents : [],
        settings.timeBlocks.bufferMinutes
      ),
    [
      googleConnected,
      resolvedBlocks,
      settings.availability,
      settings.timeBlocks.bufferMinutes,
      visibleExternalEvents,
      weekDates,
    ]
  );

  const scopedExternalEvents = useMemo(() => {
    if (!googleConnected || visibleExternalEvents.length === 0) return [];
    const weekSet = new Set(weekDates);
    return visibleExternalEvents.filter((ev) => {
      const d = toISODate(new Date(ev.startUtc));
      if (scope === 'day') return d === selectedDate;
      if (scope === 'week') return weekSet.has(d);
      return d.startsWith(monthInfo.monthPrefix);
    });
  }, [googleConnected, visibleExternalEvents, scope, selectedDate, weekDates, monthInfo.monthPrefix]);

  const periodHeading = useMemo(() => {
    if (scope === 'day') return getReadableDate(selectedDate);
    if (scope === 'week') {
      return `${getShortMonthDay(weekDates[0])} – ${getShortMonthDay(weekDates[6])}`;
    }
    return monthInfo.label;
  }, [scope, selectedDate, weekDates, monthInfo.label]);

  const handleStep = (delta: number) => {
    if (scope === 'day') {
      setSelectedDate((prev) => addDays(prev, delta));
    } else if (scope === 'week') {
      setWeekOffset((prev) => prev + delta);
    } else {
      setMonthOffset((prev) => prev + delta);
    }
  };

  const handleResetToday = () => {
    setSelectedDate(todayIso);
    setWeekOffset(0);
    setMonthOffset(0);
  };

  const handleGoogleSignIn = async () => {
    setIsConnecting(true);
    try {
      await connectGoogleCalendar();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google Calendar sign-in cancelled');
    } finally {
      setIsConnecting(false);
    }
  };

  const renderBlockRow = (block: TimeBlock, isPastRow: boolean) => {
    const proj = projectMap.get(block.projectId);
    const isCompleted = block.status === 'completed';
    const isFocused = activeTimer?.blockId === block.id;
    const earnedGbp = computeBlockValueGbp(block, proj, settings.rates.roundingRule);
    const isFixed = (block.billingMode ?? proj?.billingMode) === 'fixed';

    return (
      <div
        key={block.id}
        className={`group rounded-2xl border p-4 transition-all duration-200 ${
          isFocused
            ? 'border-white/40 bg-white/[0.08]'
            : isPastRow
            ? 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'
            : 'border-white/12 bg-white/[0.035] hover:border-white/25 hover:bg-white/[0.06]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <button
              type="button"
              onClick={() => toggleBlockStatus(block.id)}
              aria-label={isCompleted ? 'Mark incomplete' : 'Mark completed'}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-150 active:scale-[0.9]"
            >
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-lg border transition-all duration-200 ${
                  isCompleted
                    ? 'border-white bg-white text-[#09090B]'
                    : 'border-white/35 text-transparent group-hover:border-white/75'
                }`}
              >
                <Check className="h-4 w-4 stroke-[2.75]" />
              </span>
            </button>

            <div className="min-w-0 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  className={`text-base font-medium transition-colors ${
                    isCompleted ? 'text-[#71717A] line-through' : 'text-white'
                  }`}
                >
                  {block.title}
                </h3>
                {block.seriesId && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#A1A1AA]">
                    <Repeat className="h-3 w-3" />
                    Recurring
                  </span>
                )}
              </div>

              <p className="mt-1 text-sm text-[#A1A1AA] tabular-nums">
                {scope !== 'day' && (
                  <>
                    <span className="font-medium text-white/90">
                      {getReadableDate(block.date)}
                    </span>
                    <span className="mx-1.5 text-[#71717A]">·</span>
                  </>
                )}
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
              </p>

              {block.notes && <p className="mt-1.5 text-sm text-[#71717A]">{block.notes}</p>}
              {block.externalSync && (
                <p className="mt-1 text-xs text-[#A1A1AA]">Synced with Google Calendar</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-2 pt-1">
            {earnedGbp > 0 || proj?.billable ? (
              <div className="text-right">
                <span className="block font-mono text-sm font-semibold text-white tabular-nums">
                  {formatCurrency(earnedGbp, currency)}
                  {isFixed ? ' fixed' : ''}
                </span>
                <span className="block text-[11px] text-[#A1A1AA]">
                  {isCompleted ? 'Earned' : 'Expected'}
                </span>
              </div>
            ) : (
              <span className="text-xs text-[#71717A]">Personal</span>
            )}

            <div className="flex items-center gap-1.5">
              {!isCompleted && !isFocused && (
                <button
                  type="button"
                  onClick={() => startTimerForBlock(block.id)}
                  aria-label={`Start ${block.title}`}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] transition-all duration-150 hover:border-white/35 hover:bg-white hover:text-[#09090B] active:scale-[0.94]"
                >
                  <Play className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onEditBlock(block)}
                aria-label={`Edit ${block.title}`}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] transition-all duration-150 hover:border-white/35 hover:text-white active:scale-[0.94]"
              >
                <Pencil className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {block.externalSync?.conflictNote && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#09090B]/70 px-3.5 py-2 text-xs text-[#A1A1AA]">
            <span>{block.externalSync.conflictNote}</span>
            <button
              type="button"
              onClick={() => dismissConflictNote(block.id)}
              aria-label="Dismiss notice"
              className="text-[#71717A] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header + Day / Week / Month Switcher */}
      <section className="glass-panel rounded-3xl p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#A1A1AA]">Schedule &amp; History</p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {periodHeading}
            </h1>
          </div>

          <button
            type="button"
            onClick={() =>
              onOpenNewBlock({
                date: scope === 'day' ? selectedDate : todayIso,
                startHour: settings.profile.workStartHour,
              })
            }
            className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-white px-4 py-2 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 active:scale-[0.96]"
          >
            <Plus className="h-4 w-4" />
            New Block
          </button>
        </div>

        {/* View Mode Switcher + Stepper */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Schedule view range"
            className="inline-flex items-center rounded-2xl border border-white/10 bg-[#09090B]/80 p-1"
          >
            {(['day', 'week', 'month'] as const).map((mode) => {
              const active = scope === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setScope(mode)}
                  className={`min-h-[38px] rounded-xl px-4 py-1.5 text-sm font-medium capitalize transition-all duration-200 active:scale-[0.96] ${
                    active ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center rounded-2xl border border-white/10 bg-[#09090B]/80 p-1">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label={`Previous ${scope}`}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[#A1A1AA] transition-colors hover:text-white active:scale-[0.94]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleResetToday}
              className="px-3 text-sm font-medium text-white transition-opacity hover:opacity-80"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label={`Next ${scope}`}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[#A1A1AA] transition-colors hover:text-white active:scale-[0.94]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Quick 7-Day Selector in Day Mode */}
        {scope === 'day' && (
          <div className="animate-fade-up mt-5 grid grid-cols-7 gap-1.5 sm:gap-2">
            {getWeekDates(0, parseDateSafe(selectedDate), weekStart).map((iso) => {
              const isSelected = iso === selectedDate;
              const isToday = iso === todayIso;
              const hasBlocks = resolvedBlocks.some((b) => b.date === iso);
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDate(iso)}
                  className={`flex min-h-[64px] flex-col items-center justify-center rounded-2xl border py-2 transition-all duration-150 active:scale-[0.95] ${
                    isSelected
                      ? 'border-white bg-white text-[#09090B]'
                      : 'border-white/10 bg-white/[0.03] text-white hover:border-white/25'
                  }`}
                >
                  <span
                    className={`text-xs font-medium ${
                      isSelected ? 'text-[#09090B]/70' : 'text-[#A1A1AA]'
                    }`}
                  >
                    {getShortDayLabel(iso)}
                  </span>
                  <span className="mt-0.5 font-mono text-base font-semibold tabular-nums">
                    {getDayNumber(iso)}
                  </span>
                  <span
                    className={`mt-1 h-1.5 w-1.5 rounded-full ${
                      hasBlocks
                        ? isSelected
                          ? 'bg-[#09090B]'
                          : 'bg-white'
                        : isToday
                        ? 'bg-[#71717A]'
                        : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* Quick Month Calendar Grid in Month Mode */}
        {scope === 'month' && (
          <div className="animate-fade-up mt-5">
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-[#71717A] mb-2">
              {(weekStart === 'sunday'
                ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
                : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
              ).map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {(() => {
                const firstDay = new Date(monthInfo.year, monthInfo.monthIndex, 1).getDay();
                const offset =
                  weekStart === 'sunday' ? firstDay : firstDay === 0 ? 6 : firstDay - 1;
                const blanks = Array.from({ length: offset }, (_, i) => (
                  <div key={`blank-${i}`} />
                ));
                const days = monthInfo.dates.map((iso) => {
                  const count = resolvedBlocks.filter((b) => b.date === iso).length;
                  const isToday = iso === todayIso;
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => {
                        setSelectedDate(iso);
                        setScope('day');
                      }}
                      className={`flex h-10 flex-col items-center justify-center rounded-xl border text-xs font-mono transition-all duration-150 active:scale-[0.94] ${
                        isToday
                          ? 'border-white bg-white text-[#09090B] font-semibold'
                          : count > 0
                          ? 'border-white/20 bg-white/[0.06] text-white hover:border-white/40'
                          : 'border-white/5 bg-white/[0.02] text-[#71717A] hover:text-white'
                      }`}
                    >
                      <span>{getDayNumber(iso)}</span>
                      {count > 0 && !isToday && (
                        <span className="mt-0.5 h-1 w-1 rounded-full bg-white" />
                      )}
                    </button>
                  );
                });
                return [...blanks, ...days];
              })()}
            </div>
          </div>
        )}

        {/* Clear Summary Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-4 text-sm text-[#A1A1AA]">
          <span>
            Upcoming:{' '}
            <strong className="font-mono font-semibold text-white tabular-nums">
              {summary.upcomingCount}
            </strong>
          </span>
          <span>
            Past:{' '}
            <strong className="font-mono font-semibold text-white tabular-nums">
              {summary.pastCount}
            </strong>
          </span>
          <span>
            Hours:{' '}
            <strong className="font-mono font-semibold text-white tabular-nums">
              {formatHours(summary.totalHours)}
            </strong>
          </span>
          <span>
            Earned:{' '}
            <strong className="font-mono font-semibold text-white tabular-nums">
              {formatCurrency(summary.earnedGbp, currency)}
            </strong>
          </span>
          <span>
            Expected:{' '}
            <strong className="font-mono font-semibold text-white tabular-nums">
              {formatCurrency(summary.expectedGbp, currency)}
            </strong>
          </span>
        </div>
      </section>

      {/* Weekly / Day Availability & Open Booking Slots */}
      {scope !== 'month' && (
        <section className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CalendarClock className="h-5 w-5 text-white" />
              <div>
                <h2 className="text-base font-medium text-white">
                  {scope === 'day'
                    ? `${DAY_KEY_LABELS[dayAvailability.dayKey].full} Availability`
                    : 'Weekly Availability & Open Slots'}
                </h2>
                <p className="text-xs text-[#A1A1AA] tabular-nums">
                  {scope === 'day'
                    ? dayAvailability.enabled
                      ? `${formatHours(dayAvailability.bookedHours)} booked · ${formatHours(
                          dayAvailability.openHours
                        )} open of ${formatHours(dayAvailability.availableHours)}`
                      : 'Marked unavailable'
                    : `${formatHours(weekAvailability.totalBookedHours)} booked · ${formatHours(
                        weekAvailability.totalOpenHours
                      )} open of ${formatHours(weekAvailability.totalAvailableHours)} available`}
                </p>
              </div>
            </div>
          </div>

          {scope === 'day' ? (
            dayAvailability.enabled && dayAvailability.openSlots.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {dayAvailability.openSlots.map((slot, idx) => (
                  <button
                    key={`${slot.date}-${idx}`}
                    type="button"
                    onClick={() =>
                      onOpenNewBlock({
                        date: slot.date,
                        startHour: slot.startHour,
                        endHour: slot.endHour,
                      })
                    }
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.03] px-3 py-1.5 font-mono text-xs text-white transition-all hover:border-white hover:bg-white hover:text-[#09090B] active:scale-[0.97]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {formatTimeDecimal(slot.startHour)} – {formatTimeDecimal(slot.endHour)} (
                    {formatHours(slot.durationHours)})
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#71717A]">
                {dayAvailability.enabled
                  ? 'All available hours are booked on this day.'
                  : 'Edit weekly availability in Settings to open booking hours for this day.'}
              </p>
            )
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {weekAvailability.days.map((d) => (
                <div
                  key={d.date}
                  className="rounded-2xl border border-white/10 bg-white/[0.025] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">
                      {DAY_KEY_LABELS[d.dayKey].short} · {getShortMonthDay(d.date)}
                    </span>
                    <span className="font-mono text-[#A1A1AA] tabular-nums">
                      {d.enabled ? `${formatHours(d.openHours)} open` : 'Off'}
                    </span>
                  </div>
                  {d.enabled && d.openSlots.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {d.openSlots.slice(0, 2).map((slot, idx) => (
                        <button
                          key={`${slot.date}-${idx}`}
                          type="button"
                          onClick={() =>
                            onOpenNewBlock({
                              date: slot.date,
                              startHour: slot.startHour,
                              endHour: slot.endHour,
                            })
                          }
                          className="rounded-lg border border-white/15 bg-[#09090B]/70 px-2 py-1 font-mono text-[11px] text-white transition-all hover:border-white hover:bg-white hover:text-[#09090B]"
                        >
                          + {formatTimeDecimal(slot.startHour)}–{formatTimeDecimal(slot.endHour)}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#71717A]">
                      {d.enabled ? 'Fully booked' : 'Unavailable'}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Upcoming & Past History Groups */}
      <div key={`${scope}-${periodHeading}`} className="animate-fade-up space-y-6">
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-lg font-semibold text-white">Upcoming</h2>
            <span className="text-sm text-[#A1A1AA] tabular-nums">
              {upcomingBlocks.length} {upcomingBlocks.length === 1 ? 'block' : 'blocks'}
            </span>
          </div>

          {upcomingBlocks.length === 0 ? (
            <div className="glass-card rounded-2xl border-dashed border-white/15 px-5 py-7 text-center">
              <p className="text-sm text-[#A1A1AA]">No upcoming blocks in this {scope}.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {upcomingBlocks.map((b) => renderBlockRow(b, false))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-lg font-semibold text-white">Past History</h2>
            <span className="text-sm text-[#A1A1AA] tabular-nums">
              {pastBlocks.length} {pastBlocks.length === 1 ? 'block' : 'blocks'}
            </span>
          </div>

          {pastBlocks.length === 0 ? (
            <div className="glass-card rounded-2xl border-dashed border-white/15 px-5 py-7 text-center">
              <p className="text-sm text-[#A1A1AA]">No past blocks logged in this {scope}.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {pastBlocks.map((b) => renderBlockRow(b, true))}
            </div>
          )}
        </section>
      </div>

      {/* Calendar Sync & .ics Export */}
      <section className="glass-panel rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CalendarIcon className="h-5 w-5 text-white" />
            <div>
              <h2 className="text-base font-medium text-white">Calendar Sync &amp; Export</h2>
              <p className="text-xs text-[#A1A1AA]">
                {googleConnected
                  ? `Google Calendar connected as ${googleEmail}`
                  : authUser
                  ? 'Reconnect Google Calendar to sync events, or export .ics for Outlook / iCloud'
                  : 'Connect Google Calendar or export .ics for Outlook / Apple iCloud'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const ics = buildIcsCalendar(
                  timeBlocks,
                  recurringSeries,
                  projects,
                  settings.profile.timezone,
                  settings.privacy.stripCalendarDescriptions
                );
                downloadIcsFile(`xflow-schedule-${toISODate(new Date())}.ics`, ics);
                showToast('Downloaded .ics calendar file');
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-white/10 active:scale-[0.97]"
            >
              <Download className="h-4 w-4" />
              Export .ics
            </button>

            {!googleConnected ? (
              <button
                type="button"
                disabled={isConnecting}
                onClick={handleGoogleSignIn}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-white px-4 py-2 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 disabled:opacity-50 active:scale-[0.97]"
              >
                <GoogleMark />
                {isConnecting
                  ? 'Connecting...'
                  : authUser
                  ? 'Reconnect Google Calendar'
                  : 'Sign in with Google'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isSyncingGoogle}
                  onClick={() => void syncGoogleCalendar()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-50 active:scale-[0.97]"
                >
                  <RefreshCw className={`h-4 w-4 ${isSyncingGoogle ? 'animate-spin' : ''}`} />
                  Sync
                </button>
                <button
                  type="button"
                  onClick={() => void disconnectGoogleCalendar()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 px-3.5 py-1.5 text-sm font-medium text-[#A1A1AA] transition-colors hover:text-white active:scale-[0.97]"
                >
                  <LogOut className="h-4 w-4" />
                  Disconnect
                </button>
              </>
            )}
          </div>
        </div>

        {googleConnected && calendarSources.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-4">
            {calendarSources.map((cal) => (
              <button
                key={cal.id}
                type="button"
                onClick={() => toggleCalendarVisibility(cal.id)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs transition-all duration-150 active:scale-[0.97] ${
                  cal.visible
                    ? 'border-white/25 bg-white/10 text-white'
                    : 'border-white/10 bg-[#09090B]/60 text-[#71717A]'
                }`}
              >
                {cal.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                <span>{cal.name}</span>
                {cal.readOnly && <span className="text-[11px] text-[#71717A]">Read-only</span>}
              </button>
            ))}
          </div>
        )}

        {googleConnected && scopedExternalEvents.length > 0 && (
          <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
            <p className="text-xs font-medium text-[#A1A1AA]">
              Google Calendar Events ({scopedExternalEvents.length})
            </p>
            <div className="space-y-1.5">
              {scopedExternalEvents.slice(0, 6).map((ev) => {
                const s = new Date(ev.startUtc);
                const e = new Date(ev.endUtc);
                const timeText = ev.isAllDay
                  ? 'All day'
                  : `${formatTimeDecimal(s.getHours() + s.getMinutes() / 60)} – ${formatTimeDecimal(
                      e.getHours() + e.getMinutes() / 60
                    )}`;
                return (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-sm"
                  >
                    <span className="truncate text-white">{ev.title}</span>
                    <span className="ml-3 shrink-0 font-mono text-xs text-[#A1A1AA] tabular-nums">
                      {getShortMonthDay(toISODate(s))} · {timeText}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

function parseDateSafe(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
