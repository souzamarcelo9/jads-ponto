// O build React Native do @firebase/auth exporta getReactNativePersistence, mas os tipos
// públicos do pacote não o declaram. O Metro resolve a condição "react-native" em runtime.
import type { Persistence } from '@firebase/auth';

declare module '@firebase/auth' {
  export function getReactNativePersistence(storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  }): Persistence;
}
