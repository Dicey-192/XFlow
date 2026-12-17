import { WeeklyAvailability, XFlowPersistedState, XFlowSettings } from '../types/xflow';

export function createDefaultAvailability(): WeeklyAvailability {
  return {
    mon: { enabled: true, startHour: 9, endHour: 17 },
    tue: { enabled: true, startHour: 9, endHour: 17 },
    wed: { enabled: true, startHour: 9, endHour: 17 },
    thu: { enabled: true, startHour: 9, endHour: 17 },
    fri: { enabled: true, startHour: 9, endHour: 17 },
    sat: { enabled: false, startHour: 10, endHour: 14 },
    sun: { enabled: false, startHour: 10, endHour: 14 },
  };
}

export function createDefaultSettings(): XFlowSettings {
  let detectedTz = 'Europe/London';
  try {
    detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London';
  } catch {
    detectedTz = 'Europe/London';
  }

  return {
    profile: {
      name: '',
      avatarInitials: '',
      timezone: detectedTz,
      weekStartDay: 'monday',
      workStartHour: 9,
      workEndHour: 17,
      language: 'English (UK)',
    },
    rates: {
      currency: 'GBP',
      defaultHourlyRate: 0,
      defaultFixedPrice: 0,
      roundingRule: 'exact',
    },
    availability: createDefaultAvailability(),
    calendar: {
      twoWaySync: true,
      conflictDetection: true,
      defaultReminderMinutes: 10,
      travelTimeMinutes: 0,
    },
    timeBlocks: {
      defaultDurationMinutes: 60,
      bufferMinutes: 0,
      incompleteRollover: true,
      recurringTemplatesNote: '',
    },
    earnings: {
      billableByDefault: true,
      businessName: '',
      taxNumber: '',
      invoicePrefix: '',
      earningsAlerts: true,
    },
    notifications: {
      blockStartReminder: true,
      dailyPlanningReminder: false,
      weeklyReviewReminder: false,
      goalProgressAlerts: true,
    },
    appearance: {
      fontScale: 'large',
      animationsEnabled: true,
      glassIntensity: 'standard',
    },
    integrations: {
      webhookUrl: '',
      apiTokenLabel: '',
      accountingFormat: 'generic_csv',
    },
    privacy: {
      localFirstMode: true,
      stripCalendarDescriptions: false,
    },
  };
}

export function createEmptyState(): XFlowPersistedState {
  return {
    projects: [],
    timeBlocks: [],
    recurringSeries: [],
    hiddenCalendarIds: [],
    monthlyGoal: 0,
    activeTimer: null,
    settings: createDefaultSettings(),
  };
}
