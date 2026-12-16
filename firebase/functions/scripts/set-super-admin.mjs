#!/usr/bin/env node
/**
 * Promove um usuário (e-mail/senha do Firebase Auth) a administrador da PLATAFORMA (você),
 * que pode criar empresas clientes no painel (/plataforma).
 *
 * Uso:
 *   export GOOGLE_APPLICATION_CREDENTIALS=./service-account.json   # chave da conta de serviço
 *   node scripts/set-super-admin.mjs voce@jads.com.br SenhaForte123
 *
 * Se o usuário não existir, ele é criado com a senha informada.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const [email, password] = process.argv.slice(2);
if (!email) {
  console.error('Uso: node scripts/set-super-admin.mjs <email> [senha]');
  process.exit(1);
}
initializeApp({ credential: applicationDefault() });
const auth = getAuth();
let user;
try {
  user = await auth.getUserByEmail(email);
} catch {
  if (!password) throw new Error('Usuário não existe: informe uma senha para criá-lo.');
  user = await auth.createUser({ email, password, emailVerified: true });
}
await auth.setCustomUserClaims(user.uid, { superAdmin: true });
console.log(`✔ ${email} agora é administrador da plataforma (uid ${user.uid}). Faça logout/login no painel.`);
