import { APP_BRAND } from './config';
import { useSession } from './session';

export interface Theme {
  primary: string;
  secondary: string;
  background: string;
  card: string;
  text: string;
  muted: string;
  border: string;
  success: string;
  warning: string;
  danger: string;
  onPrimary: string;
  appName: string;
  logoUrl: string | null;
}

const base = {
  card: '#FFFFFF',
  text: '#0F172A',
  muted: '#64748B',
  border: '#E2E8F0',
  success: '#16A34A',
  warning: '#D97706',
  danger: '#DC2626',
  onPrimary: '#FFFFFF',
};

/** Cores do app (build) sobrescritas pela marca da empresa (Firebase), se houver. */
export function useTheme(): Theme {
  const { tenant } = useSession();
  const b = tenant?.brand;
  return {
    ...base,
    primary: b?.primaryColor || APP_BRAND.primaryColor,
    secondary: b?.secondaryColor || APP_BRAND.secondaryColor,
    background: APP_BRAND.backgroundColor,
    appName: APP_BRAND.lockedTenantSlug ? APP_BRAND.appName : b?.appName || APP_BRAND.appName,
    logoUrl: b?.logoUrl ?? null,
  };
}
