/**
 * Sessão do app: login por empresa + CPF + senha (colaborador) ou token de quiosque.
 * Perfil, empresa e locais ficam em cache cifrado para o app funcionar offline.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import {
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  type User,
} from '@firebase/auth';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import type { Employee, JadsClaims, Tenant, TenantBrand, WorkLocation } from '../../../shared/types';
import { DEFAULT_SETTINGS } from '../../../shared/types';
import { employeeLoginEmail, normalizeSlug } from '../../../shared/cpf';
import { auth, call, db } from './firebase';
import { syncClock } from './clock';
import { flush, startAutoSync } from './queue';
import { loadEncrypted, removeEncrypted, saveEncrypted } from './secureStore';

export interface PublicTenant {
  tenantId: string;
  name: string;
  brand: TenantBrand;
  active: boolean;
}

interface Profile {
  employee: Employee | null;
  tenant: Tenant | null;
  locations: WorkLocation[];
  cachedAtMs: number;
}

interface SessionValue {
  initializing: boolean;
  user: User | null;
  claims: JadsClaims;
  mode: 'signedOut' | 'employee' | 'kiosk';
  employee: Employee | null;
  tenant: Tenant | null;
  locations: WorkLocation[];
  offlineProfile: boolean;
  lookupTenant: (slug: string) => Promise<PublicTenant | null>;
  signIn: (slug: string, cpf: string, password: string) => Promise<void>;
  activateKiosk: (slug: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);
const PROFILE_KEY = 'jads_profile_v1';

export function SessionProvider({ children }: { children: ReactNode }) {
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [claims, setClaims] = useState<JadsClaims>({});
  const [profile, setProfile] = useState<Profile>({ employee: null, tenant: null, locations: [], cachedAtMs: 0 });
  const [offlineProfile, setOfflineProfile] = useState(false);

  const loadProfile = useCallback(async (c: JadsClaims) => {
    if (!c.tenantId) return;
    try {
      const [tSnap, eSnap, locSnap] = await Promise.all([
        getDoc(doc(db, 'tenants', c.tenantId)),
        c.employeeId ? getDoc(doc(db, 'tenants', c.tenantId, 'employees', c.employeeId)) : Promise.resolve(null),
        getDocs(collection(db, 'tenants', c.tenantId, 'locations')),
      ]);
      const tenant = tSnap.exists() ? ({ id: tSnap.id, ...tSnap.data() } as Tenant) : null;
      if (tenant) tenant.settings = { ...DEFAULT_SETTINGS, ...tenant.settings, features: { ...DEFAULT_SETTINGS.features, ...tenant.settings?.features } };
      const next: Profile = {
        tenant,
        employee: eSnap?.exists() ? ({ id: eSnap.id, ...eSnap.data() } as Employee) : null,
        locations: locSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as WorkLocation),
        cachedAtMs: Date.now(),
      };
      setProfile(next);
      setOfflineProfile(false);
      await saveEncrypted(PROFILE_KEY, next);
    } catch {
      const cached = await loadEncrypted<Profile>(PROFILE_KEY);
      if (cached) {
        setProfile(cached);
        setOfflineProfile(true);
      }
    }
  }, []);

  useEffect(() => {
    const stopSync = startAutoSync();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        void syncClock();
        void flush();
      }
    });
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        // Sem rede, o token em cache ainda traz as claims da última sessão.
        const token = await u.getIdTokenResult().catch(() => null);
        const c = (token?.claims ?? {}) as JadsClaims;
        setClaims(c);
        const cached = await loadEncrypted<Profile>(PROFILE_KEY);
        if (cached) setProfile(cached);
        setInitializing(false);
        void syncClock();
        await loadProfile(c);
        void flush();
      } else {
        setClaims({});
        setProfile({ employee: null, tenant: null, locations: [], cachedAtMs: 0 });
        setInitializing(false);
      }
    });
    return () => {
      unsub();
      stopSync();
      sub.remove();
    };
  }, [loadProfile]);

  const lookupTenant = useCallback(async (slug: string) => {
    const snap = await getDoc(doc(db, 'tenantSlugs', normalizeSlug(slug)));
    return snap.exists() ? (snap.data() as PublicTenant) : null;
  }, []);

  const signIn = useCallback(async (slug: string, cpf: string, password: string) => {
    await signInWithEmailAndPassword(auth, employeeLoginEmail(normalizeSlug(slug), cpf), password);
  }, []);

  const activateKiosk = useCallback(async (slug: string, code: string) => {
    const { token } = await call<{ slug: string; code: string }, { token: string }>('activateKiosk', { slug, code });
    await signInWithCustomToken(auth, token);
  }, []);

  const signOut = useCallback(async () => {
    await flush().catch(() => undefined); // tenta não deixar marcações para trás
    await removeEncrypted(PROFILE_KEY);
    await removeEncrypted('jads_kiosk_pack_v1');
    await fbSignOut(auth);
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      initializing,
      user,
      claims,
      mode: !user ? 'signedOut' : claims.role === 'kiosk' ? 'kiosk' : 'employee',
      employee: profile.employee,
      tenant: profile.tenant,
      locations: profile.locations,
      offlineProfile,
      lookupTenant,
      signIn,
      activateKiosk,
      signOut,
      refreshProfile: () => loadProfile(claims),
    }),
    [initializing, user, claims, profile, offlineProfile, lookupTenant, signIn, activateKiosk, signOut, loadProfile],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession fora do SessionProvider');
  return ctx;
}
