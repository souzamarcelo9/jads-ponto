/**
 * Configuração white-label do app.
 *
 *   BRAND=jads   npx expo start           → JADS Ponto (padrão, multiempresa)
 *   BRAND=acme   eas build -p android     → app com a marca do cliente "acme"
 *
 * Cada pasta em brands/<marca>/ define nome, ícone, cores, IDs de loja e, opcionalmente,
 * `lockedTenantSlug` — que fixa o app em uma única empresa (o colaborador nem digita o código).
 * Sem build próprio, todas as empresas usam o app JADS Ponto e veem a marca da empresa
 * (logo/cores) carregada do Firebase após o login.
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';
import fs from 'node:fs';
import path from 'node:path';

const brandId = process.env.BRAND ?? 'jads';
const brandDir = path.join(__dirname, 'brands', brandId);
if (!fs.existsSync(brandDir)) throw new Error(`Marca "${brandId}" não encontrada em brands/`);
const brand = JSON.parse(fs.readFileSync(path.join(brandDir, 'brand.json'), 'utf8'));
const asset = (p: string) => (p.startsWith('./brands') || p.startsWith('./assets') ? p : `./brands/${brandId}/${p}`);

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: brand.appName,
  slug: brand.slug,
  scheme: brand.scheme,
  version: '1.0.0',
  orientation: 'default',
  icon: asset(brand.icon),
  userInterfaceStyle: 'automatic', // necessário para o modo escuro
  ios: {
    bundleIdentifier: brand.iosBundleIdentifier,
    supportsTablet: true,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  android: {
    package: brand.androidPackage,
    adaptiveIcon: {
      backgroundColor: brand.backgroundColor,
      foregroundImage: brand.adaptiveIcon ? asset(brand.adaptiveIcon) : './assets/android-icon-foreground.png',
    },
    permissions: ['CAMERA', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'],
    blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.ACCESS_BACKGROUND_LOCATION'],
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-splash-screen', { image: asset(brand.splashImage), backgroundColor: brand.backgroundColor, imageWidth: 180 }],
    [
      'expo-camera',
      {
        cameraPermission: `O ${brand.appName} usa a câmera para ler QR Codes de ponto e, se você autorizar, para o reconhecimento facial.`,
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: `O ${brand.appName} registra sua localização somente no momento da marcação do ponto.`,
        isAndroidBackgroundLocationEnabled: false,
      },
    ],
    ['react-native-fast-tflite', { enableCoreMLDelegate: false }],
    // Mapa da confirmação do ponto. No Expo Go funciona sem chave; em builds próprios do
    // Android é obrigatória uma chave do "Maps SDK for Android" (Google Cloud).
    ['react-native-maps', { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY ?? '' }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    brandId,
    brand,
    firebase: {
      apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
      storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
    },
    useEmulators: process.env.EXPO_PUBLIC_USE_EMULATORS === '1',
    emulatorHost: process.env.EXPO_PUBLIC_EMULATOR_HOST ?? '10.0.2.2',
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
});
