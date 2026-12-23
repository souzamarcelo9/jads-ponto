import { getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getReactNativePersistence, initializeAuth, type Auth } from '@firebase/auth';
import { connectFirestoreEmulator, initializeFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EMULATOR_HOST, FIREBASE_CONFIG, USE_EMULATORS } from './config';

export const REGION = 'southamerica-east1';

const firstInit = !getApps().length;
export const app = firstInit ? initializeApp(FIREBASE_CONFIG) : getApps()[0];

// Sessão persistida no aparelho: o colaborador continua logado mesmo sem internet.
export const auth: Auth = initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });

// Long polling evita problemas de WebChannel em redes móveis/React Native.
export const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true, ignoreUndefinedProperties: true });
export const functions = getFunctions(app, REGION);
export const storage = getStorage(app);

if (USE_EMULATORS && firstInit) {
  connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, EMULATOR_HOST, 8080);
  connectFunctionsEmulator(functions, EMULATOR_HOST, 5001);
  connectStorageEmulator(storage, EMULATOR_HOST, 9199);
}

/** Chama uma Cloud Function "callable" com tipagem. */
export async function call<TReq, TRes>(name: string, data: TReq, timeoutMs = 20000): Promise<TRes> {
  const fn = httpsCallable<TReq, TRes>(functions, name, { timeout: timeoutMs });
  const res = await fn(data);
  return res.data;
}

/** Erros que indicam falta de rede (a marcação fica na fila e é reenviada depois). */
export function isNetworkError(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  return ['functions/unavailable', 'functions/deadline-exceeded', 'functions/internal', 'functions/unauthenticated', 'unavailable'].includes(code) || /network|fetch/i.test(String((err as Error)?.message));
}

export function errorMessage(err: unknown): string {
  const msg = (err as { message?: string })?.message ?? String(err);
  if (/auth\/(invalid-credential|wrong-password|user-not-found|invalid-email)/.test(msg)) return 'CPF ou senha incorretos.';
  if (/auth\/too-many-requests/.test(msg)) return 'Muitas tentativas. Aguarde alguns minutos.';
  if (/auth\/network-request-failed/.test(msg)) return 'Sem conexão com a internet.';
  if (/auth\/user-disabled/.test(msg)) return 'Usuário desativado. Procure o RH.';
  return msg.replace(/^.*?:\s*/, '');
}
