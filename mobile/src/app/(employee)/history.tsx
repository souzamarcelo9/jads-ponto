import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { METHOD_LABEL, type PunchRecord } from '../../../../shared/types';
import { Badge, Button, Card, Muted, SyncStatus, Title } from '../../components/ui';
import { db } from '../../lib/firebase';
import { flush, getQueue, getReceipts } from '../../lib/queue';
import { useSession } from '../../lib/session';
import { useTheme } from '../../lib/theme';

interface Row {
  id: string;
  markedAtMs: number;
  method: PunchRecord['method'];
  state: 'synced' | 'pending' | 'rejected';
  nsr: number | null;
  flags: string[];
  message?: string;
}

export default function History() {
  const t = useTheme();
  const { employee, claims } = useSession();
  const [rows, setRows] = useState<Row[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!employee || !claims.tenantId) return;
    setRefreshing(true);
    await flush().catch(() => undefined);
    const map = new Map<string, Row>();
    for (const r of await getReceipts(employee.id)) {
      map.set(r.id, { id: r.id, markedAtMs: r.markedAtMs, method: r.method, state: r.status === 'rejected' ? 'rejected' : 'synced', nsr: null, flags: r.flags, message: r.message });
    }
    for (const q of await getQueue()) {
      if (q.input.employeeId !== employee.id) continue;
      map.set(q.input.id, { id: q.input.id, markedAtMs: q.input.markedAtMs, method: q.input.method, state: 'pending', nsr: null, flags: [] });
    }
    try {
      const snap = await getDocs(
        query(collection(db, 'tenants', claims.tenantId, 'punches'), where('employeeId', '==', employee.id), orderBy('markedAtMs', 'desc'), limit(100)),
      );
      for (const d of snap.docs) {
        const p = d.data() as PunchRecord;
        map.set(d.id, { id: d.id, markedAtMs: p.markedAtMs, method: p.method, state: 'synced', nsr: p.nsr, flags: p.flags });
      }
    } catch {
      /* offline: mostra só o que está no aparelho */
    }
    setRows([...map.values()].sort((a, b) => b.markedAtMs - a.markedAtMs));
    setRefreshing(false);
  }, [employee, claims.tenantId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  let lastDay = '';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.background }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}>
        <Title sub="Toque em uma marcação para ver o comprovante.">Minhas marcações</Title>
        <SyncStatus />
        <Button title="Meu espelho de ponto" variant="ghost" onPress={() => router.push('/timesheet')} />
        {!rows.length ? <Muted>Nenhuma marcação ainda.</Muted> : null}
        {rows.map((r) => {
          const d = new Date(r.markedAtMs);
          const day = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
          const header = day !== lastDay ? <Text style={{ fontWeight: '700', color: t.muted, marginTop: 8 }}>{day}</Text> : null;
          lastDay = day;
          const chip =
            r.state === 'pending' ? <Badge text="Aguardando internet" color={t.warning} /> : r.state === 'rejected' ? <Badge text="Recusada" color={t.danger} /> : <Badge text={r.nsr ? `NSR ${r.nsr}` : 'Sincronizada'} color={t.success} />;
          return (
            <View key={r.id}>
              {header}
              <Pressable onPress={() => router.push(`/receipt/${r.id}`)}>
                <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View>
                    <Text style={{ fontSize: 22, fontWeight: '800', color: t.text }}>{d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</Text>
                    <Muted>{METHOD_LABEL[r.method]}</Muted>
                    {r.message ? <Text style={{ color: t.danger, fontSize: 12 }}>{r.message}</Text> : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    {chip}
                    {r.flags.length ? <Badge text={`⚠ ${r.flags.length} alerta(s)`} color={t.warning} /> : null}
                  </View>
                </Card>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
