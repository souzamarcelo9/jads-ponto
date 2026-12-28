/** Solicitações do colaborador: ajuste de ponto (esqueci de marcar) e férias/folga. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { addDoc, collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import type { AdjustmentRequest, Leave } from '../../../../shared/types';
import { Badge, Button, Card, Field, Muted, Screen, Title } from '../../components/ui';
import { db, errorMessage } from '../../lib/firebase';
import { useSession } from '../../lib/session';
import { useTheme } from '../../lib/theme';

/** "31/12/2026" → "2026-12-31" */
function toIso(br: string): string | null {
  const m = br.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
const toBr = (iso: string) => iso.split('-').reverse().join('/');
const maskDate = (v: string) => v.replace(/\D/g, '').slice(0, 8).replace(/(\d{2})(\d)/, '$1/$2').replace(/(\d{2})\/(\d{2})(\d)/, '$1/$2/$3');
const maskTime = (v: string) => v.replace(/\D/g, '').slice(0, 4).replace(/(\d{2})(\d)/, '$1:$2');

const STATUS = { pending: 'Em análise', approved: 'Aprovada', rejected: 'Recusada' } as const;

export default function Requests() {
  const t = useTheme();
  const { employee, claims, tenant } = useSession();
  const [tab, setTab] = useState<'adjust' | 'leave'>('adjust');
  const [kind, setKind] = useState<'include' | 'disregard'>('include');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const [leaveType, setLeaveType] = useState<'ferias' | 'folga'>('folga');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [saving, setSaving] = useState(false);
  const [mine, setMine] = useState<{ adjust: AdjustmentRequest[]; leave: Leave[] }>({ adjust: [], leave: [] });

  const load = useCallback(async () => {
    if (!employee || !claims.tenantId) return;
    try {
      const base = (name: string, order: string) =>
        getDocs(query(collection(db, 'tenants', claims.tenantId!, name), where('employeeId', '==', employee.id), orderBy(order, 'desc'), limit(30)));
      const [a, l] = await Promise.all([base('adjustmentRequests', 'createdAtMs'), base('leaves', 'startDate')]);
      setMine({
        adjust: a.docs.map((d) => ({ id: d.id, ...d.data() }) as AdjustmentRequest),
        leave: l.docs.map((d) => ({ id: d.id, ...d.data() }) as Leave),
      });
    } catch {
      /* offline */
    }
  }, [employee, claims.tenantId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!employee || !tenant) return null;

  async function sendAdjust() {
    const d = toIso(date);
    if (!d) return Alert.alert('Data inválida', 'Use o formato DD/MM/AAAA.');
    if (kind === 'include' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return Alert.alert('Hora inválida', 'Use o formato HH:MM.');
    if (reason.trim().length < 5) return Alert.alert('Motivo', 'Descreva o motivo (mín. 5 caracteres).');
    setSaving(true);
    try {
      await addDoc(collection(db, 'tenants', claims.tenantId!, 'adjustmentRequests'), {
        employeeId: employee!.id,
        employeeName: employee!.name,
        kind,
        date: d,
        ...(kind === 'include' ? { time } : {}),
        reason: reason.trim(),
        status: 'pending',
        createdAtMs: Date.now(),
      });
      setDate('');
      setTime('');
      setReason('');
      Alert.alert('Enviado', 'Sua solicitação foi enviada ao RH.');
      void load();
    } catch (err) {
      Alert.alert('Erro', errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function sendLeave() {
    const s = toIso(start);
    const e = toIso(end || start);
    if (!s || !e || e < s) return Alert.alert('Período inválido', 'Use DD/MM/AAAA e verifique as datas.');
    setSaving(true);
    try {
      await addDoc(collection(db, 'tenants', claims.tenantId!, 'leaves'), {
        employeeId: employee!.id,
        employeeName: employee!.name,
        type: leaveType,
        startDate: s,
        endDate: e,
        status: 'pending',
        notes: reason.trim() || null,
        createdAtMs: Date.now(),
      });
      setStart('');
      setEnd('');
      setReason('');
      Alert.alert('Enviado', 'Sua solicitação foi enviada ao RH.');
      void load();
    } catch (err) {
      Alert.alert('Erro', errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const Seg = ({ value, label, active, onPress }: { value: string; label: string; active: boolean; onPress: () => void }) => (
    <Pressable key={value} onPress={onPress} style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: active ? t.primary : 'transparent' }}>
      <Text style={{ textAlign: 'center', fontWeight: '700', color: active ? '#fff' : t.text }}>{label}</Text>
    </Pressable>
  );
  const statusColor = (s: string) => (s === 'approved' ? t.success : s === 'rejected' ? t.danger : t.warning);

  return (
    <Screen>
      <Title>Solicitações</Title>
      <View style={{ flexDirection: 'row', backgroundColor: t.segmentBg, borderRadius: 12, padding: 4 }}>
        <Seg value="adjust" label="Ajuste de ponto" active={tab === 'adjust'} onPress={() => setTab('adjust')} />
        {tenant.settings.features.leaves ? <Seg value="leave" label="Férias e folgas" active={tab === 'leave'} onPress={() => setTab('leave')} /> : null}
      </View>

      {tab === 'adjust' ? (
        <Card>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Seg value="include" label="Incluir marcação" active={kind === 'include'} onPress={() => setKind('include')} />
            <Seg value="disregard" label="Desconsiderar" active={kind === 'disregard'} onPress={() => setKind('disregard')} />
          </View>
          <Field label="Data" value={date} onChangeText={(v) => setDate(maskDate(v))} placeholder="DD/MM/AAAA" keyboardType="number-pad" />
          {kind === 'include' ? <Field label="Horário" value={time} onChangeText={(v) => setTime(maskTime(v))} placeholder="HH:MM" keyboardType="number-pad" /> : null}
          <Field label="Motivo" value={reason} onChangeText={setReason} placeholder="Ex.: esqueci de marcar a saída" multiline />
          <Muted>A marcação original nunca é apagada. O RH analisa e, se aprovar, o ajuste aparece no seu espelho.</Muted>
          <Button title="Enviar ao RH" onPress={sendAdjust} loading={saving} />
        </Card>
      ) : (
        <Card>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Seg value="folga" label="Folga" active={leaveType === 'folga'} onPress={() => setLeaveType('folga')} />
            <Seg value="ferias" label="Férias" active={leaveType === 'ferias'} onPress={() => setLeaveType('ferias')} />
          </View>
          <Field label="Início" value={start} onChangeText={(v) => setStart(maskDate(v))} placeholder="DD/MM/AAAA" keyboardType="number-pad" />
          <Field label="Fim (opcional para 1 dia)" value={end} onChangeText={(v) => setEnd(maskDate(v))} placeholder="DD/MM/AAAA" keyboardType="number-pad" />
          <Field label="Observação" value={reason} onChangeText={setReason} multiline />
          <Button title="Solicitar" onPress={sendLeave} loading={saving} />
        </Card>
      )}

      <Text style={{ fontWeight: '700', color: t.text }}>Minhas solicitações</Text>
      {(tab === 'adjust' ? mine.adjust : mine.leave).length === 0 ? <Muted>Nenhuma solicitação.</Muted> : null}
      {tab === 'adjust'
        ? mine.adjust.map((r) => (
            <Card key={r.id}>
              <Text style={{ fontWeight: '700', color: t.text }}>
                {r.kind === 'include' ? `Incluir ${toBr(r.date)} às ${r.time}` : `Desconsiderar marcação de ${toBr(r.date)}`}
              </Text>
              <Muted>{r.reason}</Muted>
              <Badge text={STATUS[r.status]} color={statusColor(r.status)} />
            </Card>
          ))
        : mine.leave.map((l) => (
            <Card key={l.id}>
              <Text style={{ fontWeight: '700', color: t.text }}>
                {l.type === 'ferias' ? 'Férias' : l.type === 'folga' ? 'Folga' : l.type} — {toBr(l.startDate)}
                {l.endDate !== l.startDate ? ` a ${toBr(l.endDate)}` : ''}
              </Text>
              <Badge text={STATUS[l.status]} color={statusColor(l.status)} />
            </Card>
          ))}
    </Screen>
  );
}
