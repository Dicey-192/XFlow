import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  Download,
  RefreshCw,
  Repeat,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { CalendarDatePicker } from '../CalendarDatePicker';
import { RecurrenceEditScope, useXFlow } from '../../context/XFlowContext';
import { detectBlockOverlaps } from '../../lib/calendarSync';
import { buildIcsCalendar, downloadIcsFile } from '../../lib/icsExport';
import {
  BillingMode,
  BlockStatus,
  RecurrenceFrequency,
  RecurrenceRule,
  RecurrenceWeekday,
  TimeBlock,
} from '../../types/xflow';
import {
  checkAvailabilityConflict,
  DAY_KEY_LABELS,
  getDayAvailabilitySummary,
} from '../../utils/availability';
import {
  addDays,
  applyRoundingHours,
  convertFromGbp,
  convertToGbp,
  CURRENCY_META,
  decimalToTimeInput,
  formatCurrency,
  formatHours,
  formatTimeDecimal,
  parseISODate,
  timeInputToDecimal,
  toISODate,
} from '../../utils/formatters';
import {
  formatRecurrenceSummary,
  jsDayToRecurrenceWeekday,
  MONTH_SHORT_NAMES,
  toRRuleString,
  WEEKDAY_CODES,
  WEEKDAY_SHORT_LABELS,
} from '../../utils/recurrence';

interface TimeBlockModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingBlock: TimeBlock | null;
  defaultDate?: string;
  defaultStartHour?: number;
  defaultEndHour?: number;
  defaultProjectId?: string;
  defaultRecurring?: boolean;
}

type BlockPriceChoice = 'none' | BillingMode;

