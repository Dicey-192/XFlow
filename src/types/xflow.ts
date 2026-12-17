export type BlockStatus = 'scheduled' | 'in_progress' | 'completed';

export type AppPage = 'details' | 'dashboard' | 'earnings' | 'settings';

export type BillingMode = 'hourly' | 'fixed';

export type CurrencyCode = 'GBP' | 'USD' | 'EUR' | 'CAD' | 'AUD' | 'JPY';

export type RoundingRule = 'exact' | 'nearest_15' | 'nearest_30';

export type FontScale = 'standard' | 'large' | 'xlarge';

export type GlassIntensity = 'subtle' | 'standard' | 'rich';

export type DayOfWeekKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface DayAvailability {
  enabled: boolean;
  startHour: number; // Decimal hours e.g. 9
  endHour: number; // Decimal hours e.g. 17
}

export type WeeklyAvailability = Record<DayOfWeekKey, DayAvailability>;

export type RecurrenceFrequency = 'weekly' | 'monthly' | 'yearly';

export type RecurrenceWeekday = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  byWeekdays?: RecurrenceWeekday[];
  byMonthDay?: number; // 1..31
  byMonth?: number; // 1..12
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD optional
}

export interface Project {
  id: string;
  name: string;
  client: string;
  billingMode: BillingMode;
  hourlyRate: number; // Stored in GBP base
  fixedPrice: number; // Stored in GBP base
  billable: boolean;
  archived: boolean;
}

export interface ExternalSyncMeta {
  calendarId: string;
  eventId: string;
  etag?: string;
  lastSyncedAt: string;
  conflictNote?: string;
}

export interface TimeBlock {
  id: string;
  title: string;
  projectId: string;
  date: string; // YYYY-MM-DD
  startHour: number; // Decimal hours
  durationHours: number;
  status: BlockStatus;
  billingMode?: BillingMode;
  hourlyRateOverride?: number; // Stored in GBP base
  fixedPrice?: number; // Stored in GBP base
  notes?: string;
  reminderMinutes?: number;
  externalSync?: ExternalSyncMeta;
  seriesId?: string;
  occurrenceDate?: string;
  // Runtime-only marker for materialized recurring occurrences (not persisted)
  isRecurringVirtual?: boolean;
}

export interface RecurringSeries {
  id: string;
  title: string;
  projectId: string;
  startHour: number;
  durationHours: number;
  billingMode?: BillingMode;
  hourlyRateOverride?: number; // GBP base
  fixedPrice?: number; // GBP base
  notes?: string;
  reminderMinutes?: number;
  rule: RecurrenceRule;
  excludedDates: string[]; // YYYY-MM-DD skipped or detached occurrences
  completedDates: string[]; // YYYY-MM-DD completed occurrences
  externalSync?: ExternalSyncMeta;
}

export interface GoogleCalendarSource {
  id: string;
  name: string;
  readOnly: boolean;
  visible: boolean;
}

export interface GoogleCalendarEvent {
  id: string;
  calendarId: string;
  calendarName: string;
  title: string;
  startUtc: string;
  endUtc: string;
  isAllDay: boolean;
  isRecurring: boolean;
  readOnly: boolean;
  etag?: string;
}

export interface ActiveTimer {
  blockId: string | null;
  projectId: string;
  title: string;
  startedAtMs: number | null;
  accumulatedSec: number;
  isRunning: boolean;
}

export interface XFlowSettings {
  profile: {
    name: string;
    avatarInitials: string;
    timezone: string;
    weekStartDay: 'monday' | 'sunday';
    workStartHour: number;
    workEndHour: number;
    language: string;
  };
  rates: {
    currency: CurrencyCode;
    defaultHourlyRate: number; // GBP base
    defaultFixedPrice: number; // GBP base
    roundingRule: RoundingRule;
  };
  availability: WeeklyAvailability;
  calendar: {
    twoWaySync: boolean;
    conflictDetection: boolean;
    defaultReminderMinutes: number;
    travelTimeMinutes: number;
  };
  timeBlocks: {
    defaultDurationMinutes: number;
    bufferMinutes: number;
    incompleteRollover: boolean;
    recurringTemplatesNote: string;
  };
  earnings: {
    billableByDefault: boolean;
    businessName: string;
    taxNumber: string;
    invoicePrefix: string;
    earningsAlerts: boolean;
  };
  notifications: {
    blockStartReminder: boolean;
    dailyPlanningReminder: boolean;
    weeklyReviewReminder: boolean;
    goalProgressAlerts: boolean;
  };
  appearance: {
    fontScale: FontScale;
    animationsEnabled: boolean;
    glassIntensity: GlassIntensity;
  };
  integrations: {
    webhookUrl: string;
    apiTokenLabel: string;
    accountingFormat: 'xero_csv' | 'quickbooks_csv' | 'generic_csv';
  };
  privacy: {
    localFirstMode: boolean;
    stripCalendarDescriptions: boolean;
  };
}

export interface XFlowPersistedState {
  projects: Project[];
  timeBlocks: TimeBlock[];
  recurringSeries: RecurringSeries[];
  hiddenCalendarIds: string[];
  monthlyGoal: number; // Stored in GBP base
  activeTimer: ActiveTimer | null;
  settings: XFlowSettings;
}
