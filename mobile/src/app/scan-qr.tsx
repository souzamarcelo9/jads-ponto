import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { parseLocationQr } from '../../../shared/qr';
import { Button, Muted } from '../components/ui';
import { getPunchLocation, registerPunch, type RegisterResult } from '../lib/punch';
import { useSession } from '../lib/session';
import { useTheme } from '../lib/theme';
import { ResultCard } from '../components/ResultCard';

/** O colaborador lê o QR Code fixado no local (ou exibido no quiosque) com o próprio celular. */
export default function ScanQr() {
  const t = useTheme();
  const { employee, claims } = useSession();
  const [permission, requestPermission] = useCameraPermissions();
  const lock = useRef(false);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<RegisterResult | null>(null);

  async function onScan(data: string) {
    if (lock.current || !employee) return;
    const qr = parseLocationQr(data);
    if (!qr) return setStatus('Este não é um QR Code de ponto.');
    if (qr.tenantId !== claims.tenantId) return setStatus('QR Code de outra empresa.');
    lock.current = true;
    setStatus('Registrando…');
    try {
      const location = await getPunchLocation(6000);
      setResult(await registerPunch({ employeeId: employee.id, employeeName: employee.name, method: 'app_qr', qrToken: data, location }));
      setStatus(null);
    } catch (err) {
      setStatus(String((err as Error).message));
      lock.current = false;
    }
  }

  if (!permission) return null;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
      {result ? (
        <View style={{ flex: 1, padding: 20, justifyContent: 'center', backgroundColor: t.background, gap: 16 }}>
          <ResultCard result={result} />
          <Button title="Concluir" onPress={() => router.back()} />
        </View>
      ) : !permission.granted ? (
        <View style={{ flex: 1, padding: 20, justifyContent: 'center', backgroundColor: t.background, gap: 12 }}>
          <Muted>Precisamos da câmera para ler o QR Code do local.</Muted>
          <Button title="Permitir câmera" onPress={requestPermission} />
          <Button title="Cancelar" variant="ghost" onPress={() => router.back()} />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(e) => onScan(e.data)} />
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
            <View style={{ width: 240, height: 240, borderWidth: 4, borderColor: '#fff', borderRadius: 24 }} />
          </View>
          <View style={{ padding: 20, gap: 10, backgroundColor: '#000' }}>
            <Text style={{ color: '#fff', textAlign: 'center', fontSize: 16 }}>{status ?? 'Aponte para o QR Code do local de trabalho'}</Text>
            <Button title="Cancelar" variant="ghost" onPress={() => router.back()} />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}
