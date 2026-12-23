/** Espelho de ponto do colaborador com assinatura eletrônica do mês fechado. */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { computeTimesheet, type DaySummary, type TimesheetTotals } from '../../../shared/timesheet';
import { dateRange, fromMinutes, monthRange } from '../../../shared/time';
import { OCCURRENCE_LABEL, type Leave, type PunchAdjustment, type PunchRecord, type Schedule } from '../../../shared/types';
import { Badge, Button, Card, Muted, Screen, Title } from '../components/ui';
import { call, db, errorMessage } from '../lib/firebase';
import { useSession } from '../lib/session';
import { useTheme } from '../lib/theme';

const pad = (n: number) => String(n).padStart(2, '0');
function shiftMonth(m: string, delta: number) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export default function Timesheet() {
  const t = useTheme();
  const { employee, claims } = useSession();
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const [month, setMonth] = useState(todayIso.slice(0, 7));
  const [data, setData] = useState<{ days: DaySummary[]; totals: TimesheetTotals } | null>(null);
  const [signature, setSignature] = useState<{ hash: string; signedAtMs: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);

  const load = useCallback(async () => {
    if (!employee || !claims.tenantId) return;
    setError(null);
    setData(null);
    const tid = claims.tenantId;
    const { start, end } = monthRange(month);
    try {
      const mine = (name: string, field: string) =>
        getDocs(query(collection(db, 'tenants', tid, name), where('employeeId', '==', employee.id), where(field, '>=', start), where(field, '<=', end)));
      const [p, a, l, h, s, sig] = await Promise.all([
        mine('punches', 'localDate'),
        mine('punchAdjustments', 'date'),
        getDocs(query(collection(db, 'tenants', tid, 'leaves'), where('employeeId', '==', employee.id), where('status', '==', 'approved'))),
        getDocs(query(collection(db, 'tenants', tid, 'holidays'), where('date', '>=', start), where('date', '<=', end))),
        employee.scheduleId ? getDoc(doc(db, 'tenants', tid, 'schedules', employee.scheduleId)) : Promise.resolve(null),
        getDoc(doc(db, 'tenants', tid, 'timesheetSignatures', `${employee.id}_${month}`)),
      ]);
      const schedule = s?.exists() ? ({ id: s.id, ...s.data() } as Schedule) : null;
      setData(
        computeTimesheet({
          employeeId: employee.id,
          dates: dateRange(start, end),
          schedule,
          punches: p.docs.map((d) => {
            const x = d.data() as PunchRecord;
            return { id: d.id, localDate: x.localDate, localTime: x.localTime, flags: x.flags };
          }),
          adjustments: a.docs.map((d) => ({ id: d.id, ...d.data() }) as PunchAdjustment),
          leaves: l.docs.map((d) => ({ id: d.id, ...d.data() }) as Leave),
          holidays: new Set(h.docs.map((d) => String(d.data().date))),
          today: todayIso,
        }),
      );
      setSignature(sig.exists() ? (sig.data() as { hash: string; signedAtMs: number }) : null);
    } catch {
      setError('Sem conexão. O espelho precisa de internet para ser calculado.');
    }
  }, [employee, claims.tenantId, month, todayIso]);

  useEffect(() => {
    void load();
  }, [load]);

  async function sign() {
    setSigning(true);
    try {
      await call('signTimesheet', { month });
      Alert.alert('Espelho assinado', 'Sua assinatura eletrônica foi registrada.');
      void load();
    } catch (err) {
      Alert.alert('Erro', errorMessage(err));
    } finally {
      setSigning(false);
    }
  }

  const closed = month < todayIso.slice(0, 7);
  const [y, m] = month.split('-');
  return (
    <Screen>
      <Title sub="Horas trabalhadas, saldo e ocorrências do mês.">Meu espelho</Title>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Button title="‹" variant="ghost" onPress={() => setMonth(shiftMonth(month, -1))} />
        <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>{`${m}/${y}`}</Text>
        <Button title="›" variant="ghost" disabled={!closed} onPress={() => setMonth(shiftMonth(month, 1))} />
      </View>
      {error ? <Muted>{error}</Muted> : null}
      {data ? (
        <>
          <Card style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
            {[
              ['Previstas', fromMinutes(data.totals.expectedMinutes)],
              ['Trabalhadas', fromMinutes(data.totals.workedMinutes)],
              ['Saldo', fromMinutes(data.totals.balanceMinutes)],
            ].map(([k, v]) => (
              <View key={k} style={{ alignItems: 'center' }}>
                <Muted>{k}</Muted>
                <Text style={{ fontSize: 18, fontWeight: '800', color: k === 'Saldo' && data.totals.balanceMinutes < 0 ? t.danger : t.text }}>{v}</Text>
              </View>
            ))}
          </Card>
          {data.days
            .filter((d) => d.punches.length || d.expectedMinutes || d.leave || d.occurrences.length)
            .map((d) => (
              <Pressable key={d.date}>
                <Card>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontWeight: '700', color: t.text }}>{d.date.split('-').reverse().slice(0, 2).join('/')}</Text>
                    <Text style={{ color: t.muted }}>
                      {fromMinutes(d.workedMinutes)} {d.balanceMinutes ? `(${d.balanceMinutes > 0 ? '+' : ''}${fromMinutes(d.balanceMinutes)})` : ''}
                    </Text>
                  </View>
                  <Text style={{ color: t.text }}>{d.punches.map((p) => (p.source === 'adjustment' ? `${p.time}*` : p.time)).join('  ·  ') || (d.leave ? d.leave : d.holiday ? 'Feriado' : '—')}</Text>
                  {d.occurrences.map((o, i) => (
                    <Badge key={i} text={OCCURRENCE_LABEL[o.type]} color={o.severity === 'critical' ? t.danger : t.warning} />
                  ))}
                </Card>
              </Pressable>
            ))}
          <Muted>* marcação incluída por ajuste aprovado pelo RH.</Muted>
          {signature ? (
            <Card>
              <Text style={{ fontWeight: '700', color: t.success }}>✓ Assinado em {new Date(signature.signedAtMs).toLocaleString('pt-BR')}</Text>
              <Muted>Código de verificação: {signature.hash.slice(0, 20)}…</Muted>
            </Card>
          ) : closed ? (
            <Button title="Assinar espelho do mês" onPress={sign} loading={signing} />
          ) : (
            <Muted>A assinatura fica disponível após o fechamento do mês.</Muted>
          )}
        </>
      ) : null}
      <Button title="Voltar" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
