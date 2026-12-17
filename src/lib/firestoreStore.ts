import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { createEmptyState } from '../data/defaultState';
import { Project, RecurringSeries, TimeBlock, XFlowPersistedState } from '../types/xflow';
import { auth, db } from './firebaseClient';
import { mergeSettings } from './localPersistence';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function buildProjectPayload(uid: string, project: Project, isCreate: boolean) {
  const base = stripUndefinedDeep({
    name: project.name.slice(0, 160),
    client: (project.client ?? '').slice(0, 160),
    billingMode: project.billingMode === 'fixed' ? 'fixed' : 'hourly',
    hourlyRate: Math.max(0, Number(project.hourlyRate) || 0),
    fixedPrice: Math.max(0, Number(project.fixedPrice) || 0),
    billable: Boolean(project.billable),
    archived: Boolean(project.archived),
    updatedAt: serverTimestamp(),
  });
  return isCreate ? { ...base, ownerId: uid, createdAt: serverTimestamp() } : base;
}

function buildBlockPayload(
  uid: string,
  block: TimeBlock,
  isCreate: boolean,
  existingData?: Record<string, unknown>
) {
  const copy = { ...block };
  delete copy.isRecurringVirtual;
  const base: Record<string, unknown> = stripUndefinedDeep({
    title: copy.title.slice(0, 200),
    projectId: (copy.projectId ?? '').slice(0, 128),
    date: copy.date,
    startHour: copy.startHour,
    durationHours: Math.max(1 / 60, Math.min(24, copy.durationHours)),
    status: copy.status,
    billingMode: copy.billingMode,
    hourlyRateOverride: copy.hourlyRateOverride,
    fixedPrice: copy.fixedPrice,
    notes: copy.notes ? copy.notes.slice(0, 1000) : undefined,
    reminderMinutes: copy.reminderMinutes,
    externalSync: copy.externalSync,
    seriesId: copy.seriesId,
    occurrenceDate: copy.occurrenceDate,
    updatedAt: serverTimestamp(),
  });
  if (isCreate) {
    return { ...base, ownerId: uid, createdAt: serverTimestamp() };
  }
  const optionalKeys = [
    'billingMode',
    'hourlyRateOverride',
    'fixedPrice',
    'notes',
    'reminderMinutes',
    'externalSync',
    'seriesId',
    'occurrenceDate',
  ];
  for (const key of optionalKeys) {
    if (base[key] === undefined && existingData && key in existingData) {
      base[key] = deleteField();
    }
  }
  return base;
}

function buildSeriesPayload(
  uid: string,
  series: RecurringSeries,
  isCreate: boolean,
  existingData?: Record<string, unknown>
) {
  const base: Record<string, unknown> = stripUndefinedDeep({
    title: series.title.slice(0, 200),
    projectId: (series.projectId ?? '').slice(0, 128),
    startHour: series.startHour,
    durationHours: Math.max(1 / 60, Math.min(24, series.durationHours)),
    billingMode: series.billingMode,
    hourlyRateOverride: series.hourlyRateOverride,
    fixedPrice: series.fixedPrice,
    notes: series.notes ? series.notes.slice(0, 1000) : undefined,
    reminderMinutes: series.reminderMinutes,
    rule: stripUndefinedDeep(series.rule),
    excludedDates: (series.excludedDates ?? []).slice(0, 500),
    completedDates: (series.completedDates ?? []).slice(0, 500),
    externalSync: series.externalSync,
    updatedAt: serverTimestamp(),
  });
  if (isCreate) {
    return { ...base, ownerId: uid, createdAt: serverTimestamp() };
  }
  const optionalKeys = [
    'billingMode',
    'hourlyRateOverride',
    'fixedPrice',
    'notes',
    'reminderMinutes',
    'externalSync',
  ];
  for (const key of optionalKeys) {
    if (base[key] === undefined && existingData && key in existingData) {
      base[key] = deleteField();
    }
  }
  return base;
}

