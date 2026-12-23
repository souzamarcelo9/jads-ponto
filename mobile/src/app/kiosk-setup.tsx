import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { Button, Card, Field, Muted, Screen, Title } from '../components/ui';
import { errorMessage } from '../lib/firebase';
import { useSession } from '../lib/session';
import { useTheme } from '../lib/theme';
import { APP_BRAND } from '../lib/config';

export default function KioskSetup() {
  const t = useTheme();
  const { activateKiosk } = useSession();
  const [slug, setSlug] = useState(APP_BRAND.lockedTenantSlug ?? '');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setLoading(true);
    try {
      await activateKiosk(slug.trim(), code.trim());
      router.replace('/kiosk');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <Title sub="Um tablet ou celular fixo na empresa onde todos registram o ponto por crachá QR ou reconhecimento facial — mesmo sem internet.">
        Modo quiosque
      </Title>
      <Card>
        {!APP_BRAND.lockedTenantSlug ? <Field label="Código da empresa" value={slug} onChangeText={setSlug} autoCapitalize="none" /> : null}
        <Field label="Código de ativação" value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" placeholder="XXXX-XXXX" />
        {error ? <Text style={{ color: t.danger }}>{error}</Text> : null}
        <Button title="Ativar quiosque" onPress={submit} loading={loading} />
      </Card>
      <Muted>O código de ativação é gerado pelo RH no painel web, em Quiosques. Ele vale por 24 horas e só pode ser usado uma vez.</Muted>
      <Button title="Voltar" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
