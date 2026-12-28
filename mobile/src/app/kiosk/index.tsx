/**
 * Tela principal do quiosque (PontoREP): relógio, QR Code dinâmico para o app dos
 * colaboradores e atalhos para ponto por crachá e por rosto. Funciona offline.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { currentWindow, signLocationQr } from '../../../../shared/qr';
import { Button, LiveClock, Muted, SyncStatus } from '../../components/ui';
import { trustedNow } from '../../lib/clock';
import { nobleHmac, useKioskPack } from '../../lib/kiosk';
import { useSession } from '../../lib/session';
import { useTheme } from '../../lib/theme';

const nowFn = () => trustedNow().ms;

export default function KioskHome() {
  const { pack, error, loading, refresh } = useKioskPack();
  const { signOut } = useSession();
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [win, setWin] = useState(currentWindow(nowFn()));

  useEffect(() => {
    const id = setInterval(() => setWin(currentWindow(nowFn())), 1000);
    return () => clearInterval(id);
  }, []);

  if (loading && !pack) return <ActivityIndicator style={{ flex: 1 }} size="large" />;
  if (!pack) {
    return (
      <SafeAreaView style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 12, backgroundColor: t.background }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>Não foi possível carregar o quiosque</Text>
        <Muted>{error ?? 'Conecte-se à internet para a primeira configuração.'}</Muted>
        <Button title="Tentar novamente" onPress={refresh} />
        <Button title="Desativar este quiosque" variant="ghost" onPress={() => signOut().then(() => router.replace('/login'))} />
      </SafeAreaView>
    );
  }

  const { tenant, location } = pack;
  const primary = tenant.brand?.primaryColor ?? '#0B5FFF';
  const f = tenant.settings.features;
  const qr = f.qr && location ? signLocationQr(nobleHmac, pack.qrSecret, tenant.id, location.id, win) : null;
  const canFace = f.face && pack.faceTemplates.length > 0;

  function exitKiosk() {
    Alert.alert('Sair do modo quiosque?', 'Para reativar será necessário um novo código gerado pelo RH.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sair', style: 'destructive', onPress: () => signOut().then(() => router.replace('/login')) },
    ]);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.background }}>
      <View style={{ flex: 1, padding: 24, gap: 20, flexDirection: landscape ? 'row' : 'column' }}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 20 }}>
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: primary }}>{tenant.brand?.appName ?? 'JADS Ponto'}</Text>
            <Muted>
              {tenant.name} · {location?.name ?? pack.device.name}
            </Muted>
          </View>
          <LiveClock nowFn={nowFn} large />
          <View style={{ alignItems: 'center' }}>
            <SyncStatus />
          </View>
          <View style={{ gap: 14 }}>
            {f.qr ? <Button title="Registrar com crachá" icon="▦" big onPress={() => router.push('/kiosk/badge')} /> : null}
            {canFace ? <Button title="Registrar com o rosto" icon="🙂" big variant="secondary" onPress={() => router.push('/kiosk/face')} /> : null}
          </View>
        </View>
        {qr ? (
          <View style={{ flex: landscape ? 0.8 : 0, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <View style={{ backgroundColor: '#fff', padding: 16, borderRadius: 20 }}>
              <QRCode value={qr} size={Math.min(width, height) * (landscape ? 0.42 : 0.5)} />
            </View>
            <Muted>Ou leia este QR com o app no seu celular (muda a cada 30 s)</Muted>
          </View>
        ) : null}
      </View>
      <Pressable onLongPress={exitKiosk} delayLongPress={3000} style={{ padding: 12, alignItems: 'center' }}>
        <Muted>
          {pack.employees.length} colaboradores · atualizado {new Date(pack.issuedAtMs).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        </Muted>
      </Pressable>
    </SafeAreaView>
  );
}
