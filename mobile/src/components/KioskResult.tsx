import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RegisterResult } from '../lib/punch';
import { Button } from './ui';

export type KioskOutcome =
  | { kind: 'success'; title: string; result: RegisterResult }
  | { kind: 'error'; title: string; detail?: string; result?: RegisterResult }
  | { kind: 'info'; title: string; detail: string };

/** Confirmação em tela cheia, legível a distância; volta sozinha após alguns segundos. */
export function KioskResult({ outcome, onDone, onRetry }: { outcome: KioskOutcome; onDone: () => void; onRetry?: () => void }) {
  useEffect(() => {
    const id = setTimeout(onDone, outcome.kind === 'success' ? 4000 : 7000);
    return () => clearTimeout(id);
  }, [outcome, onDone]);

  const bg = outcome.kind === 'success' ? '#16A34A' : outcome.kind === 'info' ? '#0B5FFF' : '#DC2626';
  const time = 'result' in outcome && outcome.result ? new Date(outcome.result.markedAtMs).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : null;
  const queued = 'result' in outcome && outcome.result?.status === 'queued';
  const detail =
    outcome.kind === 'success'
      ? queued
        ? 'Sem internet: marcação guardada e será enviada automaticamente.'
        : 'Ponto registrado com sucesso.'
      : 'detail' in outcome
        ? outcome.detail
        : outcome.result?.message;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg, padding: 32, justifyContent: 'center', gap: 16 }}>
      <Text style={{ color: '#fff', fontSize: 72, textAlign: 'center' }}>{outcome.kind === 'success' ? '✓' : outcome.kind === 'info' ? 'ℹ' : '✕'}</Text>
      <Text style={{ color: '#fff', fontSize: 34, fontWeight: '800', textAlign: 'center' }}>{outcome.title}</Text>
      {time && outcome.kind === 'success' ? <Text style={{ color: '#fff', fontSize: 56, fontWeight: '800', textAlign: 'center' }}>{time}</Text> : null}
      {detail ? <Text style={{ color: '#fff', fontSize: 20, textAlign: 'center' }}>{detail}</Text> : null}
      <View style={{ gap: 12, marginTop: 24 }}>
        {onRetry ? <Button title="Tentar novamente" variant="secondary" onPress={onRetry} /> : null}
        <Button title="OK" variant="secondary" onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}