export async function loadUserWorkspaceFromFirestore(uid: string): Promise<{
  exists: boolean;
  state: XFlowPersistedState;
}> {
  const userPath = `users/${uid}`;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) {
      return { exists: false, state: createEmptyState() };
    }

    const userData = userSnap.data() as {
      monthlyGoal?: number;
      hiddenCalendarIds?: string[];
      settings?: XFlowPersistedState['settings'];
    };

    const projectsPath = `users/${uid}/projects`;
    const blocksPath = `users/${uid}/blocks`;
    const seriesPath = `users/${uid}/series`;

    const [projSnap, blocksSnap, seriesSnap] = await Promise.all([
      getDocs(query(collection(db, projectsPath), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, blocksPath), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, seriesPath), where('ownerId', '==', uid), limit(500))),
    ]);

    const projects: Project[] = projSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? ''),
        client: String(data.client ?? ''),
        billingMode: data.billingMode === 'fixed' ? 'fixed' : 'hourly',
        hourlyRate: Number(data.hourlyRate ?? 0),
        fixedPrice: Number(data.fixedPrice ?? 0),
        billable: Boolean(data.billable),
        archived: Boolean(data.archived),
      };
    });

    const timeBlocks: TimeBlock[] = blocksSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title ?? ''),
        projectId: String(data.projectId ?? ''),
        date: String(data.date ?? ''),
        startHour: Number(data.startHour ?? 9),
        durationHours: Number(data.durationHours ?? 1),
        status:
          data.status === 'completed' || data.status === 'in_progress' ? data.status : 'scheduled',
        billingMode: data.billingMode,
        hourlyRateOverride:
          typeof data.hourlyRateOverride === 'number' ? data.hourlyRateOverride : undefined,
        fixedPrice: typeof data.fixedPrice === 'number' ? data.fixedPrice : undefined,
        notes: typeof data.notes === 'string' ? data.notes : undefined,
        reminderMinutes:
          typeof data.reminderMinutes === 'number' ? data.reminderMinutes : undefined,
        externalSync: data.externalSync,
        seriesId: typeof data.seriesId === 'string' ? data.seriesId : undefined,
        occurrenceDate: typeof data.occurrenceDate === 'string' ? data.occurrenceDate : undefined,
      };
    });

    const recurringSeries: RecurringSeries[] = seriesSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title ?? ''),
        projectId: String(data.projectId ?? ''),
        startHour: Number(data.startHour ?? 9),
        durationHours: Number(data.durationHours ?? 1),
        billingMode: data.billingMode,
        hourlyRateOverride:
          typeof data.hourlyRateOverride === 'number' ? data.hourlyRateOverride : undefined,
        fixedPrice: typeof data.fixedPrice === 'number' ? data.fixedPrice : undefined,
        notes: typeof data.notes === 'string' ? data.notes : undefined,
        reminderMinutes:
          typeof data.reminderMinutes === 'number' ? data.reminderMinutes : undefined,
        rule: data.rule,
        excludedDates: Array.isArray(data.excludedDates) ? data.excludedDates : [],
        completedDates: Array.isArray(data.completedDates) ? data.completedDates : [],
        externalSync: data.externalSync,
      };
    });

    return {
      exists: true,
      state: {
        projects,
        timeBlocks,
        recurringSeries,
        hiddenCalendarIds: Array.isArray(userData.hiddenCalendarIds)
          ? userData.hiddenCalendarIds
          : [],
        monthlyGoal: typeof userData.monthlyGoal === 'number' ? userData.monthlyGoal : 0,
        activeTimer: null,
        settings: mergeSettings(userData.settings),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }
}

