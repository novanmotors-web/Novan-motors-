import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  auth,
  db,
  extractFriendlyError,
  logOut,
  sendPasswordReset,
  signInWithCredentials,
  signInWithGoogle,
  testConnection,
} from '../lib/firebase.ts';
import { initializeOrResolveUserSession } from '../services/bootstrapService.ts';
import { recordAuditEvent, type AuditActor } from '../services/erpService.ts';
import { resolveLoginEmailFromUserId } from '../services/integrationService.ts';
import { recordLoginHistoryEvent } from '../services/superAdminService.ts';
import type { Company, LanguageCode, UserProfile } from '../types/erp.ts';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  company: Company | null;
  actor: AuditActor | null;
  authReady: boolean;
  loadingSession: boolean;
  authError: string | null;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginWithCredentials: (identifier: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  setCompanyState: (company: Company) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loadingSession, setLoadingSession] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [language, setLanguageState] = useState<LanguageCode>('en');

  useEffect(() => {
    void testConnection();
  }, []);

  const syncUser = useCallback(async (user: User | null) => {
    if (!user) {
      setProfile(null);
      setCompany(null);
      setLoadingSession(false);
      setAuthReady(true);
      return;
    }

    setLoadingSession(true);
    setAuthError(null);
    try {
      const result = await initializeOrResolveUserSession(user);
      if (result.accessDeniedReason) {
        setAuthError(result.accessDeniedReason);
        setProfile(null);
        setCompany(null);
      } else {
        setProfile(result.profile);
        setCompany(result.company);
        const preferredLang =
          result.profile?.preferredLanguage ?? result.company?.defaultLanguage ?? 'en';
        setLanguageState(preferredLang);
      }
    } catch (err) {
      setAuthError(extractFriendlyError(err));
      setProfile(null);
      setCompany(null);
    } finally {
      setLoadingSession(false);
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      void syncUser(user);
    });
    return unsub;
  }, [syncUser]);

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(extractFriendlyError(err));
    }
  }, []);

  const formatAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Invalid User ID / Email or password. Please verify your credentials.';
      case 'auth/invalid-email':
        return 'Please enter your full registered email address (or ask your admin to verify User ID mapping).';
      case 'auth/user-disabled':
        return 'This account has been deactivated by an administrator. Contact your Master Admin.';
      case 'auth/operation-not-allowed':
        return 'Email/Password sign-in is not yet enabled in Firebase Console. Use Google Sign-In or enable Email/Password under Authentication → Sign-in method.';
      case 'auth/too-many-requests':
        return 'Too many failed attempts. Please wait a moment before trying again.';
      default:
        return extractFriendlyError(err);
    }
  };

  const loginWithCredentials = useCallback(async (identifier: string, password: string) => {
    setAuthError(null);
    const trimmed = identifier.trim();
    if (!trimmed) {
      setAuthError('Please enter your Login User ID or registered email address.');
      return;
    }
    try {
      let emailToUse = trimmed;
      if (!trimmed.includes('@')) {
        const mapped = await resolveLoginEmailFromUserId(trimmed);
        if (!mapped) {
          setAuthError(`Login User ID "${trimmed}" was not found. Please check your ID or sign in with your email.`);
          return;
        }
        if (mapped.status !== 'active') {
          setAuthError('This Login User ID has been disabled by an administrator.');
          return;
        }
        emailToUse = mapped.email;
      }
      await signInWithCredentials(emailToUse, password);
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    try {
      await sendPasswordReset(email.trim());
    } catch (err) {
      throw new Error(formatAuthError(err));
    }
  }, []);

  const actor: AuditActor | null = profile
    ? {
        uid: profile.uid,
        email: profile.email,
        displayName: profile.displayName,
        companyId: profile.companyId,
        isAdmin: profile.isAdmin,
        branchIds: profile.branchIds ?? [],
        warehouseIds: profile.warehouseIds ?? [],
      }
    : null;

  const logout = useCallback(async () => {
    if (actor) {
      await recordAuditEvent(actor, {
        module: 'auth',
        action: 'LOGOUT',
        entityType: 'UserSession',
        entityId: actor.uid,
        entityLabel: actor.email,
        summary: `${actor.displayName} signed out of NOVAN MOTORS ERP`,
      });
      await recordLoginHistoryEvent(
        actor.companyId,
        { uid: actor.uid, email: actor.email, displayName: actor.displayName },
        'LOGOUT',
        firebaseUser?.providerData?.[0]?.providerId || 'firebase',
        'User signed out',
      );
    }
    await logOut();
  }, [actor, firebaseUser]);

  const setLanguage = useCallback(
    async (lang: LanguageCode) => {
      setLanguageState(lang);
      if (profile) {
        setProfile({ ...profile, preferredLanguage: lang });
        try {
          await updateDoc(doc(db, 'users', profile.uid), {
            preferredLanguage: lang,
            updatedAt: serverTimestamp(),
            updatedBy: profile.uid,
          });
        } catch {
          // Keep client preference even if offline/non-critical
        }
      }
    },
    [profile],
  );

  const refreshSession = useCallback(async () => {
    if (firebaseUser) {
      await syncUser(firebaseUser);
    }
  }, [firebaseUser, syncUser]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        company,
        actor,
        authReady,
        loadingSession,
        authError,
        language,
        setLanguage,
        loginWithGoogle,
        loginWithCredentials,
        requestPasswordReset,
        logout,
        refreshSession,
        setCompanyState: setCompany,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
