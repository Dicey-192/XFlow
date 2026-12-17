import {
  GoogleAuthProvider,
  User,
  deleteUser,
  onAuthStateChanged,
  signInWithPopup,
} from 'firebase/auth';
import { auth } from './firebaseClient';

// Minimal privacy-first scopes: OpenID profile & email come standard with GoogleAuthProvider,
// plus Google Calendar read/write events, calendar list, and availability.
export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.freebusy',
];

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_CALENDAR_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Keep Google OAuth access token strictly in JS memory (never localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

export function initAccountListener(
  onAuthReady: (user: User | null, accessToken: string | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      onAuthReady(null, null);
      return;
    }
    onAuthReady(user, cachedAccessToken);
  });
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google Calendar permission was not granted.');
  }
  cachedAccessToken = credential.accessToken;
  return { user: result.user, accessToken: cachedAccessToken };
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedAccessToken = null;
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export async function deleteCurrentAccount(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('No active account signed in.');
  cachedAccessToken = null;
  await deleteUser(user);
}
