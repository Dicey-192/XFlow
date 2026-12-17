import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { User } from 'firebase/auth';
import { createEmptyState } from '../data/defaultState';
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
  clearAllFirestoreData,
  deleteBlockDoc,
  deleteSeriesDoc,
  loadUserWorkspaceFromFirestore,
  saveWorkspaceMetaToFirestore,
  syncFullStateToFirestore,
  upsertBlockDoc,
  upsertProjectDoc,
  upsertSeriesDoc,
} from '../lib/firestoreStore';
import {
  clearGoogleAccessToken,
  deleteCurrentAccount,
  getGoogleAccessToken,
  googleSignIn,
  googleSignOut,
  initAccountListener,
} from '../lib/googleAuth';
import {
  hasLocalData,
  loadLocalAsync,
  loadLocalSync,
  sanitizeState,
  saveLocalWorkspace,
} from '../lib/localPersistence';
import {
  ActiveTimer,
  BlockStatus,
  GoogleCalendarEvent,
  GoogleCalendarSource,
  Project,
  RecurringSeries,
  TimeBlock,
  XFlowPersistedState,
  XFlowSettings,
} from '../types/xflow';
import { addDays, CURRENCY_META, toISODate } from '../utils/formatters';
import {
  parseVirtualOccurrenceId,
  resolveScheduleBlocks,
  toRRuleString,
} from '../utils/recurrence';

const LOCAL_MODE_FLAG_KEY = 'xflow_local_mode_v1';

export type RecurrenceEditScope = 'single' | 'future' | 'all';

