export type BlockStatus = 'scheduled' | 'in_progress' | 'completed';

export type AppPage = 'details' | 'dashboard' | 'earnings' | 'settings';

export type BillingMode = 'hourly' | 'fixed';

export type CurrencyCode = 'GBP' | 'USD' | 'EUR' | 'CAD' | 'AUD' | 'JPY';

export type RoundingRule = 'exact' | 'nearest_15' | 'nearest_30';

export type FontScale = 'standard' | 'large' | 'xlarge';

export type GlassIntensity = 'subtle' | 'standard' | 'rich';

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
  hiddenCalendarIds: string[];
  monthlyGoal: number; // Stored in GBP base
  activeTimer: ActiveTimer | null;
  settings: XFlowSettings;
}
