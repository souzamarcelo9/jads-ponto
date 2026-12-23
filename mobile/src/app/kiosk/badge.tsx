import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { parseBadgeQr } from '../../../../shared/qr';
import { Button, Muted } from '../../components/ui';
import { KioskResult, type KioskOutcome } from '../../components/KioskResult';
import { markPunched, recentlyPunched, sha256Hex, useKioskPack } from '../../lib/kiosk';
import { registerPunch } from '../../lib/punch';

export default function KioskBadge() {
  const { pack } = useKioskPack(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('front');
  const [outcome, setOutcome] = useState<KioskOutcome | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    const id = setTimeout(() => router.back(), 60_000); // volta à tela inicial se ninguém usar
    return () => clearTimeout(id);
  }, []);

  async function onScan(data: string) {
    if (busy.current || !pack || outcome) return;
    const badge = parseBadgeQr(data);
    if (!badge) return setHint('Este QR não é um crachá de ponto.');
    if (badge.tenantId !== pack.tenant.id) return setHint('Crachá de outra empresa.');
    const emp = pack.employees.find((e) => e.id === badge.employeeId);
    if (!emp || !emp.badgeTokenHash || sha256Hex(badge.token) !== emp.badgeTokenHash) {
      return setOutcome({ kind: 'error', title: 'Crachá não reconhecido', detail: 'Crachá revogado ou colaborador inativo. Procure o RH.' });
    }
    if (emp.allowedMethods.length && !emp.allowedMethods.includes('kiosk_qr')) {
      return setOutcome({ kind: 'error', title: emp.name, detail: 'Você não está autorizado a usar o crachá neste quiosque.' });
    }
    const recent = recentlyPunched(emp.id);
    if (recent) {
      return setOutcome({ kind: 'info', title: emp.name, detail: `Ponto já registrado às ${new Date(recent).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` });
    }
    busy.current = true;
    try {
      const r = await registerPunch({ employeeId: emp.id, employeeName: emp.name, method: 'kiosk_qr', badgeToken: badge.token });
      if (r.status !== 'rejected') markPunched(emp.id);
      setOutcome({ kind: r.status === 'rejected' ? 'error' : 'success', title: emp.name, result: r });
    } finally {
      busy.current = false;
    }
  }

  if (outcome) return <KioskResult outcome={outcome} onDone={() => router.back()} />;
  if (!permission) return null;
  if (!permission.granted) {
    return (
      <SafeAreaView style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 12 }}>
        <Muted>O quiosque precisa da câmera para ler os crachás.</Muted>
        <Button title="Permitir câmera" onPress={requestPermission} />
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView style={{ flex: 1 }} facing={facing} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(e) => onScan(e.data)} />
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 120, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
        <View style={{ width: 280, height: 280, borderWidth: 5, borderColor: '#fff', borderRadius: 28 }} />
      </View>
      <View style={{ padding: 16, gap: 10 }}>
        <Text style={{ color: '#fff', textAlign: 'center', fontSize: 20, fontWeight: '700' }}>{hint ?? 'Mostre o QR do seu crachá para a câmera'}</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button title="Trocar câmera" variant="secondary" onPress={() => setFacing(facing === 'front' ? 'back' : 'front')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Voltar" variant="danger" onPress={() => router.back()} />
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}
