import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Trash2, UploadCloud, X } from 'lucide-react';
import { useXFlow } from '../../context/XFlowContext';
import { detectBlockOverlaps } from '../../lib/calendarSync';
import { BillingMode, BlockStatus, TimeBlock } from '../../types/xflow';
import {
  applyRoundingHours,
  convertFromGbp,
  convertToGbp,
  CURRENCY_META,
  decimalToTimeInput,
  durationToHoursMinutes,
  formatCurrency,
  formatHours,
  formatTimeDecimal,
  timeInputToDecimal,
  toISODate,
} from '../../utils/formatters';

interface TimeBlockModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingBlock: TimeBlock | null;
  defaultDate?: string;
  defaultStartHour?: number;
}

type BlockPriceChoice = 'none' | BillingMode;

export const TimeBlockModal: React.FC<TimeBlockModalProps> = ({
  isOpen,
  onClose,
  editingBlock,
  defaultDate,
  defaultStartHour,
}) => {
  const {
    projects,
    timeBlocks,
    settings,
    visibleExternalEvents,
    googleConnected,
    calendarSources,
    addTimeBlock,
    updateTimeBlock,
    deleteTimeBlock,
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

  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [date, setDate] = useState(toISODate(new Date()));
  const [startTimeStr, setStartTimeStr] = useState('09:00');
  const [durationHrs, setDurationHrs] = useState(1);
  const [durationMins, setDurationMins] = useState(0);
  const [priceChoice, setPriceChoice] = useState<BlockPriceChoice>('none');
  const [hourlyRateDisplay, setHourlyRateDisplay] = useState(0);
  const [fixedPriceDisplay, setFixedPriceDisplay] = useState(0);
  const [status, setStatus] = useState<BlockStatus>('scheduled');
  const [notes, setNotes] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState(10);
  const [exportCalendarId, setExportCalendarId] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingBlock) {
      const proj = projects.find((p) => p.id === editingBlock.projectId);
      const { hours, minutes } = durationToHoursMinutes(editingBlock.durationHours);
      const resolvedChoice: BlockPriceChoice = editingBlock.billingMode
        ? editingBlock.billingMode
        : proj?.billable
        ? proj.billingMode
        : 'none';
      const hourlyGbp =
        editingBlock.hourlyRateOverride ?? proj?.hourlyRate ?? settings.rates.defaultHourlyRate;
      const fixedGbp =
        editingBlock.fixedPrice ?? proj?.fixedPrice ?? settings.rates.defaultFixedPrice;

      setTitle(editingBlock.title);
      setProjectId(editingBlock.projectId);
      setDate(editingBlock.date);
      setStartTimeStr(decimalToTimeInput(editingBlock.startHour));
      setDurationHrs(hours);
      setDurationMins(minutes);
      setPriceChoice(resolvedChoice);
      setHourlyRateDisplay(Math.round(convertFromGbp(hourlyGbp, currency)));
      setFixedPriceDisplay(Math.round(convertFromGbp(fixedGbp, currency)));
      setStatus(editingBlock.status);
      setNotes(editingBlock.notes ?? '');
      setReminderMinutes(editingBlock.reminderMinutes ?? settings.calendar.defaultReminderMinutes);
    } else {
      const initialProj = activeProjects[0];
      const defaultDur = durationToHoursMinutes(settings.timeBlocks.defaultDurationMinutes / 60);
      const defaultChoice: BlockPriceChoice = initialProj
        ? initialProj.billable
          ? initialProj.billingMode
          : 'none'
        : settings.rates.defaultHourlyRate > 0
        ? 'hourly'
        : settings.rates.defaultFixedPrice > 0
        ? 'fixed'
        : 'none';

      setTitle('');
      setProjectId(initialProj?.id ?? '');
      setDate(defaultDate ?? toISODate(new Date()));
      setStartTimeStr(decimalToTimeInput(defaultStartHour ?? settings.profile.workStartHour));
      setDurationHrs(defaultDur.hours);
      setDurationMins(defaultDur.minutes);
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
    }
    setExportCalendarId(writableCalendars[0]?.id ?? '');
  }, [
    isOpen,
    editingBlock,
    defaultDate,
    defaultStartHour,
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

  const startHour = useMemo(() => timeInputToDecimal(startTimeStr), [startTimeStr]);

  const totalDurationHours = useMemo(() => {
    const safeH = Math.max(0, Math.min(24, Number(durationHrs) || 0));
    const safeM = Math.max(0, Math.min(59, Number(durationMins) || 0));
    return Math.max(1 / 60, safeH + safeM / 60);
  }, [durationHrs, durationMins]);

  const overlaps = useMemo(
    () =>
      settings.calendar.conflictDetection
        ? detectBlockOverlaps(
            date,
            startHour,
            totalDurationHours,
            visibleExternalEvents,
            timeBlocks,
            editingBlock?.id
          )
        : { externalConflicts: [], blockConflicts: [] },
    [
      settings.calendar.conflictDetection,
      date,
      startHour,
      totalDurationHours,
      visibleExternalEvents,
      timeBlocks,
      editingBlock?.id,
    ]
  );

  if (!isOpen) return null;

  const hourlyGbp = convertToGbp(Math.max(0, Number(hourlyRateDisplay) || 0), currency);
  const fixedGbp = convertToGbp(Math.max(0, Number(fixedPriceDisplay) || 0), currency);

  const projectedValueGbp =
    priceChoice === 'none'
      ? 0
      : priceChoice === 'fixed'
      ? fixedGbp
      : applyRoundingHours(totalDurationHours, settings.rates.roundingRule) * hourlyGbp;

  const endHour = startHour + totalDurationHours;
  const hasValidDuration =
    (Number(durationHrs) || 0) > 0 || (Number(durationMins) || 0) > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !hasValidDuration) return;

    const payload: Omit<TimeBlock, 'id'> = {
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
      updateTimeBlock(editingBlock.id, payload);
    } else {
      addTimeBlock(payload);
    }
    onClose();
  };

  const handleExportToGoogle = async () => {
    if (!editingBlock || !exportCalendarId) return;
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

  const handleDelete = () => {
    if (!editingBlock) return;
    if (editingBlock.externalSync && googleConnected) {
      onClose();
      requestDeleteGoogleBlock(editingBlock.id);
    } else {
      deleteTimeBlock(editingBlock.id);
      onClose();
    }
  };

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="block-modal-title"
    >
      <div className="animate-modal-in glass-panel w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-6 sm:p-7">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <h2 id="block-modal-title" className="text-xl font-semibold text-white">
            {editingBlock ? 'Edit Time Block' : 'Schedule Time'}
          </h2>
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
              placeholder="e.g. Design sprint, Study session, Client task"
              className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white placeholder-[#71717A] outline-none transition-colors focus:border-white"
            />
          </div>

          {/* 2. Optional Project & Day */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="block-date" className="block text-sm font-medium text-white">
                Which day?
              </label>
              <input
                id="block-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white outline-none transition-colors focus:border-white"
              />
            </div>
          </div>

          {/* 3. Custom Start Time + Hours & Minutes + Pricing */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                <label htmlFor="block-hours" className="block text-xs font-medium text-[#A1A1AA]">
                  Hours
                </label>
                <input
                  id="block-hours"
                  type="number"
                  min={0}
                  max={24}
                  value={durationHrs}
                  onChange={(e) => setDurationHrs(Math.max(0, Math.min(24, Number(e.target.value))))}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3.5 py-2.5 font-mono text-base text-white outline-none transition-colors focus:border-white"
                />
              </div>

              <div>
                <label htmlFor="block-minutes" className="block text-xs font-medium text-[#A1A1AA]">
                  Minutes
                </label>
                <input
                  id="block-minutes"
                  type="number"
                  min={0}
                  max={59}
                  value={durationMins}
                  onChange={(e) =>
                    setDurationMins(Math.max(0, Math.min(59, Number(e.target.value))))
                  }
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#09090B]/90 px-3.5 py-2.5 font-mono text-base text-white outline-none transition-colors focus:border-white"
                />
              </div>
            </div>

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
                <span className="font-mono text-white">{formatHours(totalDurationHours)}</span>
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

          {/* 4. Status Picker */}
          <div>
            <span className="block text-sm font-medium text-white">Status</span>
            <div className="mt-2 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#09090B]/80 p-1">
              {(
                [
                  { id: 'scheduled', label: 'Upcoming' },
                  { id: 'in_progress', label: 'Active' },
                  { id: 'completed', label: 'Done' },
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

          {/* 5. Reminder & Notes */}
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

          {/* Overlap Warnings */}
          {(overlaps.blockConflicts.length > 0 || overlaps.externalConflicts.length > 0) && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-white/25 bg-white/[0.06] px-4 py-3 text-sm text-white/90">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-white" />
              <div className="space-y-0.5">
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

          {/* Google Calendar Sync (when connected & editing) */}
          {editingBlock && googleConnected && (
            <div className="rounded-2xl border border-white/10 bg-[#09090B]/70 p-4">
              {editingBlock.externalSync ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-[#A1A1AA]">Linked to Google Calendar</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      requestPushGoogleUpdate(editingBlock.id);
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/20 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white hover:text-[#09090B] active:scale-[0.97]"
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
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/20 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white hover:text-[#09090B] disabled:opacity-50 active:scale-[0.97]"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    {isExporting ? 'Exporting...' : 'Export to Google'}
                  </button>
                </div>
              ) : null}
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
                Delete
              </button>
            ) : (
              <span />
            )}

            <button
              type="submit"
              disabled={!hasValidDuration}
              className="min-h-[46px] rounded-2xl bg-white px-6 py-2.5 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 disabled:opacity-40 active:scale-[0.97]"
            >
              {editingBlock ? 'Save Block' : 'Add Block'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
