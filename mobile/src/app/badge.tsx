import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { doc, getDoc } from 'firebase/firestore';
import { Button, Card, Muted, Screen, Title } from '../components/ui';
import { call, db, errorMessage } from '../lib/firebase';
import { loadEncrypted, saveEncrypted } from '../lib/secureStore';
import { useSession } from '../lib/session';
import { useTheme } from '../lib/theme';

/** Crachá digital: o colaborador mostra este QR para o quiosque da empresa. */
export default function Badge() {
  const t = useTheme();
  const { employee, tenant, claims } = useSession();
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const cached = await loadEncrypted<string>('jads_badge_v1');
      if (cached) setToken(cached);
      try {
        const snap = await getDoc(doc(db, 'tenants', claims.tenantId!, 'employees', claims.employeeId!, 'private', 'badge'));
        const remote = snap.exists() ? (snap.data().token as string) : null;
        if (remote) {
          setToken(remote);
          await saveEncrypted('jads_badge_v1', remote);
        } else if (!cached) {
          await issue();
        }
      } catch {
        /* offline: usa o cache */
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function issue() {
    setLoading(true);
    try {
      const res = await call<Record<string, never>, { token: string }>('issueBadge', {});
      setToken(res.token);
      await saveEncrypted('jads_badge_v1', res.token);
    } catch (err) {
      Alert.alert('Erro', errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <Title sub="Aproxime este QR Code da câmera do quiosque da empresa para registrar o ponto.">Meu crachá</Title>
      <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
        {loading && !token ? <ActivityIndicator /> : null}
        {token ? <QRCode value={token} size={240} /> : null}
        <Text style={{ fontSize: 20, fontWeight: '800', color: t.text, marginTop: 12 }}>{employee?.name}</Text>
        <Muted>{tenant?.name}</Muted>
      </Card>
      <View style={{ gap: 10 }}>
        <Button
          title="Gerar novo crachá"
          variant="ghost"
          onPress={() =>
            Alert.alert('Gerar novo crachá?', 'O crachá atual (inclusive impresso) deixará de funcionar.', [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Gerar', onPress: issue },
            ])
          }
        />
        <Muted>Não compartilhe prints do seu crachá: ele identifica você no ponto. Se perder, gere um novo.</Muted>
        <Button title="Voltar" variant="ghost" onPress={() => router.back()} />
      </View>
    </Screen>
  );
}
