/**
 * Comprovante de Registro de Ponto do Trabalhador (Portaria 671 — REP-P).
 * Exibe os dados exigidos; o PDF assinado (PAdES) é gerado no roadmap (ver docs).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Share, Text, View } from 'react-native';
import { doc, onSnapshot } from 'firebase/firestore';
import { formatCpf } from '../../../../shared/cpf';
import { FLAG_LABEL, METHOD_LABEL, type PunchRecord } from '../../../../shared/types';
import { Badge, Button, Card, Muted, Screen, Title } from '../../components/ui';
import { db } from '../../lib/firebase';
import { getQueue, getReceipts } from '../../lib/queue';
import { useSession } from '../../lib/session';
import { useTheme } from '../../lib/theme';

export default function ReceiptScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { claims, tenant, employee, locations } = useSession();
  const [punch, setPunch] = useState<Partial<PunchRecord> | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!id || !claims.tenantId) return;
    (async () => {
      const local = (await getReceipts()).find((r) => r.id === id);
      const queued = (await getQueue()).find((q) => q.input.id === id);
      if (queued) {
        setPending(true);
        setPunch({ id, markedAtMs: queued.input.markedAtMs, method: queued.input.method, flags: [] });
      } else if (local) {
        setPunch({ id, markedAtMs: local.markedAtMs, method: local.method, flags: local.flags, localDate: local.localDate, localTime: local.localTime });
      }
    })();
    // Atualiza quando o NSR/hash for atribuído pelo servidor (segundos após a sincronização).
    return onSnapshot(
      doc(db, 'tenants', claims.tenantId, 'punches', id),
      (snap) => {
        if (snap.exists()) {
          setPending(false);
          setPunch(snap.data() as PunchRecord);
        }
      },
      () => undefined,
    );
  }, [id, claims.tenantId]);

  if (!punch || !tenant || !employee) return <Screen><Muted>Carregando…</Muted></Screen>;
  const when = new Date(punch.markedAtMs ?? 0);
  const local = locations.find((l) => l.id === punch.locationId);
  const lines: [string, string][] = [
    ['Empregador', tenant.legalName],
    [tenant.employerIdType === '1' ? 'CNPJ' : 'CPF', tenant.employerId],
    ['Local', local?.name ?? tenant.address ?? '—'],
    ['Trabalhador', employee.name],
    ['CPF', formatCpf(employee.cpf)],
    ['Data', when.toLocaleDateString('pt-BR')],
    ['Horário', when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })],
    ['NSR', punch.nsr ? String(punch.nsr).padStart(9, '0') : pending ? 'aguardando sincronização' : 'em processamento'],
    ['Forma de registro', punch.method ? METHOD_LABEL[punch.method] : '—'],
    ['Hash (SHA-256)', punch.hash ? `${punch.hash.slice(0, 16)}…${punch.hash.slice(-8)}` : '—'],
  ];

  async function share() {
    await Share.share({
      message: ['COMPROVANTE DE REGISTRO DE PONTO DO TRABALHADOR', ...lines.map(([k, v]) => `${k}: ${v}`), punch?.hash ? `Hash completo: ${punch.hash}` : ''].join('\n'),
    });
  }

  return (
    <Screen>
      <Title sub="Comprovante de Registro de Ponto do Trabalhador">Comprovante</Title>
      <Card>
        {lines.map(([k, v]) => (
          <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Text style={{ color: t.muted, flexShrink: 0 }}>{k}</Text>
            <Text style={{ color: t.text, fontWeight: '600', flex: 1, textAlign: 'right' }}>{v}</Text>
          </View>
        ))}
        {punch.flags?.map((f) => <Badge key={f} text={`⚠ ${FLAG_LABEL[f]}`} color={t.warning} />)}
      </Card>
      <Button title="Compartilhar" onPress={share} />
      <Button title="Fechar" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
