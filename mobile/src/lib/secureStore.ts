/**
 * Armazenamento local criptografado (AES-256-GCM).
 * A chave fica no Keychain (iOS) / Keystore (Android) via expo-secure-store;
 * os dados (fila offline, cache do quiosque, modelos faciais) ficam cifrados no AsyncStorage.
 * LGPD art. 46: medidas de segurança aptas a proteger os dados pessoais.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { getRandomBytes } from 'expo-crypto';
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, hexToBytes } from '@noble/ciphers/utils.js';
import { utf8Decode, utf8Encode } from './utf8';

const KEY_NAME = 'jads_storage_key_v1';
let keyPromise: Promise<Uint8Array> | null = null;

function getKey(): Promise<Uint8Array> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const existing = await SecureStore.getItemAsync(KEY_NAME);
      if (existing) return hexToBytes(existing);
      const key = getRandomBytes(32);
      await SecureStore.setItemAsync(KEY_NAME, bytesToHex(key), {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      });
      return key;
    })();
  }
  return keyPromise;
}

export async function saveEncrypted(name: string, value: unknown): Promise<void> {
  const key = await getKey();
  const nonce = getRandomBytes(12);
  const ct = gcm(key, nonce).encrypt(utf8Encode(JSON.stringify(value)));
  await AsyncStorage.setItem(name, `${bytesToHex(nonce)}:${bytesToHex(ct)}`);
}

export async function loadEncrypted<T>(name: string): Promise<T | null> {
  const raw = await AsyncStorage.getItem(name);
  if (!raw) return null;
  try {
    const [n, c] = raw.split(':');
    const pt = gcm(await getKey(), hexToBytes(n)).decrypt(hexToBytes(c));
    return JSON.parse(utf8Decode(pt)) as T;
  } catch {
    return null; // dado corrompido ou chave trocada (reinstalação)
  }
}

export async function removeEncrypted(name: string): Promise<void> {
  await AsyncStorage.removeItem(name);
}

/** Identificador estável e anônimo do aparelho (não usa IMEI nem dados do usuário). */
export async function getDeviceId(): Promise<string> {
  const k = 'jads_device_id';
  const existing = await SecureStore.getItemAsync(k);
  if (existing) return existing;
  const id = bytesToHex(getRandomBytes(12));
  await SecureStore.setItemAsync(k, id);
  return id;
}
