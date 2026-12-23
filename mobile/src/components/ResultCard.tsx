import { router } from 'expo-router';
import { Text } from 'react-native';
import { FLAG_LABEL } from '../../../shared/types';
import type { RegisterResult } from '../lib/punch';
import { useTheme } from '../lib/theme';
import { Badge, Button, Card, Muted } from './ui';

const fmt = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function ResultCard({ result }: { result: RegisterResult }) {
  const t = useTheme();
  const ok = result.status === 'accepted' || result.status === 'duplicate';
  const color = result.status === 'rejected' ? t.danger : result.status === 'queued' ? t.warning : t.success;
  return (
    <Card style={{ borderColor: color, borderWidth: 2 }}>
      <Text style={{ fontSize: 20, fontWeight: '800', color }}>
        {ok ? `✓ Ponto registrado às ${fmt(result.markedAtMs)}` : result.status === 'queued' ? `⏳ Ponto salvo às ${fmt(result.markedAtMs)}` : '✕ Ponto não registrado'}
      </Text>
      <Muted>
        {result.status === 'queued'
          ? 'Sem internet agora. A marcação está guardada com segurança e será enviada automaticamente quando a conexão voltar.'
          : result.message ?? 'Comprovante disponível em Marcações.'}
      </Muted>
      {result.flags.map((f) => (
        <Badge key={f} text={`⚠ ${FLAG_LABEL[f]}`} color={t.warning} />
      ))}
      {result.status !== 'rejected' ? <Button title="Ver comprovante" variant="ghost" onPress={() => router.push(`/receipt/${result.id}`)} /> : null}
    </Card>
  );
}