export async function ensureWorkspaceDoc(uid: string, state: XFlowPersistedState): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(
      ref,
      stripUndefinedDeep({
        ownerId: uid,
        monthlyGoal: Math.max(0, state.monthlyGoal || 0),
        hiddenCalendarIds: (state.hiddenCalendarIds ?? []).slice(0, 50),
        settings: state.settings,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveWorkspaceMetaToFirestore(
  uid: string,
  state: XFlowPersistedState
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(
        ref,
        stripUndefinedDeep({
          ownerId: uid,
          monthlyGoal: Math.max(0, state.monthlyGoal || 0),
          hiddenCalendarIds: (state.hiddenCalendarIds ?? []).slice(0, 50),
          settings: state.settings,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await updateDoc(
        ref,
        stripUndefinedDeep({
          monthlyGoal: Math.max(0, state.monthlyGoal || 0),
          hiddenCalendarIds: (state.hiddenCalendarIds ?? []).slice(0, 50),
          settings: state.settings,
          updatedAt: serverTimestamp(),
        })
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncFullStateToFirestore(
  uid: string,
  state: XFlowPersistedState
): Promise<void> {
  const rootPath = `users/${uid}`;
  try {
    await ensureWorkspaceDoc(uid, state);
    const [projSnap, blocksSnap, seriesSnap] = await Promise.all([
      getDocs(query(collection(db, `users/${uid}/projects`), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, `users/${uid}/blocks`), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, `users/${uid}/series`), where('ownerId', '==', uid), limit(500))),
    ]);

    const existingProjects = new Set(projSnap.docs.map((d) => d.id));
    const existingBlocks = new Map(blocksSnap.docs.map((d) => [d.id, d.data()]));
    const existingSeries = new Map(seriesSnap.docs.map((d) => [d.id, d.data()]));

    const batch = writeBatch(db);
    batch.update(
      doc(db, 'users', uid),
      stripUndefinedDeep({
        monthlyGoal: Math.max(0, state.monthlyGoal || 0),
        hiddenCalendarIds: (state.hiddenCalendarIds ?? []).slice(0, 50),
        settings: state.settings,
        updatedAt: serverTimestamp(),
      })
    );
    for (const p of state.projects.slice(0, 150)) {
      const ref = doc(db, `users/${uid}/projects`, p.id);
      if (existingProjects.has(p.id)) {
        batch.update(ref, buildProjectPayload(uid, p, false));
      } else {
        batch.set(ref, buildProjectPayload(uid, p, true));
      }
    }
    for (const b of state.timeBlocks.slice(0, 200)) {
      const ref = doc(db, `users/${uid}/blocks`, b.id);
      const prevData = existingBlocks.get(b.id);
      if (prevData) {
        batch.update(ref, buildBlockPayload(uid, b, false, prevData));
      } else {
        batch.set(ref, buildBlockPayload(uid, b, true));
      }
    }
    for (const s of state.recurringSeries.slice(0, 100)) {
      const ref = doc(db, `users/${uid}/series`, s.id);
      const prevData = existingSeries.get(s.id);
      if (prevData) {
        batch.update(ref, buildSeriesPayload(uid, s, false, prevData));
      } else {
        batch.set(ref, buildSeriesPayload(uid, s, true));
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, rootPath);
  }
}

export async function upsertProjectDoc(
  uid: string,
  project: Project,
  isCreate: boolean,
  fallbackState: XFlowPersistedState
): Promise<void> {
  const path = `users/${uid}/projects/${project.id}`;
  try {
    await ensureWorkspaceDoc(uid, fallbackState);
    const ref = doc(db, path);
    if (isCreate) {
      await setDoc(ref, buildProjectPayload(uid, project, true));
    } else {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, buildProjectPayload(uid, project, true));
      } else {
        await updateDoc(ref, buildProjectPayload(uid, project, false));
      }
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function upsertBlockDoc(
  uid: string,
  block: TimeBlock,
  isCreate: boolean,
  fallbackState: XFlowPersistedState
): Promise<void> {
  const path = `users/${uid}/blocks/${block.id}`;
  try {
    await ensureWorkspaceDoc(uid, fallbackState);
    const ref = doc(db, path);
    if (isCreate) {
      await setDoc(ref, buildBlockPayload(uid, block, true));
    } else {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, buildBlockPayload(uid, block, true));
      } else {
        await updateDoc(ref, buildBlockPayload(uid, block, false, snap.data()));
      }
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteBlockDoc(uid: string, blockId: string): Promise<void> {
  const path = `users/${uid}/blocks/${blockId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertSeriesDoc(
  uid: string,
  series: RecurringSeries,
  isCreate: boolean,
  fallbackState: XFlowPersistedState
): Promise<void> {
  const path = `users/${uid}/series/${series.id}`;
  try {
    await ensureWorkspaceDoc(uid, fallbackState);
    const ref = doc(db, path);
    if (isCreate) {
      await setDoc(ref, buildSeriesPayload(uid, series, true));
    } else {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, buildSeriesPayload(uid, series, true));
      } else {
        await updateDoc(ref, buildSeriesPayload(uid, series, false, snap.data()));
      }
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteSeriesDoc(uid: string, seriesId: string): Promise<void> {
  const path = `users/${uid}/series/${seriesId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllFirestoreData(
  uid: string,
  emptyState: XFlowPersistedState
): Promise<void> {
  const rootPath = `users/${uid}`;
  try {
    const [projSnap, blocksSnap, seriesSnap] = await Promise.all([
      getDocs(query(collection(db, `users/${uid}/projects`), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, `users/${uid}/blocks`), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, `users/${uid}/series`), where('ownerId', '==', uid), limit(500))),
    ]);

    const batch = writeBatch(db);
    for (const d of projSnap.docs) batch.delete(d.ref);
    for (const d of blocksSnap.docs) batch.delete(d.ref);
    for (const d of seriesSnap.docs) batch.delete(d.ref);

    batch.set(
      doc(db, rootPath),
      stripUndefinedDeep({
        ownerId: uid,
        monthlyGoal: 0,
        hiddenCalendarIds: [],
        settings: emptyState.settings,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, rootPath);
  }
}
