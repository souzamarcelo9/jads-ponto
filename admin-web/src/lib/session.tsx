import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { DEFAULT_BRAND, DEFAULT_SETTINGS, type JadsClaims, type Tenant } from '../../../shared/types';
import { employeeLoginEmail, normalizeSlug } from '../../../shared/cpf';
import { auth, db } from './firebase';

interface Session {
  loading: boolean;
  user: User | null;
  claims: JadsClaims;
  tenant: Tenant | null;
  isAdmin: boolean;
  isManager: boolean;
  isSuper: boolean;
  loginEmployee: (slug: string, cpf: string, password: string) => Promise<void>;
  loginEmail: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [claims, setClaims] = useState<JadsClaims>({});
  const [tenant, setTenant] = useState<Tenant | null>(null);

  useEffect(
    () =>
      onAuthStateChanged(auth, async (u) => {
        setUser(u);
        const c = u ? ((await u.getIdTokenResult(true)).claims as JadsClaims) : {};
        setClaims(c);
        if (!c.tenantId) setTenant(null);
        setLoading(false);
      }),
    [],
  );

  useEffect(() => {
    if (!claims.tenantId) return;
    return onSnapshot(doc(db, 'tenants', claims.tenantId), (snap) => {
      if (!snap.exists()) return setTenant(null);
      const t = { id: snap.id, ...snap.data() } as Tenant;
      t.brand = { ...DEFAULT_BRAND, ...t.brand };
      t.settings = { ...DEFAULT_SETTINGS, ...t.settings, features: { ...DEFAULT_SETTINGS.features, ...t.settings?.features } };
      setTenant(t);
    });
  }, [claims.tenantId]);

  useEffect(() => {
    document.documentElement.style.setProperty('--brand', tenant?.brand.primaryColor ?? DEFAULT_BRAND.primaryColor);
    document.documentElement.style.setProperty('--brand-dark', tenant?.brand.secondaryColor ?? DEFAULT_BRAND.secondaryColor);
    document.title = `${tenant?.brand.appName ?? 'JADS Ponto'} — Painel do RH`;
  }, [tenant]);

  const value: Session = {
    loading,
    user,
    claims,
    tenant,
    isAdmin: claims.role === 'admin',
    isManager: claims.role === 'admin' || claims.role === 'manager',
    isSuper: claims.superAdmin === true,
    loginEmployee: async (slug, cpf, password) => {
      await signInWithEmailAndPassword(auth, employeeLoginEmail(normalizeSlug(slug), cpf), password);
    },
    loginEmail: async (email, password) => {
      await signInWithEmailAndPassword(auth, email, password);
    },
    logout: () => signOut(auth),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession fora do provider');
  return v;
}

/** Caminho de coleção da empresa atual. */
export function useTenantPath() {
  const { claims } = useSession();
  return (...segments: string[]) => ['tenants', claims.tenantId ?? '-', ...segments].join('/');
}
