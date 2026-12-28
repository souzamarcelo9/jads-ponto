/**
 * Tema do app: cores da marca (build + empresa) e aparência clara/escura.
 * A preferência (Automático / Claro / Escuro) fica salva no aparelho.
 */
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { APP_BRAND } from './config';
import { useSession } from './session';

export type ThemePref = 'system' | 'light' | 'dark';

export interface Theme {
  dark: boolean;
  primary: string;
  secondary: string;
  background: string;
  card: string;
  text: string;
  muted: string;
  border: string;
  inputBg: string;
  placeholder: string;
  segmentBg: string;
  success: string;
  warning: string;
  danger: string;
  onPrimary: string;
  appName: string;
  logoUrl: string | null;
}

const LIGHT = {
  background: APP_BRAND.backgroundColor,
  card: '#FFFFFF',
  text: '#0F172A',
  muted: '#64748B',
  border: '#E2E8F0',
  inputBg: '#FFFFFF',
  placeholder: '#94A3B8',
  segmentBg: '#E2E8F0',
  success: '#16A34A',
  warning: '#D97706',
  danger: '#DC2626',
};

const DARK = {
  background: '#0B1220',
  card: '#131C2E',
  text: '#E5E7EB',
  muted: '#94A3B8',
  border: '#24324D',
  inputBg: '#0F172A',
  placeholder: '#64748B',
  segmentBg: '#1E293B',
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#F87171',
};

const PREF_KEY = 'jads_theme_pref';

interface PrefValue {
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
}

const PrefContext = createContext<PrefValue>({ pref: 'system', setPref: () => undefined });

export function ThemePrefProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>('system');

  useEffect(() => {
    AsyncStorage.getItem(PREF_KEY)
      .then((v) => {
        if (v === 'light' || v === 'dark' || v === 'system') setPrefState(v);
      })
      .catch(() => undefined);
  }, []);

  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p);
    void AsyncStorage.setItem(PREF_KEY, p);
  }, []);

  const value = useMemo(() => ({ pref, setPref }), [pref, setPref]);
  return createElement(PrefContext.Provider, { value }, children);
}

export function useThemePref(): PrefValue {
  return useContext(PrefContext);
}

/** Cores do app (build) sobrescritas pela marca da empresa (Firebase), em modo claro ou escuro. */
export function useTheme(): Theme {
  const { tenant } = useSession();
  const { pref } = useThemePref();
  const system = useColorScheme();
  const dark = pref === 'dark' || (pref === 'system' && system === 'dark');
  const b = tenant?.brand;
  return {
    ...(dark ? DARK : LIGHT),
    dark,
    primary: b?.primaryColor || APP_BRAND.primaryColor,
    secondary: dark ? '#1E3A8A' : b?.secondaryColor || APP_BRAND.secondaryColor,
    onPrimary: '#FFFFFF',
    appName: APP_BRAND.lockedTenantSlug ? APP_BRAND.appName : b?.appName || APP_BRAND.appName,
    logoUrl: b?.logoUrl ?? null,
  };
}

/** Estilo escuro do Google Maps (Android). No iOS o mapa usa `userInterfaceStyle`. */
export const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#1d2c4d' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8ec3b9' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1a3646' }] },
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#2a4573' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#304a7d' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#98a5be' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#2c6675' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0e1626' }] },
];
