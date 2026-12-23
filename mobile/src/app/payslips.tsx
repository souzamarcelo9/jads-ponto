import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Text } from 'react-native';
import { collection, doc, getDocs, orderBy, query, updateDoc, where } from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { Badge, Button, Card, Muted, Screen, Title } from '../components/ui';
import { db, errorMessage, storage } from '../lib/firebase';
import { useSession } from '../lib/session';
import { useTheme } from '../lib/theme';

interface Payslip {
  id: string;
  competence: string;
  storagePath: string;
  title?: string;
  viewedAtMs?: number;
}

export default function Payslips() {
  const t = useTheme();
  const { employee, claims } = useSession();
  const [list, setList] = useState<Payslip[] | null>(null);

  useEffect(() => {
    if (!employee || !claims.tenantId) return;
    getDocs(query(collection(db, 'tenants', claims.tenantId, 'payslips'), where('employeeId', '==', employee.id), orderBy('competence', 'desc')))
      .then((s) => setList(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Payslip)))
      .catch(() => setList([]));
  }, [employee, claims.tenantId]);

  async function open(p: Payslip) {
    try {
      const url = await getDownloadURL(ref(storage, p.storagePath));
      if (!p.viewedAtMs) await updateDoc(doc(db, 'tenants', claims.tenantId!, 'payslips', p.id), { viewedAtMs: Date.now() });
      await Linking.openURL(url);
    } catch (err) {
      Alert.alert('Erro', errorMessage(err));
    }
  }

  return (
    <Screen>
      <Title sub="Seus comprovantes de pagamento enviados pelo RH.">Holerites</Title>
      {list === null ? <Muted>Carregando…</Muted> : !list.length ? <Muted>Nenhum holerite disponível.</Muted> : null}
      {list?.map((p) => (
        <Pressable key={p.id} onPress={() => open(p)}>
          <Card style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: t.text }}>{p.title ?? `Holerite ${p.competence.split('-').reverse().join('/')}`}</Text>
            {p.viewedAtMs ? <Badge text="Visualizado" color={t.success} /> : <Badge text="Novo" color={t.primary} />}
          </Card>
        </Pressable>
      ))}
      <Button title="Voltar" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
