import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { setGlobalOptions } from 'firebase-functions/v2';

if (!getApps().length) initializeApp();

/**
 * Região São Paulo: menor latência para usuários no Brasil e dados armazenados no país
 * (a LGPD não obriga, mas simplifica a conversa com clientes e o RIPD).
 * Crie o Firestore e o Storage também em southamerica-east1.
 */
export const REGION = 'southamerica-east1';
setGlobalOptions({ region: REGION, maxInstances: 20 });

export const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });
export const auth = getAuth();
export const storage = () => getStorage();

export const tenantRef = (tenantId: string) => db.collection('tenants').doc(tenantId);
export const col = (tenantId: string, name: string) => tenantRef(tenantId).collection(name);
