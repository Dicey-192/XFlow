import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { User } from 'firebase/auth';
import { createDefaultSettings, createEmptyState } from '../data/defaultState';
import {
  blockToUtcRange,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  fetchGoogleCalendars,
  fetchGoogleEvents,
  getLocalTimezone,
  updateGoogleCalendarEvent,
  utcIsoToLocalBlockTiming,
} from '../lib/calendarSync';
import {
  clearGoogleAccessToken,
  deleteCurrentAccount,
  getGoogleAccessToken,
  googleSignIn,
  googleSignOut,
  initAccountListener,
  initGoogleAuth,
  signInAccount,
  signOutAccount,
  signUpAccount,
} from '../lib/googleAuth';
import {
  ActiveTimer,
  BlockStatus,
  GoogleCalendarEvent,
  GoogleCalendarSource,
  Project,
  TimeBlock,
  XFlowPersistedState,
  XFlowSettings,
} from '../types/xflow';
import { addDays, CURRENCY_META, toISODate } from '../utils/formatters';

const STORAGE_KEY = 'xflow_clean_v1';

export interface PendingCalendarAction {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

interface XFlowContextValue {
  projects: Project[];
  timeBlocks: TimeBlock[];
  monthlyGoal: number; // GBP base
  settings: XFlowSettings;
  activeTimer: ActiveTimer | null;
  liveElapsedSeconds: number;
  toastMessage: string | null;
  // Account (open source sign-up / sign-in)
  accountEmail: string | null;
  signUpUser: (email: string, password: string) => Promise<void>;
  signInUser: (email: string, password: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  deleteUserAccount: () => Promise<void>;
  // Google Calendar sync (optional)
  googleConnected: boolean;
  googleEmail: string | null;
  calendarSources: GoogleCalendarSource[];
  visibleExternalEvents: GoogleCalendarEvent[];
  isSyncingGoogle: boolean;
  pendingCalendarAction: PendingCalendarAction | null;
  clearPendingCalendarAction: () => void;
  dismissToast: () => void;
  showToast: (message: string) => void;
  // Blocks
  addTimeBlock: (block: Omit<TimeBlock, 'id'>) => TimeBlock;
  updateTimeBlock: (id: string, updates: Partial<Omit<TimeBlock, 'id'>>) => void;
  deleteTimeBlock: (id: string) => void;
  toggleBlockStatus: (id: string) => void;
  dismissConflictNote: (blockId: string) => void;
  // Projects & Goal & Settings
  addProject: (project: Omit<Project, 'id' | 'archived'>) => Project;
  updateProject: (id: string, updates: Partial<Omit<Project, 'id'>>) => void;
  toggleArchiveProject: (id: string) => void;
  setMonthlyGoal: (goalGbp: number) => void;
  updateSettings: <K extends keyof XFlowSettings>(
    section: K,
    updates: Partial<XFlowSettings[K]>
  ) => void;
  importWorkspaceState: (jsonText: string) => void;
  exportWorkspaceJson: () => string;
  clearAllWorkspaceData: () => void;
  // Focus Timer
  startTimerForBlock: (blockId: string) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  stopAndCommitTimer: () => void;
  discardTimer: () => void;
  // Google Calendar actions
  connectGoogleCalendar: () => Promise<void>;
  disconnectGoogleCalendar: () => Promise<void>;
  syncGoogleCalendar: () => Promise<void>;
  toggleCalendarVisibility: (calendarId: string) => void;
  exportBlockToGoogle: (blockId: string, calendarId: string) => Promise<void>;
  requestPushGoogleUpdate: (blockId: string) => void;
  requestDeleteGoogleBlock: (blockId: string) => void;
}

const XFlowContext = createContext<XFlowContextValue | null>(null);

function mergeSettings(raw?: Partial<XFlowSettings>): XFlowSettings {
  const defaults = createDefaultSettings();
  if (!raw) return defaults;
  return {
    profile: { ...defaults.profile, ...(raw.profile ?? {}) },
    rates: { ...defaults.rates, ...(raw.rates ?? {}) },
    calendar: { ...defaults.calendar, ...(raw.calendar ?? {}) },
    timeBlocks: { ...defaults.timeBlocks, ...(raw.timeBlocks ?? {}) },
    earnings: { ...defaults.earnings, ...(raw.earnings ?? {}) },
    notifications: { ...defaults.notifications, ...(raw.notifications ?? {}) },
    appearance: { ...defaults.appearance, ...(raw.appearance ?? {}) },
    integrations: { ...defaults.integrations, ...(raw.integrations ?? {}) },
    privacy: { ...defaults.privacy, ...(raw.privacy ?? {}) },
  };
}

function loadInitialState(): XFlowPersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw) as Partial<XFlowPersistedState>;
    if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.timeBlocks)) {
      return createEmptyState();
    }
    return {
      projects: parsed.projects.map((p) => ({
        id: p.id,
        name: p.name,
        client: p.client,
        billingMode: p.billingMode === 'fixed' ? 'fixed' : 'hourly',
        hourlyRate: typeof p.hourlyRate === 'number' ? p.hourlyRate : 0,
        fixedPrice: typeof p.fixedPrice === 'number' ? p.fixedPrice : 0,
        billable: Boolean(p.billable),
        archived: Boolean(p.archived),
      })),
      timeBlocks: parsed.timeBlocks,
      hiddenCalendarIds: Array.isArray(parsed.hiddenCalendarIds) ? parsed.hiddenCalendarIds : [],
      monthlyGoal:
        typeof parsed.monthlyGoal === 'number' && parsed.monthlyGoal >= 0
          ? parsed.monthlyGoal
          : 0,
      activeTimer: parsed.activeTimer ?? null,
      settings: mergeSettings(parsed.settings),
    };
  } catch {
    return createEmptyState();
  }
}

