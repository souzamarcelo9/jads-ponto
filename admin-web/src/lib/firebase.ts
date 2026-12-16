import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, getAuth, setPersistence } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';

const env = import.meta.env;
export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence);
export const db = getFirestore(app);
export const functions = getFunctions(app, 'southamerica-east1');
export const storage = getStorage(app);

if (env.VITE_USE_EMULATORS === '1') {
  connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, 'localhost', 8080);
  connectFunctionsEmulator(functions, 'localhost', 5001);
  connectStorageEmulator(storage, 'localhost', 9199);
}

export async function call<TReq = unknown, TRes = unknown>(name: string, data?: TReq, timeout = 60000): Promise<TRes> {
  const res = await httpsCallable<TReq, TRes>(functions, name, { timeout })(data as TReq);
  return res.data;
}

export function errMsg(err: unknown): string {
  const msg = (err as { message?: string })?.message ?? String(err);
  if (/invalid-credential|wrong-password|user-not-found/.test(msg)) return 'Usuário ou senha incorretos.';
  if (/too-many-requests/.test(msg)) return 'Muitas tentativas. Aguarde alguns minutos.';
  if (/permission-denied|insufficient permissions/i.test(msg)) return 'Sem permissão para esta ação.';
  const code = (err as { code?: string })?.code ?? '';
  if (code === 'functions/internal' && /^internal$/i.test(msg.trim()))
    return 'Servidor indisponível. Verifique se as Cloud Functions foram publicadas e liberadas para acesso (Cloud Run → Segurança).';
  return msg.replace(/^(FirebaseError: )?/, '');
}