export const TimeBlockModal: React.FC<TimeBlockModalProps> = ({
  isOpen,
  onClose,
  editingBlock,
  defaultDate,
  defaultStartHour,
  defaultEndHour,
  defaultProjectId,
  defaultRecurring,
}) => {
  const {
    projects,
    recurringSeries,
    resolvedBlocks,
    settings,
    visibleExternalEvents,
    googleConnected,
    calendarSources,
    addTimeBlock,
    updateTimeBlock,
    deleteTimeBlock,
    addRecurringSeries,
    editRecurringOccurrence,
    deleteRecurringOccurrence,
    exportBlockToGoogle,
    requestPushGoogleUpdate,
    requestDeleteGoogleBlock,
    showToast,
  } = useXFlow();

  const currency = settings.rates.currency;
  const currencyMeta = CURRENCY_META[currency];
  const activeProjects = useMemo(() => projects.filter((p) => !p.archived), [projects]);
  const writableCalendars = useMemo(
    () => calendarSources.filter((c) => !c.readOnly),
    [calendarSources]
  );

  const editingSeries = useMemo(
    () =>
      editingBlock?.seriesId
        ? recurringSeries.find((s) => s.id === editingBlock.seriesId) ?? null
        : null,
    [editingBlock?.seriesId, recurringSeries]
  );

  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [date, setDate] = useState(toISODate(new Date()));
  const [startTimeStr, setStartTimeStr] = useState('09:00');
  const [endTimeStr, setEndTimeStr] = useState('10:00');
  const [priceChoice, setPriceChoice] = useState<BlockPriceChoice>('none');
  const [hourlyRateDisplay, setHourlyRateDisplay] = useState(0);
  const [fixedPriceDisplay, setFixedPriceDisplay] = useState(0);
  const [status, setStatus] = useState<BlockStatus>('scheduled');
  const [notes, setNotes] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState(10);

  // Google Calendar create push
  const [syncToGoogleOnCreate, setSyncToGoogleOnCreate] = useState(true);
  const [exportCalendarId, setExportCalendarId] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  // Recurrence state
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceScope, setRecurrenceScope] = useState<RecurrenceEditScope>('single');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('weekly');
  const [interval, setInterval] = useState(1);
  const [byWeekdays, setByWeekdays] = useState<RecurrenceWeekday[]>(['MO']);
  const [byMonthDay, setByMonthDay] = useState(1);
  const [byMonth, setByMonth] = useState(1);
  const [hasEndDate, setHasEndDate] = useState(false);
  const [seriesEndDate, setSeriesEndDate] = useState(() => addDays(toISODate(new Date()), 90));

  useEffect(() => {
    if (!isOpen) return;

    if (editingBlock) {
      const proj = projects.find((p) => p.id === editingBlock.projectId);
      const resolvedChoice: BlockPriceChoice = editingBlock.billingMode
        ? editingBlock.billingMode
        : proj?.billable
        ? proj.billingMode
        : 'none';
      const hourlyGbp =
        editingBlock.hourlyRateOverride ?? proj?.hourlyRate ?? settings.rates.defaultHourlyRate;
      const fixedGbp =
        editingBlock.fixedPrice ?? proj?.fixedPrice ?? settings.rates.defaultFixedPrice;

      const endDec = Math.min(23.98, editingBlock.startHour + editingBlock.durationHours);

      setTitle(editingBlock.title);
      setProjectId(editingBlock.projectId);
      setDate(editingBlock.date);
      setStartTimeStr(decimalToTimeInput(editingBlock.startHour));
      setEndTimeStr(decimalToTimeInput(endDec));
      setPriceChoice(resolvedChoice);
      setHourlyRateDisplay(Math.round(convertFromGbp(hourlyGbp, currency)));
      setFixedPriceDisplay(Math.round(convertFromGbp(fixedGbp, currency)));
      setStatus(editingBlock.status);
      setNotes(editingBlock.notes ?? '');
      setReminderMinutes(editingBlock.reminderMinutes ?? settings.calendar.defaultReminderMinutes);

      if (editingSeries) {
        setIsRecurring(true);
        setRecurrenceScope('single');
        setFrequency(editingSeries.rule.frequency);
        setInterval(editingSeries.rule.interval || 1);
        const parsedStart = parseISODate(editingSeries.rule.startDate);
        setByWeekdays(
          editingSeries.rule.byWeekdays && editingSeries.rule.byWeekdays.length > 0
            ? editingSeries.rule.byWeekdays
            : [jsDayToRecurrenceWeekday(parsedStart.getDay())]
        );
        setByMonthDay(editingSeries.rule.byMonthDay ?? parsedStart.getDate());
        setByMonth(editingSeries.rule.byMonth ?? parsedStart.getMonth() + 1);
        setHasEndDate(Boolean(editingSeries.rule.endDate));
        setSeriesEndDate(
          editingSeries.rule.endDate ?? addDays(editingBlock.date, 90)
        );
      } else {
        setIsRecurring(false);
        setRecurrenceScope('single');
      }
    } else {
      const initialProj = defaultProjectId
        ? projects.find((p) => p.id === defaultProjectId) ?? activeProjects[0]
        : activeProjects[0];

      const startH = defaultStartHour ?? settings.profile.workStartHour;
      const defaultDurHours = settings.timeBlocks.defaultDurationMinutes / 60;
      const endH =
        defaultEndHour && defaultEndHour > startH
          ? Math.min(23.98, defaultEndHour)
          : Math.min(23.98, startH + defaultDurHours);

      const defaultChoice: BlockPriceChoice = initialProj
        ? initialProj.billable
          ? initialProj.billingMode
          : 'none'
        : settings.rates.defaultHourlyRate > 0
        ? 'hourly'
        : settings.rates.defaultFixedPrice > 0
        ? 'fixed'
        : 'none';

      const targetDateIso = defaultDate ?? toISODate(new Date());
      const parsed = parseISODate(targetDateIso);

      setTitle('');
      setProjectId(initialProj?.id ?? '');
      setDate(targetDateIso);
      setStartTimeStr(decimalToTimeInput(startH));
      setEndTimeStr(decimalToTimeInput(endH));
      setPriceChoice(defaultChoice);
      setHourlyRateDisplay(
        Math.round(
          convertFromGbp(initialProj?.hourlyRate ?? settings.rates.defaultHourlyRate, currency)
        )
      );
      setFixedPriceDisplay(
        Math.round(
          convertFromGbp(initialProj?.fixedPrice ?? settings.rates.defaultFixedPrice, currency)
        )
      );
      setStatus('scheduled');
      setNotes('');
      setReminderMinutes(settings.calendar.defaultReminderMinutes);
      setIsRecurring(Boolean(defaultRecurring));
      setRecurrenceScope('all');
      setFrequency('weekly');
      setInterval(1);
      setByWeekdays([jsDayToRecurrenceWeekday(parsed.getDay())]);
      setByMonthDay(parsed.getDate());
      setByMonth(parsed.getMonth() + 1);
      setHasEndDate(false);
      setSeriesEndDate(addDays(targetDateIso, 90));
    }

    setSyncToGoogleOnCreate(writableCalendars.length > 0);
    setExportCalendarId(writableCalendars[0]?.id ?? '');
  }, [
    isOpen,
    editingBlock,
    editingSeries,
    defaultDate,
    defaultStartHour,
    defaultEndHour,
    defaultProjectId,
    defaultRecurring,
    activeProjects,
    projects,
    writableCalendars,
    currency,
    settings.calendar.defaultReminderMinutes,
    settings.profile.workStartHour,
    settings.rates.defaultFixedPrice,
    settings.rates.defaultHourlyRate,
    settings.timeBlocks.defaultDurationMinutes,
  ]);

  const handleProjectChange = (nextProjectId: string) => {
    setProjectId(nextProjectId);
    const nextProj = projects.find((p) => p.id === nextProjectId);
    if (nextProj) {
      setPriceChoice(nextProj.billable ? nextProj.billingMode : 'none');
      setHourlyRateDisplay(Math.round(convertFromGbp(nextProj.hourlyRate, currency)));
      setFixedPriceDisplay(Math.round(convertFromGbp(nextProj.fixedPrice, currency)));
    }
  };

  const handleDateChange = (nextIso: string) => {
    setDate(nextIso);
    if (!editingBlock) {
      const parsed = parseISODate(nextIso);
      setByWeekdays((prev) =>
        prev.length <= 1 ? [jsDayToRecurrenceWeekday(parsed.getDay())] : prev
      );
      setByMonthDay(parsed.getDate());
      setByMonth(parsed.getMonth() + 1);
    }
  };

  const startHour = useMemo(() => timeInputToDecimal(startTimeStr), [startTimeStr]);
  const endHour = useMemo(() => timeInputToDecimal(endTimeStr), [endTimeStr]);
  const hasValidRange = endHour > startHour;
  const totalDurationHours = useMemo(
    () => (hasValidRange ? Math.max(1 / 60, endHour - startHour) : 0),
    [endHour, hasValidRange, startHour]
  );

  // Day availability & open booking gaps for selected date
  const dayAvailability = useMemo(() => {
    const dayBlocks = resolvedBlocks.filter(
      (b) => b.date === date && b.id !== editingBlock?.id
    );
    const dayExternal = googleConnected
      ? visibleExternalEvents.filter(
          (ev) => !ev.isAllDay && toISODate(new Date(ev.startUtc)) === date
        )
      : [];
    return getDayAvailabilitySummary(
      date,
      settings.availability,
      dayBlocks,
      dayExternal,
      settings.timeBlocks.bufferMinutes
    );
  }, [
    date,
    editingBlock?.id,
    googleConnected,
    resolvedBlocks,
    settings.availability,
    settings.timeBlocks.bufferMinutes,
    visibleExternalEvents,
  ]);

  const availabilityCheck = useMemo(
    () =>
      hasValidRange
        ? checkAvailabilityConflict(date, startHour, totalDurationHours, settings.availability)
        : { hasIssue: false },
    [date, hasValidRange, settings.availability, startHour, totalDurationHours]
  );

  const overlaps = useMemo(
    () =>
      hasValidRange && settings.calendar.conflictDetection
        ? detectBlockOverlaps(
            date,
            startHour,
            totalDurationHours,
            visibleExternalEvents,
            resolvedBlocks,
            editingBlock?.id
          )
        : { externalConflicts: [], blockConflicts: [] },
    [
      hasValidRange,
      settings.calendar.conflictDetection,
      date,
      startHour,
      totalDurationHours,
      visibleExternalEvents,
      resolvedBlocks,
      editingBlock?.id,
    ]
  );

  const currentRule: RecurrenceRule = useMemo(() => {
    const safeStart = editingSeries && recurrenceScope === 'all' ? editingSeries.rule.startDate : date;
    const base: RecurrenceRule = {
      frequency,
      interval: Math.max(1, Math.min(52, Math.round(interval) || 1)),
      startDate: safeStart,
      ...(hasEndDate && seriesEndDate >= safeStart ? { endDate: seriesEndDate } : {}),
    };
    if (frequency === 'weekly') {
      base.byWeekdays =
        byWeekdays.length > 0
          ? byWeekdays
          : [jsDayToRecurrenceWeekday(parseISODate(safeStart).getDay())];
    } else if (frequency === 'monthly') {
      base.byMonthDay = Math.max(1, Math.min(31, byMonthDay));
    } else {
      base.byMonth = Math.max(1, Math.min(12, byMonth));
      base.byMonthDay = Math.max(1, Math.min(31, byMonthDay));
    }
    return base;
  }, [
    byMonth,
    byMonthDay,
    byWeekdays,
    date,
    editingSeries,
    frequency,
    hasEndDate,
    interval,
    recurrenceScope,
    seriesEndDate,
  ]);

  if (!isOpen) return null;

  const hourlyGbp = convertToGbp(Math.max(0, Number(hourlyRateDisplay) || 0), currency);
  const fixedGbp = convertToGbp(Math.max(0, Number(fixedPriceDisplay) || 0), currency);

  const projectedValueGbp =
    priceChoice === 'none' || !hasValidRange
      ? 0
      : priceChoice === 'fixed'
      ? fixedGbp
      : applyRoundingHours(totalDurationHours, settings.rates.roundingRule) * hourlyGbp;

  const toggleWeekday = (day: RecurrenceWeekday) => {
    setByWeekdays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return WEEKDAY_CODES.filter((code) => prev.includes(code) || code === day);
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !hasValidRange) return;

    const common = {
      title: title.trim(),
      projectId,
      date,
      startHour,
      durationHours: totalDurationHours,
      status,
      billingMode: priceChoice === 'none' ? undefined : priceChoice,
      hourlyRateOverride:
        priceChoice === 'hourly' ? Math.round(hourlyGbp * 100) / 100 : undefined,
      fixedPrice: priceChoice === 'fixed' ? Math.round(fixedGbp * 100) / 100 : undefined,
      notes: notes.trim() || undefined,
      reminderMinutes: Math.max(0, Number(reminderMinutes) || 0),
    };

    if (editingBlock) {
      if (editingBlock.seriesId) {
        editRecurringOccurrence(editingBlock, recurrenceScope, {
          ...common,
          rule: recurrenceScope !== 'single' ? currentRule : undefined,
        });
      } else {
        updateTimeBlock(editingBlock.id, common);
      }
      onClose();
      return;
    }

    const chosenCalendarId =
      googleConnected && syncToGoogleOnCreate && exportCalendarId
        ? exportCalendarId
        : undefined;

    if (isRecurring) {
      addRecurringSeries(
        {
          title: common.title,
          projectId: common.projectId,
          startHour: common.startHour,
          durationHours: common.durationHours,
          billingMode: common.billingMode,
          hourlyRateOverride: common.hourlyRateOverride,
          fixedPrice: common.fixedPrice,
          notes: common.notes,
          reminderMinutes: common.reminderMinutes,
          rule: currentRule,
        },
        chosenCalendarId
      );
    } else {
      addTimeBlock(common, chosenCalendarId);
    }
    onClose();
  };

  const handleExportToGoogle = async () => {
    if (!editingBlock || !exportCalendarId || editingBlock.isRecurringVirtual) return;
    setIsExporting(true);
    try {
      await exportBlockToGoogle(editingBlock.id, exportCalendarId);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google Calendar export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadIcs = () => {
    if (!editingBlock) return;
    const ics = editingSeries
      ? buildIcsCalendar(
          [],
          [editingSeries],
          projects,
          settings.profile.timezone,
          settings.privacy.stripCalendarDescriptions
        )
      : buildIcsCalendar(
          [editingBlock],
          [],
          projects,
          settings.profile.timezone,
          settings.privacy.stripCalendarDescriptions
        );
    const slug = editingBlock.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    downloadIcsFile(`xflow-${slug || 'block'}.ics`, ics);
    showToast('Downloaded .ics file for Outlook / iCloud');
  };

  const handleDelete = () => {
    if (!editingBlock) return;
    if (editingBlock.seriesId) {
      deleteRecurringOccurrence(editingBlock, recurrenceScope);
      onClose();
      return;
    }
    if (editingBlock.externalSync && googleConnected) {
      onClose();
      requestDeleteGoogleBlock(editingBlock.id);
    } else {
      deleteTimeBlock(editingBlock.id);
      onClose();
    }
  };

  const showRecurrenceControls = editingBlock
    ? Boolean(editingBlock.seriesId) && recurrenceScope !== 'single'
    : isRecurring;

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="block-modal-title"
    >
      <div className="animate-modal-in glass-panel w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-6 sm:p-7">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <h2 id="block-modal-title" className="text-xl font-semibold text-white">
              {editingBlock
                ? editingBlock.seriesId
                  ? 'Edit Recurring Booking'
                  : 'Edit Time Block'
                : 'Schedule Time'}
            </h2>
            {editingSeries && (
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                {formatRecurrenceSummary(editingSeries.rule)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close form"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#A1A1AA] transition-all duration-150 hover:bg-white/10 hover:text-white active:scale-[0.94]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Edit scope picker when editing an existing recurring occurrence */}
          {editingBlock?.seriesId && (
            <div className="rounded-2xl border border-white/15 bg-white/[0.04] p-3.5 space-y-2">
              <span className="block text-xs font-medium text-[#A1A1AA]">
                Apply edits or delete to
              </span>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/10 bg-[#09090B]/90 p-1">
                {(
                  [
                    { id: 'single', label: 'This only' },
                    { id: 'future', label: 'This & future' },
                    { id: 'all', label: 'All events' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRecurrenceScope(opt.id)}
                    className={`min-h-[36px] rounded-lg px-2 text-xs font-medium transition-all duration-150 ${
                      recurrenceScope === opt.id
                        ? 'bg-white text-[#09090B]'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 1. Task / Title */}
          <div>
            <label htmlFor="block-title" className="block text-sm font-medium text-white">
              What are you working on?
            </label>
            <input
              id="block-title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Design sprint, Study session, Client call"
              className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white placeholder-[#71717A] outline-none transition-colors focus:border-white"
            />
          </div>

          {/* 2. Project & Standard Calendar Date Picker */}
          <div className="space-y-4">
            <div>
              <label htmlFor="block-project" className="block text-sm font-medium text-white">
                Project (optional)
              </label>
              <select
                id="block-project"
                value={projectId}
                onChange={(e) => handleProjectChange(e.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white outline-none transition-colors focus:border-white"
              >
                <option value="" className="bg-[#111114] text-white">
                  No project
                </option>
                {activeProjects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#111114] text-white">
                    {p.name}
                    {p.client ? ` — ${p.client}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <CalendarDatePicker
              label="Day"
              value={date}
              onChange={handleDateChange}
              weekStartDay={settings.profile.weekStartDay}
              availability={settings.availability}
            />
          </div>

          {/* Day Availability & Open Booking Gaps */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-white">
                {DAY_KEY_LABELS[dayAvailability.dayKey].full} Availability
              </span>
              <span className="font-mono text-[#A1A1AA] tabular-nums">
                {dayAvailability.enabled
                  ? `${formatTimeDecimal(dayAvailability.windowStart)} – ${formatTimeDecimal(
                      dayAvailability.windowEnd
                    )} · ${formatHours(dayAvailability.openHours)} open`
                  : 'Marked unavailable'}
              </span>
            </div>

            {dayAvailability.enabled && dayAvailability.openSlots.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-[#71717A]">
                  Tap an open slot to fill Start &amp; End time:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {dayAvailability.openSlots.slice(0, 4).map((slot, idx) => (
                    <button
                      key={`${slot.startHour}-${idx}`}
                      type="button"
                      onClick={() => {
                        setStartTimeStr(decimalToTimeInput(slot.startHour));
                        setEndTimeStr(decimalToTimeInput(Math.min(23.98, slot.endHour)));
                      }}
                      className="rounded-xl border border-white/15 bg-[#09090B]/80 px-2.5 py-1.5 font-mono text-[11px] text-white transition-all hover:border-white hover:bg-white hover:text-[#09090B] active:scale-[0.96]"
                    >
                      {formatTimeDecimal(slot.startHour)} – {formatTimeDecimal(slot.endHour)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 3. Free-Form Start Time + End Time + Pricing */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="block-start-time" className="block text-xs font-medium text-[#A1A1AA]">
                  Start Time
                </label>
                <input
                  id="block-start-time"
                  type="time"
                  required
                  value={startTimeStr}
                  onChange={(e) => setStartTimeStr(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3.5 py-2.5 font-mono text-base text-white outline-none transition-colors focus:border-white"
                />
              </div>

              <div>
                <label htmlFor="block-end-time" className="block text-xs font-medium text-[#A1A1AA]">
                  End Time
                </label>
                <input
                  id="block-end-time"
                  type="time"
                  required
                  value={endTimeStr}
                  onChange={(e) => setEndTimeStr(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3.5 py-2.5 font-mono text-base text-white outline-none transition-colors focus:border-white"
                />
              </div>
            </div>

            {!hasValidRange && (
              <p className="text-xs font-medium text-white/90">
                End time must be after start time.
              </p>
            )}

            {/* Pricing Mode: None / Hourly / Fixed Price */}
            <div className="space-y-3 border-t border-white/10 pt-3">
              <div>
                <span className="block text-xs font-medium text-[#A1A1AA]">Pricing</span>
                <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#09090B]/80 p-1">
                  {(
                    [
                      { id: 'none', label: 'Free' },
                      { id: 'hourly', label: 'Hourly' },
                      { id: 'fixed', label: 'Fixed Price' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPriceChoice(opt.id)}
                      className={`min-h-[36px] rounded-lg text-xs font-medium transition-all duration-150 ${
                        priceChoice === opt.id
                          ? 'bg-white text-[#09090B]'
                          : 'text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {priceChoice === 'hourly' && (
                <div>
                  <label
                    htmlFor="block-hourly-rate"
                    className="block text-xs font-medium text-[#A1A1AA]"
                  >
                    Hourly Rate ({currencyMeta.symbol}/hr)
                  </label>
                  <input
                    id="block-hourly-rate"
                    type="number"
                    min={0}
                    step={5}
                    value={hourlyRateDisplay}
                    onChange={(e) => setHourlyRateDisplay(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3.5 py-2 font-mono text-base text-white outline-none focus:border-white"
                  />
                </div>
              )}

              {priceChoice === 'fixed' && (
                <div>
                  <label
                    htmlFor="block-fixed-price"
                    className="block text-xs font-medium text-[#A1A1AA]"
                  >
                    Fixed Work Price ({currencyMeta.symbol})
                  </label>
                  <input
                    id="block-fixed-price"
                    type="number"
                    min={0}
                    step={10}
                    value={fixedPriceDisplay}
                    onChange={(e) => setFixedPriceDisplay(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3.5 py-2 font-mono text-base text-white outline-none focus:border-white"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5 text-sm text-[#A1A1AA] tabular-nums">
              <span>
                {formatTimeDecimal(startHour)} – {formatTimeDecimal(endHour)}
                <span className="mx-1.5 text-[#71717A]">·</span>
                <span className="font-mono text-white">
                  {hasValidRange ? formatHours(totalDurationHours) : '0m'}
                </span>
              </span>
              {priceChoice !== 'none' ? (
                <span className="font-mono font-semibold text-white">
                  {formatCurrency(projectedValueGbp, currency)}
                  {priceChoice === 'fixed' ? ' fixed' : ''}
                </span>
              ) : (
                <span className="text-xs text-[#71717A]">Personal</span>
              )}
            </div>
          </div>

          {/* 4. Recurring Booking Controls */}
          {!editingBlock && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Repeat className="h-4 w-4 text-white" />
                  <div>
                    <p className="text-sm font-medium text-white">Repeat Booking</p>
                    <p className="text-xs text-[#A1A1AA]">
                      Weekly, monthly, or yearly schedule rule
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isRecurring}
                  onClick={() => setIsRecurring((v) => !v)}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${
                    isRecurring ? 'bg-white' : 'bg-[#27272A]'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full transition-transform duration-200 ${
                      isRecurring ? 'translate-x-6 bg-[#09090B]' : 'translate-x-1 bg-white'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {showRecurrenceControls && (
            <div className="animate-fade-up rounded-2xl border border-white/15 bg-white/[0.03] p-4 space-y-4">
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#09090B]/90 p-1">
                {(['weekly', 'monthly', 'yearly'] as const).map((freq) => (
                  <button
                    key={freq}
                    type="button"
                    onClick={() => setFrequency(freq)}
                    className={`min-h-[36px] rounded-lg text-xs font-medium capitalize transition-all ${
                      frequency === freq
                        ? 'bg-white text-[#09090B]'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {freq}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA]">
                    Every ({frequency === 'weekly' ? 'weeks' : frequency === 'monthly' ? 'months' : 'years'})
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={52}
                    value={interval}
                    onChange={(e) => setInterval(Math.max(1, Math.min(52, Number(e.target.value) || 1)))}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3.5 py-2 font-mono text-sm text-white outline-none focus:border-white"
                  />
                </div>

                {frequency === 'monthly' && (
                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA]">Day of Month</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={byMonthDay}
                      onChange={(e) =>
                        setByMonthDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))
                      }
                      className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3.5 py-2 font-mono text-sm text-white outline-none focus:border-white"
                    />
                  </div>
                )}

                {frequency === 'yearly' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-[#A1A1AA]">Month</label>
                      <select
                        value={byMonth}
                        onChange={(e) => setByMonth(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-2.5 py-2 text-sm text-white outline-none focus:border-white"
                      >
                        {MONTH_SHORT_NAMES.map((mName, idx) => (
                          <option key={mName} value={idx + 1} className="bg-[#111114]">
                            {mName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#A1A1AA]">Day</label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={byMonthDay}
                        onChange={(e) =>
                          setByMonthDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))
                        }
                        className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3 py-2 font-mono text-sm text-white outline-none focus:border-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {frequency === 'weekly' && (
                <div>
                  <span className="block text-xs font-medium text-[#A1A1AA]">Repeat on</span>
                  <div className="mt-2 grid grid-cols-7 gap-1.5">
                    {WEEKDAY_CODES.map((code) => {
                      const active = byWeekdays.includes(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => toggleWeekday(code)}
                          className={`min-h-[38px] rounded-xl border text-xs font-medium transition-all ${
                            active
                              ? 'border-white bg-white text-[#09090B]'
                              : 'border-white/12 bg-[#09090B]/80 text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {WEEKDAY_SHORT_LABELS[code]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-2 border-t border-white/10 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A1A1AA]">End Date</span>
                  <button
                    type="button"
                    onClick={() => setHasEndDate((v) => !v)}
                    className="text-xs font-medium text-white underline underline-offset-4 hover:opacity-80"
                  >
                    {hasEndDate ? 'No end date' : 'Set end date'}
                  </button>
                </div>

                {hasEndDate && (
                  <CalendarDatePicker
                    value={seriesEndDate}
                    onChange={setSeriesEndDate}
                    weekStartDay={settings.profile.weekStartDay}
                  />
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-[#09090B]/80 px-3.5 py-2.5">
                <p className="text-xs font-medium text-white">
                  {formatRecurrenceSummary(currentRule)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#71717A]">
                  {toRRuleString(currentRule)}
                </p>
              </div>
            </div>
          )}

          {/* 5. Status Picker */}
          {(!isRecurring || editingBlock) && (
            <div>
              <span className="block text-sm font-medium text-white">Status</span>
              <div className="mt-2 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#09090B]/80 p-1">
                {(
                  [
                    { id: 'scheduled', label: 'Upcoming' },
                    { id: 'in_progress', label: 'Active' },
                    { id: 'completed', label: 'Earned' },
                  ] as const
                ).map((opt) => {
                  const active = status === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStatus(opt.id)}
                      className={`min-h-[40px] rounded-xl text-sm font-medium transition-all duration-150 active:scale-[0.97] ${
                        active ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. Reminder & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="block-reminder" className="block text-sm font-medium text-white">
                Reminder (min)
              </label>
              <input
                id="block-reminder"
                type="number"
                min={0}
                max={120}
                value={reminderMinutes}
                onChange={(e) =>
                  setReminderMinutes(Math.max(0, Math.min(120, Number(e.target.value))))
                }
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none transition-colors focus:border-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="block-notes" className="block text-sm font-medium text-white">
                Notes (optional)
              </label>
              <input
                id="block-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any helpful note..."
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white placeholder-[#71717A] outline-none transition-colors focus:border-white"
              />
            </div>
          </div>

          {/* Availability & Overlap Warnings */}
          {(availabilityCheck.hasIssue ||
            overlaps.blockConflicts.length > 0 ||
            overlaps.externalConflicts.length > 0) && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-white/25 bg-white/[0.06] px-4 py-3 text-sm text-white/90">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-white" />
              <div className="space-y-0.5 text-xs sm:text-sm">
                {availabilityCheck.hasIssue && <p>{availabilityCheck.reason}</p>}
                {overlaps.blockConflicts.length > 0 && (
                  <p>
                    Overlaps with{' '}
                    <span className="font-semibold">{overlaps.blockConflicts[0].title}</span>
                  </p>
                )}
                {overlaps.externalConflicts.length > 0 && (
                  <p>
                    Busy on Google Calendar:{' '}
                    <span className="font-semibold">{overlaps.externalConflicts[0].title}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Google Calendar Auto-Push on Create */}
          {!editingBlock && googleConnected && writableCalendars.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#09090B]/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CalendarPlus className="h-4 w-4 text-white" />
                  <span className="text-sm font-medium text-white">
                    Push to Google Calendar
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={syncToGoogleOnCreate}
                  onClick={() => setSyncToGoogleOnCreate((v) => !v)}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${
                    syncToGoogleOnCreate ? 'bg-white' : 'bg-[#27272A]'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full transition-transform duration-200 ${
                      syncToGoogleOnCreate ? 'translate-x-6 bg-[#09090B]' : 'translate-x-1 bg-white'
                    }`}
                  />
                </button>
              </div>

              {syncToGoogleOnCreate && (
                <select
                  value={exportCalendarId}
                  onChange={(e) => setExportCalendarId(e.target.value)}
                  aria-label="Target Google Calendar"
                  className="w-full rounded-xl border border-white/15 bg-[#111114] px-3 py-2 text-xs text-white outline-none"
                >
                  {writableCalendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Calendar Actions when Editing */}
          {editingBlock && (
            <div className="rounded-2xl border border-white/10 bg-[#09090B]/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#A1A1AA]">
                  Calendar Export (Local / Outlook / iCloud)
                </span>
                <button
                  type="button"
                  onClick={handleDownloadIcs}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/20 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white hover:text-[#09090B]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .ics
                </button>
              </div>

              {googleConnected && !editingBlock.isRecurringVirtual && (
                <div className="border-t border-white/10 pt-3">
                  {editingBlock.externalSync ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[#A1A1AA]">Linked to Google Calendar</span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          requestPushGoogleUpdate(editingBlock.id);
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/20 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white hover:text-[#09090B] active:scale-[0.97]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Push Update
                      </button>
                    </div>
                  ) : writableCalendars.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={exportCalendarId}
                        onChange={(e) => setExportCalendarId(e.target.value)}
                        aria-label="Target Google Calendar"
                        className="flex-1 min-w-[140px] rounded-xl border border-white/15 bg-[#111114] px-3 py-2 text-xs text-white outline-none"
                      >
                        {writableCalendars.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={handleExportToGoogle}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/20 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white hover:text-[#09090B] disabled:opacity-50 active:scale-[0.97]"
                      >
                        <UploadCloud className="h-3.5 w-3.5" />
                        {isExporting ? 'Exporting...' : 'Export to Google'}
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-4">
            {editingBlock ? (
              <button
                type="button"
                onClick={handleDelete}
                aria-label="Delete time block"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-white/15 px-4 py-2 text-sm font-medium text-[#A1A1AA] transition-colors hover:border-white/35 hover:text-white active:scale-[0.97]"
              >
                <Trash2 className="h-4 w-4" />
                {editingBlock.seriesId && recurrenceScope === 'single'
                  ? 'Skip Day'
                  : 'Delete'}
              </button>
            ) : (
              <span />
            )}

            <button
              type="submit"
              disabled={!hasValidRange}
              className="min-h-[46px] rounded-2xl bg-white px-6 py-2.5 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 disabled:opacity-40 active:scale-[0.97]"
            >
              {editingBlock
                ? 'Save Changes'
                : isRecurring
                ? 'Create Recurring'
                : 'Add Block'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