export const XFlowProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<XFlowPersistedState>(loadInitialState);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [accountUser, setAccountUser] = useState<User | null>(null);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [calendarSources, setCalendarSources] = useState<GoogleCalendarSource[]>([]);
  const [externalEvents, setExternalEvents] = useState<GoogleCalendarEvent[]>([]);
  const [isSyncingGoogle, setIsSyncingGoogle] = useState(false);
  const [pendingCalendarAction, setPendingCalendarAction] =
    useState<PendingCalendarAction | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  // Apply Appearance settings (font scale, animation toggle, glass intensity) to root document
  useEffect(() => {
    const root = document.documentElement;
    const { fontScale, animationsEnabled, glassIntensity } = state.settings.appearance;
    root.dataset.fontScale = fontScale;
    root.dataset.animations = animationsEnabled ? 'on' : 'off';
    root.dataset.glass = glassIntensity;
  }, [state.settings.appearance]);

  useEffect(() => {
    if (!state.activeTimer?.isRunning) return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [state.activeTimer?.isRunning]);

  useEffect(() => {
    if (!toastMessage) return;
    const timeout = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timeout);
  }, [toastMessage]);

  const showToast = useCallback((message: string) => setToastMessage(message), []);
  const dismissToast = useCallback(() => setToastMessage(null), []);
  const clearPendingCalendarAction = useCallback(() => setPendingCalendarAction(null), []);

  useEffect(() => {
    const unsubAccount = initAccountListener((user) => {
      setAccountUser(user);
    });
    const unsubGoogle = initGoogleAuth(
      (user) => {
        setGoogleConnected(true);
        setGoogleEmail(user.email ?? 'Google Account');
      },
      () => {
        setGoogleConnected(false);
        setGoogleEmail(null);
      }
    );
    return () => {
      unsubAccount();
      unsubGoogle();
    };
  }, []);

  const syncGoogleCalendar = useCallback(async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setCalendarSources([]);
      setExternalEvents([]);
      return;
    }

    setIsSyncingGoogle(true);
    const today = toISODate(new Date());
    const timeMinUtc = `${addDays(today, -14)}T00:00:00.000Z`;
    const timeMaxUtc = `${addDays(today, 21)}T23:59:59.999Z`;

    try {
      const cals = await fetchGoogleCalendars(token, state.hiddenCalendarIds);
      setCalendarSources(cals);
      const events = await fetchGoogleEvents(token, cals, timeMinUtc, timeMaxUtc);
      setExternalEvents(events);

      if (state.settings.calendar.twoWaySync) {
        setState((prev) => {
          const remoteMap = new Map(events.map((e) => [e.id, e]));
          let changed = false;
          const nextBlocks = prev.timeBlocks.map((b) => {
            if (!b.externalSync) return b;
            const remote = remoteMap.get(b.externalSync.eventId);
            if (!remote) return b;
            if (remote.etag && b.externalSync.etag && remote.etag !== b.externalSync.etag) {
              const timing = utcIsoToLocalBlockTiming(remote.startUtc, remote.endUtc);
              changed = true;
              return {
                ...b,
                title: remote.title,
                date: timing.date,
                startHour: timing.startHour,
                durationHours: timing.durationHours,
                externalSync: {
                  ...b.externalSync,
                  etag: remote.etag,
                  lastSyncedAt: new Date().toISOString(),
                  conflictNote: 'Updated from Google Calendar',
                },
              };
            }
            return b;
          });
          return changed ? { ...prev, timeBlocks: nextBlocks } : prev;
        });
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'GOOGLE_TOKEN_EXPIRED') {
        clearGoogleAccessToken();
        setGoogleConnected(false);
        showToast('Google session expired — reconnect to sync');
      } else {
        showToast('Could not sync Google Calendar');
      }
    } finally {
      setIsSyncingGoogle(false);
    }
  }, [state.hiddenCalendarIds, state.settings.calendar.twoWaySync, showToast]);

  useEffect(() => {
    if (!googleConnected) return;
    void syncGoogleCalendar();
  }, [googleConnected, syncGoogleCalendar]);

  const visibleExternalEvents = useMemo(() => {
    const hiddenSet = new Set(state.hiddenCalendarIds);
    return externalEvents.filter((e) => !hiddenSet.has(e.calendarId));
  }, [externalEvents, state.hiddenCalendarIds]);

  const liveElapsedSeconds = useMemo(() => {
    const timer = state.activeTimer;
    if (!timer) return 0;
    if (!timer.isRunning || timer.startedAtMs === null) return timer.accumulatedSec;
    return timer.accumulatedSec + Math.max(0, Math.floor((nowMs - timer.startedAtMs) / 1000));
  }, [state.activeTimer, nowMs]);

  const signUpUser = useCallback(
    async (email: string, password: string) => {
      const user = await signUpAccount(email, password);
      setAccountUser(user);
      showToast('Account created and signed in');
    },
    [showToast]
  );

  const signInUser = useCallback(
    async (email: string, password: string) => {
      const user = await signInAccount(email, password);
      setAccountUser(user);
      showToast('Signed in');
    },
    [showToast]
  );

  const signOutUser = useCallback(async () => {
    await signOutAccount();
    setAccountUser(null);
    setGoogleConnected(false);
    setGoogleEmail(null);
    showToast('Signed out');
  }, [showToast]);

  const deleteUserAccount = useCallback(async () => {
    await deleteCurrentAccount();
    setAccountUser(null);
    setGoogleConnected(false);
    setGoogleEmail(null);
    showToast('Account deleted');
  }, [showToast]);

  const connectGoogleCalendar = useCallback(async () => {
    const res = await googleSignIn();
    setGoogleConnected(true);
    setGoogleEmail(res.user.email ?? 'Google Account');
    showToast('Google Calendar connected');
  }, [showToast]);

  const disconnectGoogleCalendar = useCallback(async () => {
    await googleSignOut();
    setGoogleConnected(false);
    setGoogleEmail(null);
    setCalendarSources([]);
    setExternalEvents([]);
    showToast('Google Calendar disconnected');
  }, [showToast]);

  const toggleCalendarVisibility = useCallback((calendarId: string) => {
    setState((prev) => {
      const exists = prev.hiddenCalendarIds.includes(calendarId);
      return {
        ...prev,
        hiddenCalendarIds: exists
          ? prev.hiddenCalendarIds.filter((id) => id !== calendarId)
          : [...prev.hiddenCalendarIds, calendarId],
      };
    });
    setCalendarSources((prev) =>
      prev.map((c) => (c.id === calendarId ? { ...c, visible: !c.visible } : c))
    );
  }, []);

  const buildPayload = useCallback(
    (block: TimeBlock) => {
      const proj = state.projects.find((p) => p.id === block.projectId);
      const { startUtc, endUtc } = blockToUtcRange(
        block.date,
        block.startHour,
        block.durationHours
      );
      const currencySymbol = CURRENCY_META[state.settings.rates.currency]?.symbol ?? '£';
      const description = state.settings.privacy.stripCalendarDescriptions
        ? 'Synced from xflow'
        : [
            proj ? `Project: ${proj.name} (${proj.client})` : '',
            proj?.billable
              ? block.billingMode === 'fixed' || proj.billingMode === 'fixed'
                ? `Fixed Price: ${currencySymbol}${Math.round(
                    block.fixedPrice ?? proj.fixedPrice
                  )}`
                : `Hourly Rate: ${currencySymbol}${Math.round(
                    block.hourlyRateOverride ?? proj.hourlyRate
                  )}/hr`
              : 'Personal',
            block.notes ? `Notes: ${block.notes}` : '',
            'Synced from xflow',
          ]
            .filter(Boolean)
            .join('\n');

      return {
        title: block.title,
        description,
        startUtc,
        endUtc,
        timezone: state.settings.profile.timezone || getLocalTimezone(),
        reminderMinutes: block.reminderMinutes ?? state.settings.calendar.defaultReminderMinutes,
      };
    },
    [state.projects, state.settings]
  );

  const exportBlockToGoogle = useCallback(
    async (blockId: string, calendarId: string) => {
      const block = state.timeBlocks.find((b) => b.id === blockId);
      const token = getGoogleAccessToken();
      if (!block || !token) throw new Error('Connect Google Calendar first');
      const created = await createGoogleCalendarEvent(token, calendarId, buildPayload(block));
      setState((prev) => ({
        ...prev,
        timeBlocks: prev.timeBlocks.map((b) =>
          b.id === blockId
            ? {
                ...b,
                externalSync: {
                  calendarId,
                  eventId: created.eventId,
                  etag: created.etag,
                  lastSyncedAt: new Date().toISOString(),
                },
              }
            : b
        ),
      }));
      showToast(`Exported "${block.title}" to Google Calendar`);
      void syncGoogleCalendar();
    },
    [state.timeBlocks, buildPayload, showToast, syncGoogleCalendar]
  );

  const requestPushGoogleUpdate = useCallback(
    (blockId: string) => {
      const block = state.timeBlocks.find((b) => b.id === blockId);
      if (!block?.externalSync) return;
      const syncMeta = block.externalSync;
      setPendingCalendarAction({
        title: 'Update event in Google Calendar?',
        description: `Push updated title and timing for "${block.title}" to your Google Calendar.`,
        confirmLabel: 'Push Update',
        onConfirm: async () => {
          const token = getGoogleAccessToken();
          if (!token) throw new Error('Reconnect Google Calendar first');
          const res = await updateGoogleCalendarEvent(
            token,
            syncMeta.calendarId,
            syncMeta.eventId,
            buildPayload(block)
          );
          setState((prev) => ({
            ...prev,
            timeBlocks: prev.timeBlocks.map((b) =>
              b.id === blockId && b.externalSync
                ? {
                    ...b,
                    externalSync: {
                      ...b.externalSync,
                      etag: res.etag,
                      lastSyncedAt: new Date().toISOString(),
                      conflictNote: undefined,
                    },
                  }
                : b
            ),
          }));
          showToast('Google Calendar event updated');
          void syncGoogleCalendar();
        },
      });
    },
    [state.timeBlocks, buildPayload, showToast, syncGoogleCalendar]
  );

  const requestDeleteGoogleBlock = useCallback(
    (blockId: string) => {
      const block = state.timeBlocks.find((b) => b.id === blockId);
      if (!block) return;
      const syncMeta = block.externalSync;
      if (!syncMeta) {
        setState((prev) => ({
          ...prev,
          timeBlocks: prev.timeBlocks.filter((b) => b.id !== blockId),
        }));
        showToast('Time block removed');
        return;
      }
      setPendingCalendarAction({
        title: `Delete "${block.title}" from Google Calendar?`,
        description:
          'This block is linked to Google Calendar. Confirm to delete both the xflow block and the Google event.',
        confirmLabel: 'Delete Both',
        onConfirm: async () => {
          const token = getGoogleAccessToken();
          if (token) {
            await deleteGoogleCalendarEvent(token, syncMeta.calendarId, syncMeta.eventId);
          }
          setState((prev) => ({
            ...prev,
            timeBlocks: prev.timeBlocks.filter((b) => b.id !== blockId),
          }));
          showToast('Deleted block and Google event');
          void syncGoogleCalendar();
        },
      });
    },
    [state.timeBlocks, showToast, syncGoogleCalendar]
  );

  const addTimeBlock = useCallback(
    (block: Omit<TimeBlock, 'id'>): TimeBlock => {
      const newBlock: TimeBlock = {
        ...block,
        id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      setState((prev) => ({ ...prev, timeBlocks: [...prev.timeBlocks, newBlock] }));
      showToast(`Added "${newBlock.title}"`);
      return newBlock;
    },
    [showToast]
  );

  const updateTimeBlock = useCallback(
    (id: string, updates: Partial<Omit<TimeBlock, 'id'>>) => {
      setState((prev) => ({
        ...prev,
        timeBlocks: prev.timeBlocks.map((b) => (b.id === id ? { ...b, ...updates } : b)),
      }));
      showToast('Time block updated');
    },
    [showToast]
  );

  const deleteTimeBlock = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        timeBlocks: prev.timeBlocks.filter((b) => b.id !== id),
        activeTimer: prev.activeTimer?.blockId === id ? null : prev.activeTimer,
      }));
      showToast('Time block removed');
    },
    [showToast]
  );

  const toggleBlockStatus = useCallback((id: string) => {
    setState((prev) => {
      let msg = '';
      const updated = prev.timeBlocks.map((b) => {
        if (b.id !== id) return b;
        const nextStatus: BlockStatus = b.status === 'completed' ? 'scheduled' : 'completed';
        msg = nextStatus === 'completed' ? 'Block completed' : 'Marked upcoming';
        return { ...b, status: nextStatus };
      });
      if (msg) setToastMessage(msg);
      return { ...prev, timeBlocks: updated };
    });
  }, []);

  const dismissConflictNote = useCallback((blockId: string) => {
    setState((prev) => ({
      ...prev,
      timeBlocks: prev.timeBlocks.map((b) =>
        b.id === blockId && b.externalSync
          ? { ...b, externalSync: { ...b.externalSync, conflictNote: undefined } }
          : b
      ),
    }));
  }, []);

  const addProject = useCallback(
    (project: Omit<Project, 'id' | 'archived'>): Project => {
      const newProj: Project = {
        ...project,
        id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        archived: false,
      };
      setState((prev) => ({ ...prev, projects: [...prev.projects, newProj] }));
      showToast(`Created "${newProj.name}"`);
      return newProj;
    },
    [showToast]
  );

  const updateProject = useCallback(
    (id: string, updates: Partial<Omit<Project, 'id'>>) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === id ? { ...p, ...updates } : p)),
      }));
      showToast('Project updated');
    },
    [showToast]
  );

  const toggleArchiveProject = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === id ? { ...p, archived: !p.archived } : p)),
      }));
      showToast('Project archive status updated');
    },
    [showToast]
  );

  const setMonthlyGoal = useCallback(
    (goalGbp: number) => {
      if (!Number.isFinite(goalGbp) || goalGbp <= 0) return;
      setState((prev) => ({ ...prev, monthlyGoal: Math.round(goalGbp) }));
      showToast('Monthly goal updated');
    },
    [showToast]
  );

  const updateSettings = useCallback(
    <K extends keyof XFlowSettings>(section: K, updates: Partial<XFlowSettings[K]>) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          [section]: {
            ...prev.settings[section],
            ...updates,
          },
        },
      }));
    },
    []
  );

  const exportWorkspaceJson = useCallback(() => {
    return JSON.stringify(state, null, 2);
  }, [state]);

  const importWorkspaceState = useCallback(
    (jsonText: string) => {
      const parsed = JSON.parse(jsonText) as Partial<XFlowPersistedState>;
      if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.timeBlocks)) {
        throw new Error('Invalid xflow backup file');
      }
      setState({
        projects: parsed.projects,
        timeBlocks: parsed.timeBlocks,
        hiddenCalendarIds: Array.isArray(parsed.hiddenCalendarIds) ? parsed.hiddenCalendarIds : [],
        monthlyGoal:
          typeof parsed.monthlyGoal === 'number' && parsed.monthlyGoal >= 0
            ? parsed.monthlyGoal
            : 0,
        activeTimer: null,
        settings: mergeSettings(parsed.settings),
      });
      showToast('Workspace restored from backup');
    },
    [showToast]
  );

  const clearAllWorkspaceData = useCallback(() => {
    setState(createEmptyState());
    showToast('All data cleared');
  }, [showToast]);

  const startTimerForBlock = useCallback(
    (blockId: string) => {
      const now = Date.now();
      setNowMs(now);
      setState((prev) => {
        const block = prev.timeBlocks.find((b) => b.id === blockId);
        if (!block) return prev;
        return {
          ...prev,
          timeBlocks: prev.timeBlocks.map((b) =>
            b.id === blockId ? { ...b, status: 'in_progress' } : b
          ),
          activeTimer: {
            blockId: block.id,
            projectId: block.projectId,
            title: block.title,
            startedAtMs: now,
            accumulatedSec: 0,
            isRunning: true,
          },
        };
      });
      showToast('Focus started');
    },
    [showToast]
  );

  const pauseTimer = useCallback(() => {
    const now = Date.now();
    setNowMs(now);
    setState((prev) => {
      const t = prev.activeTimer;
      if (!t || !t.isRunning || t.startedAtMs === null) return prev;
      return {
        ...prev,
        activeTimer: {
          ...t,
          accumulatedSec: t.accumulatedSec + Math.max(0, Math.floor((now - t.startedAtMs) / 1000)),
          startedAtMs: null,
          isRunning: false,
        },
      };
    });
  }, []);

  const resumeTimer = useCallback(() => {
    const now = Date.now();
    setNowMs(now);
    setState((prev) => {
      const t = prev.activeTimer;
      if (!t || t.isRunning) return prev;
      return { ...prev, activeTimer: { ...t, startedAtMs: now, isRunning: true } };
    });
  }, []);

  const stopAndCommitTimer = useCallback(() => {
    const now = Date.now();
    setState((prev) => {
      const t = prev.activeTimer;
      if (!t) return prev;
      const delta =
        t.isRunning && t.startedAtMs !== null
          ? Math.max(0, Math.floor((now - t.startedAtMs) / 1000))
          : 0;
      const loggedHours = Math.max(1 / 60, Math.round(((t.accumulatedSec + delta) / 3600) * 60) / 60);
      return {
        ...prev,
        timeBlocks: t.blockId
          ? prev.timeBlocks.map((b) =>
              b.id === t.blockId
                ? {
                    ...b,
                    status: 'completed' as BlockStatus,
                    durationHours: Math.max(b.durationHours, loggedHours),
                  }
                : b
            )
          : prev.timeBlocks,
        activeTimer: null,
      };
    });
    showToast('Focus session completed');
  }, [showToast]);

  const discardTimer = useCallback(() => {
    setState((prev) => {
      const t = prev.activeTimer;
      if (!t) return prev;
      return {
        ...prev,
        timeBlocks: t.blockId
          ? prev.timeBlocks.map((b) =>
              b.id === t.blockId && b.status === 'in_progress'
                ? { ...b, status: 'scheduled' }
                : b
            )
          : prev.timeBlocks,
        activeTimer: null,
      };
    });
  }, []);

  return (
    <XFlowContext.Provider
      value={{
        projects: state.projects,
        timeBlocks: state.timeBlocks,
        monthlyGoal: state.monthlyGoal,
        settings: state.settings,
        activeTimer: state.activeTimer,
        liveElapsedSeconds,
        toastMessage,
        accountEmail: accountUser?.email ?? null,
        signUpUser,
        signInUser,
        signOutUser,
        deleteUserAccount,
        googleConnected,
        googleEmail,
        calendarSources,
        visibleExternalEvents,
        isSyncingGoogle,
        pendingCalendarAction,
        clearPendingCalendarAction,
        dismissToast,
        showToast,
        addTimeBlock,
        updateTimeBlock,
        deleteTimeBlock,
        toggleBlockStatus,
        dismissConflictNote,
        addProject,
        updateProject,
        toggleArchiveProject,
        setMonthlyGoal,
        updateSettings,
        importWorkspaceState,
        exportWorkspaceJson,
        clearAllWorkspaceData,
        startTimerForBlock,
        pauseTimer,
        resumeTimer,
        stopAndCommitTimer,
        discardTimer,
        connectGoogleCalendar,
        disconnectGoogleCalendar,
        syncGoogleCalendar,
        toggleCalendarVisibility,
        exportBlockToGoogle,
        requestPushGoogleUpdate,
        requestDeleteGoogleBlock,
      }}
    >
      {children}
    </XFlowContext.Provider>
  );
};

export function useXFlow(): XFlowContextValue {
  const ctx = useContext(XFlowContext);
  if (!ctx) throw new Error('useXFlow must be used within an XFlowProvider');
  return ctx;
}