export interface PendingCalendarAction {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

interface XFlowContextValue {
  // Auth & loading state
  isCheckingAuth: boolean;
  isHydratingCloud: boolean;
  needsAuthGate: boolean;
  authUser: User | null;
  accountEmail: string | null;
  accountName: string | null;
  signInWithGoogle: () => Promise<void>;
  continueLocally: () => void;
  signOutUser: () => Promise<void>;
  deleteUserAccount: () => Promise<void>;
  // Data
  projects: Project[];
  timeBlocks: TimeBlock[];
  recurringSeries: RecurringSeries[];
  resolvedBlocks: TimeBlock[];
  monthlyGoal: number; // GBP base
  settings: XFlowSettings;
  activeTimer: ActiveTimer | null;
  liveElapsedSeconds: number;
  toastMessage: string | null;
  // Google Calendar sync
  googleConnected: boolean;
  googleEmail: string | null;
  calendarSources: GoogleCalendarSource[];
  visibleExternalEvents: GoogleCalendarEvent[];
  isSyncingGoogle: boolean;
  pendingCalendarAction: PendingCalendarAction | null;
  clearPendingCalendarAction: () => void;
  dismissToast: () => void;
  showToast: (message: string) => void;
  // Blocks & Recurring Series
  addTimeBlock: (block: Omit<TimeBlock, 'id'>, exportCalendarId?: string) => TimeBlock;
  updateTimeBlock: (id: string, updates: Partial<Omit<TimeBlock, 'id'>>) => void;
  deleteTimeBlock: (id: string) => void;
  toggleBlockStatus: (id: string) => void;
  dismissConflictNote: (blockId: string) => void;
  addRecurringSeries: (
    series: Omit<RecurringSeries, 'id' | 'excludedDates' | 'completedDates'>,
    exportCalendarId?: string
  ) => RecurringSeries;
  editRecurringOccurrence: (
    block: TimeBlock,
    scope: RecurrenceEditScope,
    updates: {
      title: string;
      projectId: string;
      date: string;
      startHour: number;
      durationHours: number;
      status: BlockStatus;
      billingMode?: TimeBlock['billingMode'];
      hourlyRateOverride?: number;
      fixedPrice?: number;
      notes?: string;
      reminderMinutes?: number;
      rule?: RecurringSeries['rule'];
    }
  ) => void;
  deleteRecurringOccurrence: (block: TimeBlock, scope: RecurrenceEditScope) => void;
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

function deriveInitials(name?: string | null, email?: string | null): string {
  const src = (name || email || '').trim();
  if (!src) return '';
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

export const XFlowProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isHydratingCloud, setIsHydratingCloud] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [localModeChosen, setLocalModeChosen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LOCAL_MODE_FLAG_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [state, setState] = useState<XFlowPersistedState>(() => loadLocalSync('local'));
  const stateRef = useRef(state);
  stateRef.current = state;

  const isHydratedRef = useRef(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [calendarSources, setCalendarSources] = useState<GoogleCalendarSource[]>([]);
  const [externalEvents, setExternalEvents] = useState<GoogleCalendarEvent[]>([]);
  const [isSyncingGoogle, setIsSyncingGoogle] = useState(false);
  const [pendingCalendarAction, setPendingCalendarAction] =
    useState<PendingCalendarAction | null>(null);

  const showToast = useCallback((message: string) => setToastMessage(message), []);
  const dismissToast = useCallback(() => setToastMessage(null), []);
  const clearPendingCalendarAction = useCallback(() => setPendingCalendarAction(null), []);

  const storageScope = authUser ? `user:${authUser.uid}` : 'local';
  const needsAuthGate = !isCheckingAuth && !authUser && !localModeChosen;

  // Listen to Firebase Auth state (persisted across refreshes)
  useEffect(() => {
    const unsub = initAccountListener((user, token) => {
      setAuthUser(user);
      if (user && token) {
        setGoogleConnected(true);
        setGoogleEmail(user.email ?? 'Google Account');
      } else {
        setGoogleConnected(false);
        setGoogleEmail(user?.email ?? null);
      }
      setIsCheckingAuth(false);
    });
    return unsub;
  }, []);

  // Hydrate workspace from local cache & Firestore whenever user session changes
  useEffect(() => {
    if (isCheckingAuth) return;
    let cancelled = false;
    isHydratedRef.current = false;

    const hydrate = async () => {
      if (!authUser) {
        const asyncLocal = await loadLocalAsync('local');
        if (cancelled) return;
        const resolved = asyncLocal ?? loadLocalSync('local');
        setState(resolved);
        isHydratedRef.current = true;
        return;
      }

      const uid = authUser.uid;
      const scopeKey = `user:${uid}`;

      // Immediately show cached user data while syncing cloud state
      const cachedUserLocal = (await loadLocalAsync(scopeKey)) ?? loadLocalSync(scopeKey);
      if (!cancelled) {
        setState(cachedUserLocal);
      }

      setIsHydratingCloud(true);
      try {
        const remote = await loadUserWorkspaceFromFirestore(uid);
        if (cancelled) return;

        if (remote.exists) {
          const nextState = { ...remote.state };
          if (!nextState.settings.profile.name && authUser.displayName) {
            nextState.settings = {
              ...nextState.settings,
              profile: {
                ...nextState.settings.profile,
                name: authUser.displayName,
                avatarInitials:
                  nextState.settings.profile.avatarInitials ||
                  deriveInitials(authUser.displayName, authUser.email),
              },
            };
          }
          setState(nextState);
          saveLocalWorkspace(scopeKey, nextState);
        } else {
          // First sign-in: migrate any local-only workspace items if present
          const seedFromLocal = hasLocalData(scopeKey)
            ? cachedUserLocal
            : hasLocalData('local')
            ? loadLocalSync('local')
            : createEmptyState();

          if (!seedFromLocal.settings.profile.name && authUser.displayName) {
            seedFromLocal.settings = {
              ...seedFromLocal.settings,
              profile: {
                ...seedFromLocal.settings.profile,
                name: authUser.displayName,
                avatarInitials:
                  seedFromLocal.settings.profile.avatarInitials ||
                  deriveInitials(authUser.displayName, authUser.email),
              },
            };
          }

          setState(seedFromLocal);
          saveLocalWorkspace(scopeKey, seedFromLocal);
          await syncFullStateToFirestore(uid, seedFromLocal);
        }
      } catch (err) {
        console.error('Cloud hydration error:', err);
      } finally {
        if (!cancelled) {
          setIsHydratingCloud(false);
          isHydratedRef.current = true;
        }
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [isCheckingAuth, authUser]);

  // Immediate local persistence (localStorage + IndexedDB) on every state update
  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveLocalWorkspace(storageScope, state);
  }, [storageScope, state]);

  // Debounced Firestore sync for meta/settings/monthlyGoal/hiddenCalendarIds
  useEffect(() => {
    if (!isHydratedRef.current || !authUser) return;
    const timer = window.setTimeout(() => {
      void saveWorkspaceMetaToFirestore(authUser.uid, stateRef.current).catch((err) => {
        console.error('Failed saving workspace meta:', err);
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [authUser, state.settings, state.monthlyGoal, state.hiddenCalendarIds]);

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

  const resolvedBlocks = useMemo(() => {
    const todayIso = toISODate(new Date());
    return resolveScheduleBlocks(
      state.timeBlocks,
      state.recurringSeries,
      addDays(todayIso, -90),
      addDays(todayIso, 180)
    );
  }, [state.timeBlocks, state.recurringSeries]);

  const syncGoogleCalendar = useCallback(async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setCalendarSources([]);
      setExternalEvents([]);
      return;
    }

    setIsSyncingGoogle(true);
    const today = toISODate(new Date());
    const timeMinUtc = `${addDays(today, -30)}T00:00:00.000Z`;
    const timeMaxUtc = `${addDays(today, 60)}T23:59:59.999Z`;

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
              const updatedBlock: TimeBlock = {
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
              if (authUser) {
                void upsertBlockDoc(authUser.uid, updatedBlock, false, prev).catch(console.error);
              }
              return updatedBlock;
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
        showToast('Google Calendar session expired — reconnect in Calendar');
      } else {
        showToast('Could not sync Google Calendar');
      }
    } finally {
      setIsSyncingGoogle(false);
    }
  }, [authUser, state.hiddenCalendarIds, state.settings.calendar.twoWaySync, showToast]);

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

  const signInWithGoogle = useCallback(async () => {
    const res = await googleSignIn();
    try {
      localStorage.removeItem(LOCAL_MODE_FLAG_KEY);
    } catch {
      // Ignore
    }
    setLocalModeChosen(false);
    setAuthUser(res.user);
    setGoogleConnected(true);
    setGoogleEmail(res.user.email ?? 'Google Account');
    showToast(`Signed in as ${res.user.email ?? 'Google User'}`);
  }, [showToast]);

  const continueLocally = useCallback(() => {
    try {
      localStorage.setItem(LOCAL_MODE_FLAG_KEY, '1');
    } catch {
      // Ignore
    }
    setLocalModeChosen(true);
  }, []);

  const signOutUser = useCallback(async () => {
    await googleSignOut();
    try {
      localStorage.removeItem(LOCAL_MODE_FLAG_KEY);
    } catch {
      // Ignore
    }
    setLocalModeChosen(false);
    setAuthUser(null);
    setGoogleConnected(false);
    setGoogleEmail(null);
    setCalendarSources([]);
    setExternalEvents([]);
    showToast('Signed out');
  }, [showToast]);

  const deleteUserAccount = useCallback(async () => {
    const uid = authUser?.uid;
    if (uid) {
      await clearAllFirestoreData(uid, createEmptyState());
    }
    await deleteCurrentAccount();
    try {
      localStorage.removeItem(LOCAL_MODE_FLAG_KEY);
    } catch {
      // Ignore
    }
    setLocalModeChosen(false);
    setAuthUser(null);
    setGoogleConnected(false);
    setGoogleEmail(null);
    setCalendarSources([]);
    setExternalEvents([]);
    setState(createEmptyState());
    showToast('Account deleted');
  }, [authUser?.uid, showToast]);

  const connectGoogleCalendar = useCallback(async () => {
    await signInWithGoogle();
  }, [signInWithGoogle]);

  const disconnectGoogleCalendar = useCallback(async () => {
    clearGoogleAccessToken();
    setGoogleConnected(false);
    setCalendarSources([]);
    setExternalEvents([]);
    showToast('Google Calendar sync paused');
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
    (block: Pick<TimeBlock, 'title' | 'projectId' | 'date' | 'startHour' | 'durationHours' | 'billingMode' | 'hourlyRateOverride' | 'fixedPrice' | 'notes' | 'reminderMinutes'>) => {
      const proj = stateRef.current.projects.find((p) => p.id === block.projectId);
      const { startUtc, endUtc } = blockToUtcRange(
        block.date,
        block.startHour,
        block.durationHours
      );
      const currencySymbol = CURRENCY_META[stateRef.current.settings.rates.currency]?.symbol ?? '£';
      const isBillable = Boolean(block.billingMode || proj?.billable);
      const effectiveMode = block.billingMode ?? proj?.billingMode;
      const description = stateRef.current.settings.privacy.stripCalendarDescriptions
        ? 'Synced from xflow'
        : [
            proj ? `Project: ${proj.name}${proj.client ? ` (${proj.client})` : ''}` : '',
            isBillable
              ? effectiveMode === 'fixed'
                ? `Fixed Price: ${currencySymbol}${Math.round(
                    block.fixedPrice ?? proj?.fixedPrice ?? 0
                  )}`
                : `Hourly Rate: ${currencySymbol}${Math.round(
                    block.hourlyRateOverride ?? proj?.hourlyRate ?? 0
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
        timezone: stateRef.current.settings.profile.timezone || getLocalTimezone(),
        reminderMinutes:
          block.reminderMinutes ?? stateRef.current.settings.calendar.defaultReminderMinutes,
      };
    },
    []
  );

  const exportBlockToGoogle = useCallback(
    async (blockId: string, calendarId: string) => {
      const block = stateRef.current.timeBlocks.find((b) => b.id === blockId);
      const token = getGoogleAccessToken();
      if (!block || !token) throw new Error('Connect Google Calendar first');
      const created = await createGoogleCalendarEvent(token, calendarId, buildPayload(block));
      const syncMeta = {
        calendarId,
        eventId: created.eventId,
        etag: created.etag,
        lastSyncedAt: new Date().toISOString(),
      };
      setState((prev) => {
        const nextBlocks = prev.timeBlocks.map((b) =>
          b.id === blockId ? { ...b, externalSync: syncMeta } : b
        );
        const updated = nextBlocks.find((b) => b.id === blockId);
        if (updated && authUser) {
          void upsertBlockDoc(authUser.uid, updated, false, prev).catch(console.error);
        }
        return { ...prev, timeBlocks: nextBlocks };
      });
      showToast(`Exported "${block.title}" to Google Calendar`);
      void syncGoogleCalendar();
    },
    [authUser, buildPayload, showToast, syncGoogleCalendar]
  );

  const requestPushGoogleUpdate = useCallback(
    (blockId: string) => {
      const block = stateRef.current.timeBlocks.find((b) => b.id === blockId);
      if (!block?.externalSync) return;
      const syncMeta = block.externalSync;
      setPendingCalendarAction({
        title: 'Update event in Google Calendar?',
        description: `Push updated title and timing for "${block.title}" to your Google Calendar.`,
        confirmLabel: 'Update Event',
        onConfirm: async () => {
          const token = getGoogleAccessToken();
          if (!token) throw new Error('Reconnect Google Calendar first');
          const res = await updateGoogleCalendarEvent(
            token,
            syncMeta.calendarId,
            syncMeta.eventId,
            buildPayload(block)
          );
          setState((prev) => {
            const nextBlocks = prev.timeBlocks.map((b) =>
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
            );
            const updated = nextBlocks.find((b) => b.id === blockId);
            if (updated && authUser) {
              void upsertBlockDoc(authUser.uid, updated, false, prev).catch(console.error);
            }
            return { ...prev, timeBlocks: nextBlocks };
          });
          showToast('Google Calendar event updated');
          void syncGoogleCalendar();
        },
      });
    },
    [authUser, buildPayload, showToast, syncGoogleCalendar]
  );

  const requestDeleteGoogleBlock = useCallback(
    (blockId: string) => {
      const block = stateRef.current.timeBlocks.find((b) => b.id === blockId);
      if (!block) return;
      const syncMeta = block.externalSync;
      if (!syncMeta) {
        setState((prev) => ({
          ...prev,
          timeBlocks: prev.timeBlocks.filter((b) => b.id !== blockId),
        }));
        if (authUser) void deleteBlockDoc(authUser.uid, blockId).catch(console.error);
        showToast('Time block removed');
        return;
      }
      setPendingCalendarAction({
        title: `Delete "${block.title}" from Google Calendar?`,
        description:
          'This block is linked to Google Calendar. Confirm to delete both the xflow block and the Google Calendar event.',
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
          if (authUser) void deleteBlockDoc(authUser.uid, blockId).catch(console.error);
          showToast('Deleted block and Google event');
          void syncGoogleCalendar();
        },
      });
    },
    [authUser, showToast, syncGoogleCalendar]
  );

  const addTimeBlock = useCallback(
    (block: Omit<TimeBlock, 'id'>, exportCalendarId?: string): TimeBlock => {
      const newBlock: TimeBlock = {
        ...block,
        id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      setState((prev) => {
        const next = { ...prev, timeBlocks: [...prev.timeBlocks, newBlock] };
        if (authUser) {
          void upsertBlockDoc(authUser.uid, newBlock, true, next).catch(console.error);
        }
        return next;
      });
      showToast(`Added "${newBlock.title}"`);

      if (exportCalendarId) {
        const token = getGoogleAccessToken();
        if (token) {
          void createGoogleCalendarEvent(token, exportCalendarId, buildPayload(newBlock))
            .then((created) => {
              const syncMeta = {
                calendarId: exportCalendarId,
                eventId: created.eventId,
                etag: created.etag,
                lastSyncedAt: new Date().toISOString(),
              };
              setState((prev) => {
                const nextBlocks = prev.timeBlocks.map((b) =>
                  b.id === newBlock.id ? { ...b, externalSync: syncMeta } : b
                );
                const updated = nextBlocks.find((b) => b.id === newBlock.id);
                if (updated && authUser) {
                  void upsertBlockDoc(authUser.uid, updated, false, prev).catch(console.error);
                }
                return { ...prev, timeBlocks: nextBlocks };
              });
              void syncGoogleCalendar();
            })
            .catch(() => {
              showToast('Saved locally — Google Calendar push needs reconnect');
            });
        }
      }

      return newBlock;
    },
    [authUser, buildPayload, showToast, syncGoogleCalendar]
  );

  const updateTimeBlock = useCallback(
    (id: string, updates: Partial<Omit<TimeBlock, 'id'>>) => {
      let updatedBlock: TimeBlock | undefined;
      setState((prev) => {
        const nextBlocks = prev.timeBlocks.map((b) => {
          if (b.id !== id) return b;
          updatedBlock = { ...b, ...updates };
          return updatedBlock;
        });
        const next = { ...prev, timeBlocks: nextBlocks };
        if (updatedBlock && authUser) {
          void upsertBlockDoc(authUser.uid, updatedBlock, false, next).catch(console.error);
        }
        return next;
      });
      showToast('Time block updated');

      if (updatedBlock?.externalSync && googleConnected) {
        requestPushGoogleUpdate(id);
      }
    },
    [authUser, googleConnected, requestPushGoogleUpdate, showToast]
  );

  const deleteTimeBlock = useCallback(
    (id: string) => {
      const existing = stateRef.current.timeBlocks.find((b) => b.id === id);
      if (existing?.externalSync && googleConnected) {
        requestDeleteGoogleBlock(id);
        return;
      }
      setState((prev) => ({
        ...prev,
        timeBlocks: prev.timeBlocks.filter((b) => b.id !== id),
        activeTimer: prev.activeTimer?.blockId === id ? null : prev.activeTimer,
      }));
      if (authUser) {
        void deleteBlockDoc(authUser.uid, id).catch(console.error);
      }
      showToast('Time block removed');
    },
    [authUser, googleConnected, requestDeleteGoogleBlock, showToast]
  );

  const toggleBlockStatus = useCallback(
    (id: string) => {
      const virtualRef = parseVirtualOccurrenceId(id);
      if (virtualRef) {
        setState((prev) => {
          let msg = '';
          const nextSeries = prev.recurringSeries.map((s) => {
            if (s.id !== virtualRef.seriesId) return s;
            const completed = new Set(s.completedDates ?? []);
            if (completed.has(virtualRef.occurrenceDate)) {
              completed.delete(virtualRef.occurrenceDate);
              msg = 'Marked upcoming';
            } else {
              completed.add(virtualRef.occurrenceDate);
              msg = 'Block Earned';
            }
            const updated: RecurringSeries = {
              ...s,
              completedDates: Array.from(completed),
            };
            if (authUser) {
              void upsertSeriesDoc(authUser.uid, updated, false, prev).catch(console.error);
            }
            return updated;
          });
          if (msg) setToastMessage(msg);
          return { ...prev, recurringSeries: nextSeries };
        });
        return;
      }

      setState((prev) => {
        let msg = '';
        const nextBlocks = prev.timeBlocks.map((b) => {
          if (b.id !== id) return b;
          const nextStatus: BlockStatus = b.status === 'completed' ? 'scheduled' : 'completed';
          msg = nextStatus === 'completed' ? 'Block Earned' : 'Marked upcoming';
          const updated = { ...b, status: nextStatus };
          if (authUser) {
            void upsertBlockDoc(authUser.uid, updated, false, prev).catch(console.error);
          }
          return updated;
        });
        if (msg) setToastMessage(msg);
        return { ...prev, timeBlocks: nextBlocks };
      });
    },
    [authUser]
  );

  const dismissConflictNote = useCallback(
    (blockId: string) => {
      setState((prev) => {
        const nextBlocks = prev.timeBlocks.map((b) => {
          if (b.id !== blockId || !b.externalSync) return b;
          const updated = {
            ...b,
            externalSync: { ...b.externalSync, conflictNote: undefined },
          };
          if (authUser) {
            void upsertBlockDoc(authUser.uid, updated, false, prev).catch(console.error);
          }
          return updated;
        });
        return { ...prev, timeBlocks: nextBlocks };
      });
    },
    [authUser]
  );

  const addRecurringSeries = useCallback(
    (
      seriesInput: Omit<RecurringSeries, 'id' | 'excludedDates' | 'completedDates'>,
      exportCalendarId?: string
    ): RecurringSeries => {
      const newSeries: RecurringSeries = {
        ...seriesInput,
        id: `ser-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        excludedDates: [],
        completedDates: [],
      };
      setState((prev) => {
        const next = { ...prev, recurringSeries: [...prev.recurringSeries, newSeries] };
        if (authUser) {
          void upsertSeriesDoc(authUser.uid, newSeries, true, next).catch(console.error);
        }
        return next;
      });
      showToast(`Scheduled recurring "${newSeries.title}"`);

      if (exportCalendarId) {
        const token = getGoogleAccessToken();
        if (token) {
          const payload = {
            ...buildPayload({
              title: newSeries.title,
              projectId: newSeries.projectId,
              date: newSeries.rule.startDate,
              startHour: newSeries.startHour,
              durationHours: newSeries.durationHours,
              billingMode: newSeries.billingMode,
              hourlyRateOverride: newSeries.hourlyRateOverride,
              fixedPrice: newSeries.fixedPrice,
              notes: newSeries.notes,
              reminderMinutes: newSeries.reminderMinutes,
            }),
            recurrence: [toRRuleString(newSeries.rule)],
          };
          void createGoogleCalendarEvent(token, exportCalendarId, payload)
            .then((created) => {
              const syncMeta = {
                calendarId: exportCalendarId,
                eventId: created.eventId,
                etag: created.etag,
                lastSyncedAt: new Date().toISOString(),
              };
              setState((prev) => {
                const nextSeries = prev.recurringSeries.map((s) =>
                  s.id === newSeries.id ? { ...s, externalSync: syncMeta } : s
                );
                const updated = nextSeries.find((s) => s.id === newSeries.id);
                if (updated && authUser) {
                  void upsertSeriesDoc(authUser.uid, updated, false, prev).catch(console.error);
                }
                return { ...prev, recurringSeries: nextSeries };
              });
              void syncGoogleCalendar();
            })
            .catch(() => {
              showToast('Recurring series saved locally — reconnect Google to push');
            });
        }
      }

      return newSeries;
    },
    [authUser, buildPayload, showToast, syncGoogleCalendar]
  );

  const editRecurringOccurrence = useCallback(
    (
      block: TimeBlock,
      scope: RecurrenceEditScope,
      updates: {
        title: string;
        projectId: string;
        date: string;
        startHour: number;
        durationHours: number;
        status: BlockStatus;
        billingMode?: TimeBlock['billingMode'];
        hourlyRateOverride?: number;
        fixedPrice?: number;
        notes?: string;
        reminderMinutes?: number;
        rule?: RecurringSeries['rule'];
      }
    ) => {
      const seriesId = block.seriesId;
      const occDate = block.occurrenceDate ?? block.date;
      if (!seriesId) return;

      if (scope === 'single') {
        const detachedId = block.isRecurringVirtual
          ? `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
          : block.id;
        const detachedBlock: TimeBlock = {
          id: detachedId,
          title: updates.title,
          projectId: updates.projectId,
          date: updates.date,
          startHour: updates.startHour,
          durationHours: updates.durationHours,
          status: updates.status,
          billingMode: updates.billingMode,
          hourlyRateOverride: updates.hourlyRateOverride,
          fixedPrice: updates.fixedPrice,
          notes: updates.notes,
          reminderMinutes: updates.reminderMinutes,
          seriesId,
          occurrenceDate: occDate,
        };

        setState((prev) => {
          const nextSeries = prev.recurringSeries.map((s) => {
            if (s.id !== seriesId) return s;
            const excluded = Array.from(new Set([...(s.excludedDates ?? []), occDate]));
            const updatedSeries = { ...s, excludedDates: excluded };
            if (authUser) {
              void upsertSeriesDoc(authUser.uid, updatedSeries, false, prev).catch(console.error);
            }
            return updatedSeries;
          });
          const exists = prev.timeBlocks.some((b) => b.id === detachedId);
          const nextBlocks = exists
            ? prev.timeBlocks.map((b) => (b.id === detachedId ? detachedBlock : b))
            : [...prev.timeBlocks, detachedBlock];
          const next = { ...prev, recurringSeries: nextSeries, timeBlocks: nextBlocks };
          if (authUser) {
            void upsertBlockDoc(authUser.uid, detachedBlock, !exists, next).catch(console.error);
          }
          return next;
        });
        showToast('Updated this occurrence');
        return;
      }

      const targetSeries = stateRef.current.recurringSeries.find((s) => s.id === seriesId);
      if (!targetSeries) return;

      if (scope === 'future' && occDate > targetSeries.rule.startDate) {
        const prevEnd = addDays(occDate, -1);
        const newSeries: RecurringSeries = {
          id: `ser-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: updates.title,
          projectId: updates.projectId,
          startHour: updates.startHour,
          durationHours: updates.durationHours,
          billingMode: updates.billingMode,
          hourlyRateOverride: updates.hourlyRateOverride,
          fixedPrice: updates.fixedPrice,
          notes: updates.notes,
          reminderMinutes: updates.reminderMinutes,
          rule: {
            ...(updates.rule ?? targetSeries.rule),
            startDate: occDate,
          },
          excludedDates: [],
          completedDates: updates.status === 'completed' ? [occDate] : [],
        };

        setState((prev) => {
          const nextSeries = [
            ...prev.recurringSeries.map((s) => {
              if (s.id !== seriesId) return s;
              const updatedOld: RecurringSeries = {
                ...s,
                rule: { ...s.rule, endDate: prevEnd },
                excludedDates: (s.excludedDates ?? []).filter((d) => d < occDate),
                completedDates: (s.completedDates ?? []).filter((d) => d < occDate),
              };
              if (authUser) {
                void upsertSeriesDoc(authUser.uid, updatedOld, false, prev).catch(console.error);
              }
              return updatedOld;
            }),
            newSeries,
          ];
          const nextBlocks = prev.timeBlocks.filter((b) => {
            if (b.seriesId === seriesId && (b.occurrenceDate ?? b.date) >= occDate) {
              if (authUser) void deleteBlockDoc(authUser.uid, b.id).catch(console.error);
              return false;
            }
            return true;
          });
          const next = { ...prev, recurringSeries: nextSeries, timeBlocks: nextBlocks };
          if (authUser) {
            void upsertSeriesDoc(authUser.uid, newSeries, true, next).catch(console.error);
          }
          return next;
        });
        showToast('Updated this and future occurrences');
        return;
      }

      // scope === 'all' (or future starting from original startDate)
      const updatedAll: RecurringSeries = {
        ...targetSeries,
        title: updates.title,
        projectId: updates.projectId,
        startHour: updates.startHour,
        durationHours: updates.durationHours,
        billingMode: updates.billingMode,
        hourlyRateOverride: updates.hourlyRateOverride,
        fixedPrice: updates.fixedPrice,
        notes: updates.notes,
        reminderMinutes: updates.reminderMinutes,
        rule: updates.rule ?? targetSeries.rule,
      };
      setState((prev) => {
        const nextSeries = prev.recurringSeries.map((s) => (s.id === seriesId ? updatedAll : s));
        const next = { ...prev, recurringSeries: nextSeries };
        if (authUser) {
          void upsertSeriesDoc(authUser.uid, updatedAll, false, next).catch(console.error);
        }
        return next;
      });
      showToast('Updated recurring series');

      if (updatedAll.externalSync && googleConnected) {
        const syncMeta = updatedAll.externalSync;
        setPendingCalendarAction({
          title: 'Update recurring series in Google Calendar?',
          description: `Push updated recurring rule and timing for "${updatedAll.title}" to Google Calendar.`,
          confirmLabel: 'Update Series',
          onConfirm: async () => {
            const token = getGoogleAccessToken();
            if (!token) throw new Error('Reconnect Google Calendar first');
            await updateGoogleCalendarEvent(token, syncMeta.calendarId, syncMeta.eventId, {
              ...buildPayload({
                title: updatedAll.title,
                projectId: updatedAll.projectId,
                date: updatedAll.rule.startDate,
                startHour: updatedAll.startHour,
                durationHours: updatedAll.durationHours,
                billingMode: updatedAll.billingMode,
                hourlyRateOverride: updatedAll.hourlyRateOverride,
                fixedPrice: updatedAll.fixedPrice,
                notes: updatedAll.notes,
                reminderMinutes: updatedAll.reminderMinutes,
              }),
              recurrence: [toRRuleString(updatedAll.rule)],
            });
            showToast('Google Calendar recurring event updated');
            void syncGoogleCalendar();
          },
        });
      }
    },
    [authUser, buildPayload, googleConnected, showToast, syncGoogleCalendar]
  );

  const deleteRecurringOccurrence = useCallback(
    (block: TimeBlock, scope: RecurrenceEditScope) => {
      const seriesId = block.seriesId;
      const occDate = block.occurrenceDate ?? block.date;
      if (!seriesId) return;

      if (scope === 'single') {
        setState((prev) => {
          const nextSeries = prev.recurringSeries.map((s) => {
            if (s.id !== seriesId) return s;
            const excluded = Array.from(new Set([...(s.excludedDates ?? []), occDate]));
            const updated: RecurringSeries = {
              ...s,
              excludedDates: excluded,
              completedDates: (s.completedDates ?? []).filter((d) => d !== occDate),
            };
            if (authUser) {
              void upsertSeriesDoc(authUser.uid, updated, false, prev).catch(console.error);
            }
            return updated;
          });
          const nextBlocks = prev.timeBlocks.filter((b) => {
            if (!block.isRecurringVirtual && b.id === block.id) {
              if (authUser) void deleteBlockDoc(authUser.uid, b.id).catch(console.error);
              return false;
            }
            return true;
          });
          return { ...prev, recurringSeries: nextSeries, timeBlocks: nextBlocks };
        });
        showToast('Skipped occurrence');
        return;
      }

      const targetSeries = stateRef.current.recurringSeries.find((s) => s.id === seriesId);
      if (!targetSeries) return;

      if (scope === 'future' && occDate > targetSeries.rule.startDate) {
        const prevEnd = addDays(occDate, -1);
        setState((prev) => {
          const nextSeries = prev.recurringSeries.map((s) => {
            if (s.id !== seriesId) return s;
            const updated: RecurringSeries = {
              ...s,
              rule: { ...s.rule, endDate: prevEnd },
            };
            if (authUser) {
              void upsertSeriesDoc(authUser.uid, updated, false, prev).catch(console.error);
            }
            return updated;
          });
          const nextBlocks = prev.timeBlocks.filter((b) => {
            if (b.seriesId === seriesId && (b.occurrenceDate ?? b.date) >= occDate) {
              if (authUser) void deleteBlockDoc(authUser.uid, b.id).catch(console.error);
              return false;
            }
            return true;
          });
          return { ...prev, recurringSeries: nextSeries, timeBlocks: nextBlocks };
        });
        showToast('Removed this and future occurrences');
        return;
      }

      const removeAllLocally = () => {
        setState((prev) => ({
          ...prev,
          recurringSeries: prev.recurringSeries.filter((s) => s.id !== seriesId),
          timeBlocks: prev.timeBlocks.filter((b) => {
            if (b.seriesId === seriesId) {
              if (authUser) void deleteBlockDoc(authUser.uid, b.id).catch(console.error);
              return false;
            }
            return true;
          }),
        }));
        if (authUser) {
          void deleteSeriesDoc(authUser.uid, seriesId).catch(console.error);
        }
      };

      if (targetSeries.externalSync && googleConnected) {
        const syncMeta = targetSeries.externalSync;
        setPendingCalendarAction({
          title: `Delete recurring series "${targetSeries.title}"?`,
          description:
            'This recurring series is linked to Google Calendar. Confirm to remove both the xflow series and the Google Calendar recurring event.',
          confirmLabel: 'Delete Series',
          onConfirm: async () => {
            const token = getGoogleAccessToken();
            if (token) {
              await deleteGoogleCalendarEvent(token, syncMeta.calendarId, syncMeta.eventId);
            }
            removeAllLocally();
            showToast('Deleted recurring series and Google event');
            void syncGoogleCalendar();
          },
        });
      } else {
        removeAllLocally();
        showToast('Deleted recurring series');
      }
    },
    [authUser, googleConnected, showToast, syncGoogleCalendar]
  );

  const addProject = useCallback(
    (project: Omit<Project, 'id' | 'archived'>): Project => {
      const newProj: Project = {
        ...project,
        id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        archived: false,
      };
      setState((prev) => {
        const next = { ...prev, projects: [...prev.projects, newProj] };
        if (authUser) {
          void upsertProjectDoc(authUser.uid, newProj, true, next).catch(console.error);
        }
        return next;
      });
      showToast(`Created "${newProj.name}"`);
      return newProj;
    },
    [authUser, showToast]
  );

  const updateProject = useCallback(
    (id: string, updates: Partial<Omit<Project, 'id'>>) => {
      setState((prev) => {
        const nextProjects = prev.projects.map((p) => {
          if (p.id !== id) return p;
          const updated = { ...p, ...updates };
          if (authUser) {
            void upsertProjectDoc(authUser.uid, updated, false, prev).catch(console.error);
          }
          return updated;
        });
        return { ...prev, projects: nextProjects };
      });
      showToast('Project updated');
    },
    [authUser, showToast]
  );

  const toggleArchiveProject = useCallback(
    (id: string) => {
      setState((prev) => {
        const nextProjects = prev.projects.map((p) => {
          if (p.id !== id) return p;
          const updated = { ...p, archived: !p.archived };
          if (authUser) {
            void upsertProjectDoc(authUser.uid, updated, false, prev).catch(console.error);
          }
          return updated;
        });
        return { ...prev, projects: nextProjects };
      });
      showToast('Project archive status updated');
    },
    [authUser, showToast]
  );

  const setMonthlyGoal = useCallback(
    (goalGbp: number) => {
      if (!Number.isFinite(goalGbp) || goalGbp < 0) return;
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
    return JSON.stringify(sanitizeState(state), null, 2);
  }, [state]);

  const importWorkspaceState = useCallback(
    (jsonText: string) => {
      const parsed = JSON.parse(jsonText) as Partial<XFlowPersistedState>;
      if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.timeBlocks)) {
        throw new Error('Invalid xflow backup file');
      }
      const next = sanitizeState(parsed);
      setState(next);
      if (authUser) {
        void syncFullStateToFirestore(authUser.uid, next).catch(console.error);
      }
      showToast('Workspace restored from backup');
    },
    [authUser, showToast]
  );

  const clearAllWorkspaceData = useCallback(() => {
    const empty = createEmptyState();
    setState(empty);
    saveLocalWorkspace(storageScope, empty);
    if (authUser) {
      void clearAllFirestoreData(authUser.uid, empty).catch(console.error);
    }
    showToast('All data cleared');
  }, [authUser, storageScope, showToast]);

  const startTimerForBlock = useCallback(
    (blockId: string) => {
      const now = Date.now();
      setNowMs(now);

      const virtualRef = parseVirtualOccurrenceId(blockId);
      if (virtualRef) {
        setState((prev) => {
          const series = prev.recurringSeries.find((s) => s.id === virtualRef.seriesId);
          if (!series) return prev;
          const detached: TimeBlock = {
            id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: series.title,
            projectId: series.projectId,
            date: virtualRef.occurrenceDate,
            startHour: series.startHour,
            durationHours: series.durationHours,
            status: 'in_progress',
            billingMode: series.billingMode,
            hourlyRateOverride: series.hourlyRateOverride,
            fixedPrice: series.fixedPrice,
            notes: series.notes,
            reminderMinutes: series.reminderMinutes,
            seriesId: series.id,
            occurrenceDate: virtualRef.occurrenceDate,
          };
          const nextSeries = prev.recurringSeries.map((s) => {
            if (s.id !== series.id) return s;
            const updated: RecurringSeries = {
              ...s,
              excludedDates: Array.from(
                new Set([...(s.excludedDates ?? []), virtualRef.occurrenceDate])
              ),
            };
            if (authUser) {
              void upsertSeriesDoc(authUser.uid, updated, false, prev).catch(console.error);
            }
            return updated;
          });
          const next = {
            ...prev,
            recurringSeries: nextSeries,
            timeBlocks: [...prev.timeBlocks, detached],
            activeTimer: {
              blockId: detached.id,
              projectId: detached.projectId,
              title: detached.title,
              startedAtMs: now,
              accumulatedSec: 0,
              isRunning: true,
            },
          };
          if (authUser) {
            void upsertBlockDoc(authUser.uid, detached, true, next).catch(console.error);
          }
          return next;
        });
        showToast('Focus started');
        return;
      }

      setState((prev) => {
        const block = prev.timeBlocks.find((b) => b.id === blockId);
        if (!block) return prev;
        const nextBlocks = prev.timeBlocks.map((b) => {
          if (b.id !== blockId) return b;
          const updated: TimeBlock = { ...b, status: 'in_progress' };
          if (authUser) {
            void upsertBlockDoc(authUser.uid, updated, false, prev).catch(console.error);
          }
          return updated;
        });
        return {
          ...prev,
          timeBlocks: nextBlocks,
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
    [authUser, showToast]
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
      const nextBlocks = t.blockId
        ? prev.timeBlocks.map((b) => {
            if (b.id !== t.blockId) return b;
            const updated: TimeBlock = {
              ...b,
              status: 'completed',
              durationHours: Math.max(b.durationHours, loggedHours),
            };
            if (authUser) {
              void upsertBlockDoc(authUser.uid, updated, false, prev).catch(console.error);
            }
            return updated;
          })
        : prev.timeBlocks;
      return {
        ...prev,
        timeBlocks: nextBlocks,
        activeTimer: null,
      };
    });
    showToast('Focus completed · Earned');
  }, [authUser, showToast]);

  const discardTimer = useCallback(() => {
    setState((prev) => {
      const t = prev.activeTimer;
      if (!t) return prev;
      return {
        ...prev,
        timeBlocks: t.blockId
          ? prev.timeBlocks.map((b) => {
              if (b.id === t.blockId && b.status === 'in_progress') {
                const updated: TimeBlock = { ...b, status: 'scheduled' };
                if (authUser) {
                  void upsertBlockDoc(authUser.uid, updated, false, prev).catch(console.error);
                }
                return updated;
              }
              return b;
            })
          : prev.timeBlocks,
        activeTimer: null,
      };
    });
  }, [authUser]);

  return (
    <XFlowContext.Provider
      value={{
        isCheckingAuth,
        isHydratingCloud,
        needsAuthGate,
        authUser,
        accountEmail: authUser?.email ?? null,
        accountName: authUser?.displayName ?? null,
        signInWithGoogle,
        continueLocally,
        signOutUser,
        deleteUserAccount,
        projects: state.projects,
        timeBlocks: state.timeBlocks,
        recurringSeries: state.recurringSeries,
        resolvedBlocks,
        monthlyGoal: state.monthlyGoal,
        settings: state.settings,
        activeTimer: state.activeTimer,
        liveElapsedSeconds,
        toastMessage,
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
        addRecurringSeries,
        editRecurringOccurrence,
        deleteRecurringOccurrence,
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
