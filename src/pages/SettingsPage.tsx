import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Bell,
  Briefcase,
  Calendar,
  CalendarClock,
  ChevronRight,
  Clock,
  Coins,
  Database,
  Download,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Palette,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Repeat,
  ShieldCheck,
  TrendingUp,
  Upload,
  User,
} from 'lucide-react';
import { ProjectModal } from '../components/modals/ProjectModal';
import { useXFlow } from '../context/XFlowContext';
import { buildIcsCalendar, downloadIcsFile } from '../lib/icsExport';
import {
  CurrencyCode,
  DayOfWeekKey,
  FontScale,
  GlassIntensity,
  Project,
  RoundingRule,
} from '../types/xflow';
import {
  DAY_KEY_LABELS,
  ORDERED_DAYS_MONDAY,
  ORDERED_DAYS_SUNDAY,
} from '../utils/availability';
import {
  computeBlockValueGbp,
  convertFromGbp,
  convertToGbp,
  CURRENCY_META,
  decimalToTimeInput,
  formatCurrency,
  formatHours,
  formatTimeDecimal,
  timeInputToDecimal,
  toISODate,
} from '../utils/formatters';

export type SettingsSectionId =
  | 'profile'
  | 'rates'
  | 'availability'
  | 'projects'
  | 'calendar'
  | 'timeblocks'
  | 'earnings'
  | 'notifications'
  | 'appearance'
  | 'data'
  | 'integrations'
  | 'account'
  | 'privacy';

interface SettingsPageProps {
  initialSection?: SettingsSectionId;
  onBack?: () => void;
  onOpenRecurringForProject?: (projectId: string) => void;
}

