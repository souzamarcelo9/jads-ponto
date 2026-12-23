import Constants from 'expo-constants';

export interface AppBrand {
  appName: string;
  slug: string;
  scheme: string;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  lockedTenantSlug: string | null;
  supportEmail: string;
  privacyPolicyUrl: string;
}

interface Extra {
  brandId: string;
  brand: AppBrand;
  firebase: Record<string, string | undefined>;
  useEmulators: boolean;
  emulatorHost: string;
}

const extra = (Constants.expoConfig?.extra ?? {}) as Partial<Extra>;

export const APP_BRAND: AppBrand = {
  appName: 'JADS Ponto',
  slug: 'jads-ponto',
  scheme: 'jadsponto',
  primaryColor: '#0B5FFF',
  secondaryColor: '#0A1F44',
  backgroundColor: '#F4F7FB',
  lockedTenantSlug: null,
  supportEmail: 'suporte@jads.com.br',
  privacyPolicyUrl: 'https://jads.com.br/ponto/privacidade',
  ...(extra.brand ?? {}),
};
// Aceita o código da empresa escrito como número no brand.json (ex.: 555444 sem aspas).
APP_BRAND.lockedTenantSlug =
  APP_BRAND.lockedTenantSlug === null || APP_BRAND.lockedTenantSlug === undefined || APP_BRAND.lockedTenantSlug === ''
    ? null
    : String(APP_BRAND.lockedTenantSlug);

export const FIREBASE_CONFIG = extra.firebase ?? {};
export const USE_EMULATORS = !!extra.useEmulators;
export const EMULATOR_HOST = extra.emulatorHost ?? '10.0.2.2';
export const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';

/** URL do modelo de reconhecimento facial (.tflite) — baixado uma vez e guardado no aparelho. */
export const FACE_MODEL_URL =
  process.env.EXPO_PUBLIC_FACE_MODEL_URL ??
  `https://${FIREBASE_CONFIG.projectId ?? 'jads-ponto'}.web.app/models/mobilefacenet.tflite`;

export const PRIVACY_TERM_VERSION = '2026-12-v1';
export const BIOMETRIC_TERM_VERSION = '2026-12-v1';
