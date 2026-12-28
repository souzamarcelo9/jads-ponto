import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Badge, Button, Card, LiveClock, Muted, Screen, SyncStatus } from '../../components/ui';
import { ResultCard } from '../../components/ResultCard';
import { PunchConfirmSheet } from '../../components/PunchConfirmSheet';
import { trustedNow } from '../../lib/clock';
import { registerPunch, type PunchLocation, type RegisterResult } from '../../lib/punch';
import { getReceipts, type Receipt } from '../../lib/queue';
import { useSession } from '../../lib/session';
import { useTheme } from '../../lib/theme';

const nowFn = () => trustedNow().ms;
const fmt = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export default function PunchScreen() {
  const t = useTheme();
  const { employee, tenant, locations, offlineProfile } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<RegisterResult | null>(null);
  const [today, setToday] = useState<Receipt[]>([]);
  const [confirming, setConfirming] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!employee) return;
      getReceipts(employee.id).then((list) => {
        const d = new Date().toDateString();
        setToday(list.filter((r) => r.status !== 'rejected' && new Date(r.markedAtMs).toDateString() === d).reverse());
      });
    }, [employee, result]),
  );

  if (!employee || !tenant) return null;
  const f = tenant.settings.features;
  const allowed = (m: string) => !employee.allowedMethods?.length || employee.allowedMethods.includes(m as never);

  /** Abre o painel com o mapa; o horário da marcação é o do momento da confirmação. */
  function punchGps() {
    setResult(null);
    setConfirming(true);
  }

  async function confirmPunch(location: PunchLocation | null) {
    if (!employee) return;
    setConfirming(false);
    setBusy('Registrando…');
    try {
      setResult(await registerPunch({ employeeId: employee.id, employeeName: employee.name, method: 'app_gps', location }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {tenant.brand?.logoUrl ? <Image source={{ uri: tenant.brand.logoUrl }} style={{ width: 44, height: 44, resizeMode: 'contain' }} /> : null}
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: t.text }}>Olá, {employee.name.split(' ')[0]}!</Text>
          <Muted>{tenant.name}</Muted>
        </View>
      </View>

      <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
        <LiveClock nowFn={nowFn} />
        <SyncStatus />
        {offlineProfile ? <Muted>Modo offline — usando dados salvos no aparelho.</Muted> : null}
      </Card>

      {f.gps && allowed('app_gps') ? <Button title={busy ?? 'Registrar ponto'} icon="📍" big loading={!!busy} onPress={punchGps} /> : null}
      {f.qr && allowed('app_qr') ? <Button title="Ler QR Code do local" icon="▦" variant="secondary" onPress={() => router.push('/scan-qr')} /> : null}
      {f.face && allowed('app_face') ? (
        employee.faceEnrolled ? (
          <Button title="Ponto com reconhecimento facial" icon="🙂" variant="secondary" onPress={() => router.push('/face-punch')} />
        ) : (
          <Button title="Cadastrar reconhecimento facial" variant="ghost" onPress={() => router.push('/face-enroll')} />
        )
      ) : null}

      {result ? <ResultCard result={result} /> : null}

      <PunchConfirmSheet
        visible={confirming}
        employee={employee}
        settings={tenant.settings}
        locations={locations}
        onCancel={() => setConfirming(false)}
        onConfirm={confirmPunch}
      />

      <Card>
        <Text style={{ fontWeight: '700', color: t.text }}>Marcações de hoje</Text>
        {today.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {today.map((r) => (
              <Badge key={r.id} text={r.localTime ?? fmt(r.markedAtMs)} color={t.primary} />
            ))}
          </View>
        ) : (
          <Muted>Nenhuma marcação hoje neste aparelho.</Muted>
        )}
      </Card>
    </Screen>
  );
}