const SECTIONS: Array<{
  id: SettingsSectionId;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'profile', title: 'Profile', subtitle: 'Name, timezone & hours', icon: User },
  { id: 'rates', title: 'Rates & Currency', subtitle: 'GBP default & conversion', icon: Coins },
  {
    id: 'availability',
    title: 'Availability',
    subtitle: 'Weekly hours & open slots',
    icon: CalendarClock,
  },
  { id: 'projects', title: 'Clients & Projects', subtitle: 'Hourly, fixed & recurring', icon: Briefcase },
  { id: 'calendar', title: 'Calendar & Sync', subtitle: 'Google & .ics calendar', icon: Calendar },
  { id: 'timeblocks', title: 'Time Blocks', subtitle: 'Durations & buffers', icon: Clock },
  { id: 'earnings', title: 'Earnings', subtitle: 'Goals & invoice info', icon: TrendingUp },
  { id: 'notifications', title: 'Notifications', subtitle: 'Reminders & alerts', icon: Bell },
  { id: 'appearance', title: 'Appearance', subtitle: 'Font size & glass', icon: Palette },
  { id: 'data', title: 'Data & Export', subtitle: 'CSV, JSON, .ics & reset', icon: Database },
  { id: 'integrations', title: 'Integrations', subtitle: 'Webhooks & exports', icon: Plug },
  { id: 'account', title: 'Account & Security', subtitle: 'Google identity & session', icon: Lock },
  { id: 'privacy', title: 'Privacy', subtitle: 'Open-source & local-first', icon: ShieldCheck },
];

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const ToggleRow: React.FC<{
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
  <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3.5">
    <div>
      <p className="text-sm font-medium text-white">{label}</p>
      <p className="mt-0.5 text-xs text-[#A1A1AA]">{description}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${
        checked ? 'bg-white' : 'bg-[#27272A]'
      }`}
    >
      <span
        className={`block h-5 w-5 rounded-full transition-transform duration-200 ${
          checked ? 'translate-x-6 bg-[#09090B]' : 'translate-x-1 bg-white'
        }`}
      />
    </button>
  </div>
);

export const SettingsPage: React.FC<SettingsPageProps> = ({
  initialSection,
  onBack,
  onOpenRecurringForProject,
}) => {
  const {
    authUser,
    projects,
    timeBlocks,
    recurringSeries,
    monthlyGoal,
    settings,
    accountEmail,
    accountName,
    googleConnected,
    googleEmail,
    calendarSources,
    isSyncingGoogle,
    updateSettings,
    setMonthlyGoal,
    toggleArchiveProject,
    connectGoogleCalendar,
    disconnectGoogleCalendar,
    syncGoogleCalendar,
    toggleCalendarVisibility,
    exportWorkspaceJson,
    importWorkspaceState,
    clearAllWorkspaceData,
    signInWithGoogle,
    signOutUser,
    deleteUserAccount,
    showToast,
  } = useXFlow();

  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    initialSection ?? 'rates'
  );
  const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(Boolean(initialSection));

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
      setMobileShowDetail(true);
    }
  }, [initialSection]);

  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteAcct, setConfirmDeleteAcct] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currency = settings.rates.currency;
  const currencyMeta = CURRENCY_META[currency];

  const handleSelectSection = (id: SettingsSectionId) => {
    setActiveSection(id);
    setMobileShowDetail(true);
  };

  const handleExportCsv = () => {
    const projectMap = new Map(projects.map((p) => [p.id, p]));
    const header = [
      'Date',
      'Title',
      'Client',
      'Project',
      'Start',
      'Duration (hrs)',
      'Billing Mode',
      `Amount (${currency})`,
      'Status',
    ];
    const rows = timeBlocks.map((b) => {
      const p = projectMap.get(b.projectId);
      const valGbp = computeBlockValueGbp(b, p, settings.rates.roundingRule);
      const converted = Math.round(convertFromGbp(valGbp, currency) * 100) / 100;
      const mode = !p?.billable
        ? 'non-billable'
        : b.billingMode ?? p.billingMode ?? 'hourly';
      return [
        b.date,
        `"${b.title.replace(/"/g, '""')}"`,
        `"${(p?.client ?? '').replace(/"/g, '""')}"`,
        `"${(p?.name ?? '').replace(/"/g, '""')}"`,
        formatTimeDecimal(b.startHour),
        b.durationHours.toFixed(2),
        mode,
        converted.toFixed(2),
        b.status,
      ].join(',');
    });
    triggerDownload(
      `xflow-export-${new Date().toISOString().slice(0, 10)}.csv`,
      [header.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8;'
    );
    showToast('Exported CSV file');
  };

  const handleExportJson = () => {
    triggerDownload(
      `xflow-backup-${new Date().toISOString().slice(0, 10)}.json`,
      exportWorkspaceJson(),
      'application/json'
    );
    showToast('Downloaded JSON backup');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importWorkspaceState(String(reader.result ?? ''));
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not restore backup');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportIcs = () => {
    const ics = buildIcsCalendar(
      timeBlocks,
      recurringSeries,
      projects,
      settings.profile.timezone,
      settings.privacy.stripCalendarDescriptions
    );
    downloadIcsFile(`xflow-schedule-${toISODate(new Date())}.ics`, ics);
    showToast('Downloaded .ics calendar file');
  };

  const handleGoogleAccountSignIn = async () => {
    setAuthBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google sign-in cancelled');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDayAvailabilityChange = (
    dayKey: DayOfWeekKey,
    patch: { enabled?: boolean; startHour?: number; endHour?: number }
  ) => {
    const current = settings.availability[dayKey] ?? {
      enabled: false,
      startHour: 9,
      endHour: 17,
    };
    const next = { ...current, ...patch };
    if (next.endHour <= next.startHour) {
      next.endHour = Math.min(23.75, next.startHour + 1);
    }
    updateSettings('availability', { [dayKey]: next });
  };

  const renderSectionContent = () => {
    switch (activeSection) {
      case 'profile':
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-white">Display Name</label>
                <input
                  type="text"
                  value={settings.profile.name}
                  onChange={(e) => updateSettings('profile', { name: e.target.value })}
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white">Avatar Initials</label>
                <input
                  type="text"
                  maxLength={3}
                  value={settings.profile.avatarInitials}
                  onChange={(e) =>
                    updateSettings('profile', { avatarInitials: e.target.value.toUpperCase() })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-center font-mono text-base uppercase text-white outline-none focus:border-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-white">Timezone</label>
                <input
                  type="text"
                  value={settings.profile.timezone}
                  onChange={(e) => updateSettings('profile', { timezone: e.target.value })}
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-sm text-white outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white">Language</label>
                <select
                  value={settings.profile.language}
                  onChange={(e) => updateSettings('profile', { language: e.target.value })}
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white outline-none focus:border-white"
                >
                  <option value="English (UK)" className="bg-[#111114]">English (UK)</option>
                  <option value="English (US)" className="bg-[#111114]">English (US)</option>
                  <option value="Deutsch" className="bg-[#111114]">Deutsch</option>
                  <option value="Français" className="bg-[#111114]">Français</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-white">Week Starts On</label>
                <select
                  value={settings.profile.weekStartDay}
                  onChange={(e) =>
                    updateSettings('profile', {
                      weekStartDay: e.target.value as 'monday' | 'sunday',
                    })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white outline-none focus:border-white"
                >
                  <option value="monday" className="bg-[#111114]">Monday</option>
                  <option value="sunday" className="bg-[#111114]">Sunday</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-white">Work Starts</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={settings.profile.workStartHour}
                  onChange={(e) =>
                    updateSettings('profile', { workStartHour: Number(e.target.value) })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white">Work Ends</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={settings.profile.workEndHour}
                  onChange={(e) =>
                    updateSettings('profile', { workEndHour: Number(e.target.value) })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>
            </div>
          </div>
        );

      case 'rates':
        return (
          <div className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-white">Display Currency</label>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                All prices and earnings across xflow convert automatically to your selected currency.
              </p>
              <div className="mt-3 grid grid-cols-3 sm:grid-cols-6 gap-2">
                {(Object.keys(CURRENCY_META) as CurrencyCode[]).map((code) => {
                  const meta = CURRENCY_META[code];
                  const active = currency === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        updateSettings('rates', { currency: code });
                        showToast(`Currency switched to ${code}`);
                      }}
                      className={`min-h-[48px] rounded-2xl border px-3 py-2 text-center transition-all duration-150 active:scale-[0.96] ${
                        active
                          ? 'border-white bg-white text-[#09090B]'
                          : 'border-white/12 bg-white/[0.03] text-white hover:border-white/30'
                      }`}
                    >
                      <div className="font-mono text-base font-semibold">{meta.symbol}</div>
                      <div className="text-[11px] opacity-75">{code}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-white">
                  Default Hourly Rate ({currencyMeta.symbol})
                </label>
                <input
                  type="number"
                  min={0}
                  step={5}
                  value={Math.round(convertFromGbp(settings.rates.defaultHourlyRate, currency))}
                  onChange={(e) =>
                    updateSettings('rates', {
                      defaultHourlyRate: Math.max(
                        0,
                        convertToGbp(Number(e.target.value) || 0, currency)
                      ),
                    })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-white">
                  Default Fixed Price ({currencyMeta.symbol})
                </label>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={Math.round(convertFromGbp(settings.rates.defaultFixedPrice, currency))}
                  onChange={(e) =>
                    updateSettings('rates', {
                      defaultFixedPrice: Math.max(
                        0,
                        convertToGbp(Number(e.target.value) || 0, currency)
                      ),
                    })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-white">Time Rounding Rule</label>
              <div className="mt-2 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#09090B]/80 p-1">
                {(
                  [
                    { id: 'exact', label: 'Exact Time' },
                    { id: 'nearest_15', label: '15 Min' },
                    { id: 'nearest_30', label: '30 Min' },
                  ] as Array<{ id: RoundingRule; label: string }>
                ).map((rule) => (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => updateSettings('rates', { roundingRule: rule.id })}
                    className={`min-h-[40px] rounded-xl text-sm font-medium transition-all duration-150 ${
                      settings.rates.roundingRule === rule.id
                        ? 'bg-white text-[#09090B]'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {rule.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveSection('projects')}
              className="flex w-full items-center justify-between rounded-2xl border border-white/12 bg-white/[0.03] px-4 py-3.5 text-left transition-colors hover:border-white/30"
            >
              <div>
                <p className="text-sm font-medium text-white">Per-Client &amp; Project Rates</p>
                <p className="text-xs text-[#A1A1AA]">
                  Manage hourly or fixed pricing for {projects.filter((p) => !p.archived).length}{' '}
                  active projects
                </p>
              </div>
              <ChevronRight className="h-4 w-4 text-[#A1A1AA]" />
            </button>
          </div>
        );

      case 'availability': {
        const orderedDays =
          settings.profile.weekStartDay === 'sunday'
            ? ORDERED_DAYS_SUNDAY
            : ORDERED_DAYS_MONDAY;
        const totalWeeklyHours = orderedDays.reduce((sum, key) => {
          const d = settings.availability[key];
          if (!d?.enabled) return sum;
          return sum + Math.max(0, d.endHour - d.startHour);
        }, 0);

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/12 bg-white/[0.03] px-4 py-3.5">
              <div>
                <p className="text-sm font-medium text-white">Weekly Available Hours</p>
                <p className="text-xs text-[#A1A1AA]">
                  Open booking slots and conflict warnings derive from these hours.
                </p>
              </div>
              <span className="font-mono text-lg font-semibold text-white tabular-nums">
                {formatHours(totalWeeklyHours)} / wk
              </span>
            </div>

            <div className="space-y-2">
              {orderedDays.map((dayKey) => {
                const cfg = settings.availability[dayKey] ?? {
                  enabled: false,
                  startHour: 9,
                  endHour: 17,
                };
                return (
                  <div
                    key={dayKey}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-[130px]">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={cfg.enabled}
                        aria-label={`Toggle ${DAY_KEY_LABELS[dayKey].full}`}
                        onClick={() =>
                          handleDayAvailabilityChange(dayKey, { enabled: !cfg.enabled })
                        }
                        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 ${
                          cfg.enabled ? 'bg-white' : 'bg-[#27272A]'
                        }`}
                      >
                        <span
                          className={`block h-4 w-4 rounded-full transition-transform duration-200 ${
                            cfg.enabled ? 'translate-x-6 bg-[#09090B]' : 'translate-x-1 bg-white'
                          }`}
                        />
                      </button>
                      <span
                        className={`text-sm font-medium ${
                          cfg.enabled ? 'text-white' : 'text-[#71717A]'
                        }`}
                      >
                        {DAY_KEY_LABELS[dayKey].full}
                      </span>
                    </div>

                    {cfg.enabled ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          value={decimalToTimeInput(cfg.startHour)}
                          onChange={(e) =>
                            handleDayAvailabilityChange(dayKey, {
                              startHour: timeInputToDecimal(e.target.value),
                            })
                          }
                          aria-label={`${DAY_KEY_LABELS[dayKey].full} start`}
                          className="rounded-xl border border-white/15 bg-[#09090B]/90 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-white"
                        />
                        <span className="text-xs text-[#71717A]">to</span>
                        <input
                          type="time"
                          value={decimalToTimeInput(cfg.endHour)}
                          onChange={(e) =>
                            handleDayAvailabilityChange(dayKey, {
                              endHour: timeInputToDecimal(e.target.value),
                            })
                          }
                          aria-label={`${DAY_KEY_LABELS[dayKey].full} end`}
                          className="rounded-xl border border-white/15 bg-[#09090B]/90 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-white"
                        />
                      </div>
                    ) : (
                      <span className="text-xs text-[#71717A]">Unavailable</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case 'projects': {
        const list = projects.filter((p) => (showArchived ? true : !p.archived));
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/15 px-3.5 py-2 text-xs font-medium text-[#A1A1AA] hover:text-white"
              >
                <Archive className="h-3.5 w-3.5" />
                {showArchived ? 'Hide Archived' : 'Show Archived'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingProject(null);
                  setProjectModalOpen(true);
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl bg-white px-4 py-2 text-sm font-semibold text-[#09090B] transition-all duration-150 hover:bg-white/90 active:scale-[0.96]"
              >
                <Plus className="h-4 w-4" />
                New Project
              </button>
            </div>

            {list.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-8 text-center">
                <p className="text-sm font-medium text-white">No clients or projects yet</p>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  Add a project to attach reusable hourly, fixed-price, or recurring schedules.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/10">
                {list.map((proj) => (
                  <div
                    key={proj.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p
                        className={`truncate text-base font-medium ${
                          proj.archived ? 'text-[#71717A] line-through' : 'text-white'
                        }`}
                      >
                        {proj.name}
                      </p>
                      <p className="text-xs text-[#A1A1AA]">
                        {proj.client || 'No client'} ·{' '}
                        {proj.billable
                          ? proj.billingMode === 'fixed'
                            ? 'Fixed price'
                            : 'Hourly rate'
                          : 'Personal'}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-white tabular-nums">
                        {!proj.billable
                          ? 'Free'
                          : proj.billingMode === 'fixed'
                          ? `${formatCurrency(proj.fixedPrice, currency)} fixed`
                          : `${formatCurrency(proj.hourlyRate, currency)}/hr`}
                      </span>

                      {!proj.archived && onOpenRecurringForProject && (
                        <button
                          type="button"
                          onClick={() => onOpenRecurringForProject(proj.id)}
                          aria-label={`Book recurring for ${proj.name}`}
                          title="Book Recurring"
                          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 px-3 text-xs font-medium text-white hover:border-white hover:bg-white hover:text-[#09090B]"
                        >
                          <Repeat className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Recurring</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setEditingProject(proj);
                          setProjectModalOpen(true);
                        }}
                        aria-label={`Edit ${proj.name}`}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] hover:border-white/30 hover:text-white"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleArchiveProject(proj.id)}
                        aria-label={proj.archived ? `Restore ${proj.name}` : `Archive ${proj.name}`}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 text-[#A1A1AA] hover:border-white/30 hover:text-white"
                      >
                        <Archive className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      }

      case 'calendar':
        return (
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-base font-medium text-white">Google Calendar</p>
                  <p className="text-xs text-[#A1A1AA]">
                    {googleConnected
                      ? `Connected as ${googleEmail}`
                      : authUser
                      ? 'Reconnect to grant a fresh calendar sync session'
                      : 'Not connected'}
                  </p>
                </div>

                {!googleConnected ? (
                  <button
                    type="button"
                    onClick={() => void connectGoogleCalendar().catch(() => showToast('Cancelled'))}
                    className="min-h-[40px] rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#09090B] hover:bg-white/90"
                  >
                    {authUser ? 'Reconnect Google Calendar' : 'Connect Google'}
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void syncGoogleCalendar()}
                      disabled={isSyncingGoogle}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 px-3 py-1.5 text-xs text-white"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isSyncingGoogle ? 'animate-spin' : ''}`} />
                      Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => void disconnectGoogleCalendar()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 px-3 py-1.5 text-xs text-[#A1A1AA] hover:text-white"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Disconnect
                    </button>
                  </div>
                )}
              </div>

              {googleConnected && calendarSources.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
                  {calendarSources.map((cal) => (
                    <button
                      key={cal.id}
                      type="button"
                      onClick={() => toggleCalendarVisibility(cal.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs ${
                        cal.visible
                          ? 'border-white/25 bg-white/10 text-white'
                          : 'border-white/10 text-[#71717A]'
                      }`}
                    >
                      {cal.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      <span>{cal.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
              <div className="max-w-sm">
                <p className="text-sm font-medium text-white">Outlook &amp; Apple iCloud (.ics)</p>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Download an RFC 5545 calendar file including recurring RRULE schedules and reminders.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportIcs}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/20 px-3.5 py-2 text-xs font-medium text-white hover:bg-white hover:text-[#09090B]"
              >
                <Download className="h-3.5 w-3.5" />
                Download .ics
              </button>
            </div>

            <ToggleRow
              label="Two-Way Sync"
              description="Automatically reflect Google Calendar edits back into xflow"
              checked={settings.calendar.twoWaySync}
              onChange={(v) => updateSettings('calendar', { twoWaySync: v })}
            />
            <ToggleRow
              label="Conflict Detection"
              description="Warn before saving blocks that overlap existing events"
              checked={settings.calendar.conflictDetection}
              onChange={(v) => updateSettings('calendar', { conflictDetection: v })}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-white">Default Reminder (min)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={settings.calendar.defaultReminderMinutes}
                  onChange={(e) =>
                    updateSettings('calendar', {
                      defaultReminderMinutes: Math.max(0, Number(e.target.value)),
                    })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white">Travel Buffer (min)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={settings.calendar.travelTimeMinutes}
                  onChange={(e) =>
                    updateSettings('calendar', {
                      travelTimeMinutes: Math.max(0, Number(e.target.value)),
                    })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>
            </div>
          </div>
        );

      case 'timeblocks':
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-white">
                  Default Block Length (minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={480}
                  value={settings.timeBlocks.defaultDurationMinutes}
                  onChange={(e) =>
                    updateSettings('timeBlocks', {
                      defaultDurationMinutes: Math.max(5, Number(e.target.value)),
                    })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white">
                  Buffer Between Blocks (minutes)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={settings.timeBlocks.bufferMinutes}
                  onChange={(e) =>
                    updateSettings('timeBlocks', {
                      bufferMinutes: Math.max(0, Number(e.target.value)),
                    })
                  }
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>
            </div>

            <ToggleRow
              label="Incomplete Block Rollover"
              description="Keep unfinished blocks highlighted in Upcoming on Details"
              checked={settings.timeBlocks.incompleteRollover}
              onChange={(v) => updateSettings('timeBlocks', { incompleteRollover: v })}
            />

            <div>
              <label className="block text-sm font-medium text-white">
                Recurring Routine Note
              </label>
              <input
                type="text"
                value={settings.timeBlocks.recurringTemplatesNote}
                onChange={(e) =>
                  updateSettings('timeBlocks', { recurringTemplatesNote: e.target.value })
                }
                placeholder="e.g. Deep work 9 AM – 12 PM daily"
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white outline-none focus:border-white"
              />
            </div>
          </div>
        );

      case 'earnings':
        return (
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-white">
                Monthly Earnings Target ({currencyMeta.symbol})
              </label>
              <input
                type="number"
                min={0}
                step={250}
                value={Math.round(convertFromGbp(monthlyGoal, currency))}
                onChange={(e) => {
                  const valGbp = convertToGbp(Math.max(0, Number(e.target.value) || 0), currency);
                  setMonthlyGoal(valGbp);
                }}
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
              />
            </div>

            <ToggleRow
              label="Billable by Default"
              description="New projects start as paid work unless marked Personal"
              checked={settings.earnings.billableByDefault}
              onChange={(v) => updateSettings('earnings', { billableByDefault: v })}
            />
            <ToggleRow
              label="Earnings Milestone Alerts"
              description="Highlight when you pass 50% and 100% of your monthly target"
              checked={settings.earnings.earningsAlerts}
              onChange={(v) => updateSettings('earnings', { earningsAlerts: v })}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-white/10 pt-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-white">Business Name</label>
                <input
                  type="text"
                  value={settings.earnings.businessName}
                  onChange={(e) => updateSettings('earnings', { businessName: e.target.value })}
                  placeholder="Optional for invoice exports"
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white placeholder-[#71717A] outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white">Invoice Prefix</label>
                <input
                  type="text"
                  value={settings.earnings.invoicePrefix}
                  onChange={(e) => updateSettings('earnings', { invoicePrefix: e.target.value })}
                  className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white outline-none focus:border-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-white">VAT / Tax Number</label>
              <input
                type="text"
                value={settings.earnings.taxNumber}
                onChange={(e) => updateSettings('earnings', { taxNumber: e.target.value })}
                placeholder="e.g. GB123456789"
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 font-mono text-base text-white placeholder-[#71717A] outline-none focus:border-white"
              />
            </div>
          </div>
        );

      case 'notifications':
        return (
          <div className="space-y-3">
            <ToggleRow
              label="Block Start Reminder"
              description="Notify before each scheduled time block begins"
              checked={settings.notifications.blockStartReminder}
              onChange={(v) => updateSettings('notifications', { blockStartReminder: v })}
            />
            <ToggleRow
              label="Daily Planning Reminder"
              description="Morning prompt to review Today's Plan"
              checked={settings.notifications.dailyPlanningReminder}
              onChange={(v) => updateSettings('notifications', { dailyPlanningReminder: v })}
            />
            <ToggleRow
              label="Weekly Review Reminder"
              description="End-of-week check-in on hours and completed blocks"
              checked={settings.notifications.weeklyReviewReminder}
              onChange={(v) => updateSettings('notifications', { weeklyReviewReminder: v })}
            />
            <ToggleRow
              label="Goal Progress Alerts"
              description="Notify when approaching your monthly earnings target"
              checked={settings.notifications.goalProgressAlerts}
              onChange={(v) => updateSettings('notifications', { goalProgressAlerts: v })}
            />
          </div>
        );

      case 'appearance':
        return (
          <div className="space-y-5">
            <div className="rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3.5">
              <p className="text-sm font-medium text-white">Matte Black Monochrome</p>
              <p className="text-xs text-[#A1A1AA]">
                Active default theme — pure obsidian background with crisp white typography.
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-white">Font Size</label>
              <div className="mt-2 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#09090B]/80 p-1">
                {(
                  [
                    { id: 'standard', label: 'Standard' },
                    { id: 'large', label: 'Large' },
                    { id: 'xlarge', label: 'Extra Large' },
                  ] as Array<{ id: FontScale; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSettings('appearance', { fontScale: opt.id })}
                    className={`min-h-[40px] rounded-xl text-sm font-medium transition-all duration-150 ${
                      settings.appearance.fontScale === opt.id
                        ? 'bg-white text-[#09090B]'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-white">Glassmorphism Intensity</label>
              <div className="mt-2 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#09090B]/80 p-1">
                {(
                  [
                    { id: 'subtle', label: 'Subtle' },
                    { id: 'standard', label: 'Standard' },
                    { id: 'rich', label: 'Rich' },
                  ] as Array<{ id: GlassIntensity; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSettings('appearance', { glassIntensity: opt.id })}
                    className={`min-h-[40px] rounded-xl text-sm font-medium transition-all duration-150 ${
                      settings.appearance.glassIntensity === opt.id
                        ? 'bg-white text-[#09090B]'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <ToggleRow
              label="UI Animations"
              description="Smooth directional transitions and hover motion"
              checked={settings.appearance.animationsEnabled}
              onChange={(v) => updateSettings('appearance', { animationsEnabled: v })}
            />
          </div>
        );

      case 'data':
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={handleExportCsv}
                className="flex min-h-[54px] items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-[#09090B] transition-all hover:bg-white/90 active:scale-[0.97]"
              >
                <Download className="h-4 w-4" />
                CSV ({currency})
              </button>

              <button
                type="button"
                onClick={handleExportIcs}
                className="flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/[0.04] px-4 py-3 text-sm font-medium text-white transition-all hover:bg-white/10 active:scale-[0.97]"
              >
                <Download className="h-4 w-4" />
                Calendar (.ics)
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/[0.04] px-4 py-3 text-sm font-medium text-white transition-all hover:bg-white/10 active:scale-[0.97]"
              >
                <Download className="h-4 w-4" />
                Backup JSON
              </button>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportJson}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/[0.025] px-4 py-3 text-sm font-medium text-white transition-colors hover:border-white/35"
              >
                <Upload className="h-4 w-4" />
                Restore from JSON Backup
              </button>
            </div>

            <div className="space-y-2.5 border-t border-white/10 pt-4">
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-2xl border border-white/15 px-4 py-2 text-sm text-[#A1A1AA] hover:border-white/30 hover:text-white"
                >
                  Clear All Data
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/25 bg-white/[0.05] px-4 py-3 text-sm">
                  <span className="text-white">Clear all blocks, projects &amp; settings?</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        clearAllWorkspaceData();
                        setConfirmClear(false);
                      }}
                      className="rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-[#09090B]"
                    >
                      Delete All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="text-xs text-[#A1A1AA] hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );

      case 'integrations':
        return (
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-white">Local Webhook URL</label>
              <input
                type="url"
                value={settings.integrations.webhookUrl}
                onChange={(e) => updateSettings('integrations', { webhookUrl: e.target.value })}
                placeholder="https://example.com/xflow-hook"
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-sm text-white placeholder-[#71717A] outline-none focus:border-white"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-white">Accounting CSV Format</label>
              <select
                value={settings.integrations.accountingFormat}
                onChange={(e) =>
                  updateSettings('integrations', {
                    accountingFormat: e.target.value as
                      | 'xero_csv'
                      | 'quickbooks_csv'
                      | 'generic_csv',
                  })
                }
                className="mt-2 w-full rounded-2xl border border-white/15 bg-[#09090B]/80 px-4 py-3 text-base text-white outline-none focus:border-white"
              >
                <option value="generic_csv" className="bg-[#111114]">Standard CSV</option>
                <option value="xero_csv" className="bg-[#111114]">Xero Format</option>
                <option value="quickbooks_csv" className="bg-[#111114]">QuickBooks Format</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-white/20 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white hover:bg-white/10"
            >
              <Download className="h-4 w-4" />
              Download Accounting Export
            </button>
          </div>
        );

      case 'account':
        return (
          <div className="space-y-4">
            {accountEmail ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-white/15 bg-white/[0.04] p-4">
                  <p className="text-xs text-[#A1A1AA]">Signed in with Google</p>
                  {accountName && (
                    <p className="mt-1 text-base font-semibold text-white">{accountName}</p>
                  )}
                  <p className="mt-0.5 text-sm text-[#A1A1AA]">{accountEmail}</p>
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-white/20 px-4 py-2 text-sm font-medium text-white hover:bg-white/10"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign Out
                  </button>

                  {!confirmDeleteAcct ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAcct(true)}
                      className="min-h-[44px] rounded-2xl border border-white/10 px-4 py-2 text-sm text-[#71717A] hover:text-white"
                    >
                      Delete Account
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 rounded-2xl border border-white/25 px-3 py-1.5 text-xs">
                      <span className="text-white">Delete cloud account &amp; data?</span>
                      <button
                        type="button"
                        onClick={() =>
                          void deleteUserAccount()
                            .then(() => setConfirmDeleteAcct(false))
                            .catch((err) =>
                              showToast(
                                err instanceof Error ? err.message : 'Re-sign-in required to delete'
                              )
                            )
                        }
                        className="rounded-lg bg-white px-2.5 py-1 font-semibold text-[#09090B]"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAcct(false)}
                        className="text-[#A1A1AA]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 space-y-1.5">
                  <p className="text-sm font-medium text-white">Local-Only Session</p>
                  <p className="text-xs leading-relaxed text-[#A1A1AA]">
                    Your data is currently stored locally on this device. Sign in with Google to
                    tie your workspace to your Google identity and sync across refreshes and devices.
                  </p>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#09090B]/70 p-4 text-xs text-[#A1A1AA] space-y-1">
                  <p className="font-medium text-white">Minimal Scopes Requested</p>
                  <p>· Profile &amp; email (account identity only)</p>
                  <p>· Google Calendar read/write (block export &amp; busy slots)</p>
                </div>

                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleGoogleAccountSignIn}
                  className="min-h-[46px] w-full rounded-2xl bg-white px-5 py-2.5 text-sm font-semibold text-[#09090B] transition-all hover:bg-white/90 disabled:opacity-50"
                >
                  {authBusy ? 'Connecting...' : 'Sign in with Google'}
                </button>
              </div>
            )}
          </div>
        );

      case 'privacy':
        return (
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 space-y-2">
              <h3 className="text-base font-semibold text-white">Open-Source &amp; Local-First</h3>
              <p className="text-sm leading-relaxed text-[#A1A1AA]">
                xflow is free, open-source software with zero subscriptions, zero ad trackers, and
                zero third-party analytics. Your time blocks, rates, and earnings stay in your
                browser storage unless you explicitly sign in or export to Google Calendar.
              </p>
            </div>

            <ToggleRow
              label="Local-First Storage"
              description="Keep schedule and earnings data on this device by default"
              checked={settings.privacy.localFirstMode}
              onChange={(v) => updateSettings('privacy', { localFirstMode: v })}
            />

            <ToggleRow
              label="Hide Rates in Calendar Sync"
              description="Do not include hourly or fixed prices when exporting events to Google"
              checked={settings.privacy.stripCalendarDescriptions}
              onChange={(v) => updateSettings('privacy', { stripCalendarDescriptions: v })}
            />

            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 text-xs leading-relaxed text-[#A1A1AA]">
              Data ownership: You own 100% of your records and can export CSV/JSON or delete all
              local data at any time from Data &amp; Export.
            </div>
          </div>
        );
    }
  };

  const activeMeta = SECTIONS.find((s) => s.id === activeSection) ?? SECTIONS[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[#A1A1AA]">Open-Source Configuration</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white">Settings</h1>
        </div>

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-2 text-sm font-medium text-white hover:bg-white/10 active:scale-[0.96]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        {/* Category List */}
        <aside
          className={`md:col-span-5 glass-panel rounded-3xl p-2.5 space-y-1 ${
            mobileShowDetail ? 'hidden md:block' : 'block'
          }`}
        >
          {SECTIONS.map((section) => {
            const Icon = section.icon;
            const selected = activeSection === section.id;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => handleSelectSection(section.id)}
                className={`flex w-full min-h-[54px] items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-all duration-150 active:scale-[0.985] ${
                  selected
                    ? 'bg-white text-[#09090B]'
                    : 'text-white hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      selected ? 'text-[#09090B]' : 'text-[#A1A1AA]'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{section.title}</p>
                    <p
                      className={`truncate text-xs ${
                        selected ? 'text-[#09090B]/70' : 'text-[#71717A]'
                      }`}
                    >
                      {section.subtitle}
                    </p>
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 shrink-0 md:hidden ${
                    selected ? 'text-[#09090B]' : 'text-[#71717A]'
                  }`}
                />
              </button>
            );
          })}
        </aside>

        {/* Active Section Panel */}
        <section
          key={activeSection}
          className={`animate-fade-up md:col-span-7 glass-panel rounded-3xl p-5 sm:p-7 ${
            mobileShowDetail ? 'block' : 'hidden md:block'
          }`}
        >
          <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
            <div>
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white md:hidden"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                All Settings
              </button>
              <h2 className="text-xl font-semibold text-white">{activeMeta.title}</h2>
              <p className="text-xs text-[#A1A1AA]">{activeMeta.subtitle}</p>
            </div>
          </div>

          {renderSectionContent()}
        </section>
      </div>

      <ProjectModal
        isOpen={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        editingProject={editingProject}
      />
    </div>
  );
};
