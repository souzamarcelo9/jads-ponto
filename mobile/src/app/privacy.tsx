/**
 * Aviso de privacidade e direitos do titular (LGPD art. 9º e art. 18).
 * No primeiro acesso, o colaborador registra ciência do aviso.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Share, Text } from 'react-native';
import { Button, Card, Muted, Screen, Title } from '../components/ui';
import { APP_BRAND, PRIVACY_TERM_VERSION } from '../lib/config';
import { call, errorMessage } from '../lib/firebase';
import { useSession } from '../lib/session';
import { useTheme } from '../lib/theme';

export default function Privacy() {
  const t = useTheme();
  const { firstRun } = useLocalSearchParams<{ firstRun?: string }>();
  const { tenant, employee, refreshProfile } = useSession();
  const [busy, setBusy] = useState(false);
  const face = tenant?.settings.features.face;

  async function accept() {
    setBusy(true);
    try {
      await call('recordConsent', { type: 'privacy', version: PRIVACY_TERM_VERSION, accepted: true });
      await refreshProfile();
      router.replace('/');
    } catch (err) {
      Alert.alert('Erro', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function exportData() {
    setBusy(true);
    try {
      const data = await call<Record<string, never>, unknown>('exportMyData', {}, 60_000);
      await Share.share({ title: 'Meus dados', message: JSON.stringify(data, null, 2) });
    } catch (err) {
      Alert.alert('Erro', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const Item = ({ title, children }: { title: string; children: string }) => (
    <Card>
      <Text style={{ fontWeight: '700', color: t.text }}>{title}</Text>
      <Muted>{children}</Muted>
    </Card>
  );

  return (
    <Screen>
      <Title sub={`${tenant?.legalName ?? 'Seu empregador'} é o controlador dos dados; o ${APP_BRAND.appName} é o operador.`}>Privacidade</Title>
      <Item title="Quais dados tratamos">
        Nome, CPF, cargo, horários de marcação, localização no momento da marcação (não rastreamos você fora disso), identificação do aparelho e,
        somente se você cadastrar, um modelo numérico do rosto (não guardamos sua foto).
      </Item>
      <Item title="Para quê">
        Cumprir a obrigação legal de controle de jornada (CLT art. 74 e Portaria MTP 671/2021), calcular horas, prevenir fraudes nas marcações e
        disponibilizar seus comprovantes, espelho e holerites.
      </Item>
      <Item title="Por quanto tempo">
        Registros de ponto são mantidos pelo prazo legal (até 5 anos, e por 2 anos após o fim do contrato). O modelo facial é apagado quando você pede ou
        quando deixa a empresa.
      </Item>
      <Item title="Seus direitos">
        Acessar, corrigir e exportar seus dados, saber com quem são compartilhados e revogar o consentimento da biometria a qualquer momento. Pedidos sobre o
        tratamento devem ser feitos ao RH (encarregado/DPO da empresa).
      </Item>
      {face ? (
        <Item title="Reconhecimento facial (opcional)">
          É um dado sensível (LGPD art. 11). O cadastro é opcional e depende do seu aceite. O processamento acontece no aparelho; nenhuma foto é enviada ou
          armazenada. Você pode remover a qualquer momento no Perfil.
        </Item>
      ) : null}
      <Text style={{ color: t.primary }} onPress={() => Linking.openURL(APP_BRAND.privacyPolicyUrl)}>
        Ler a Política de Privacidade completa
      </Text>

      {firstRun || !employee?.consents?.privacy?.accepted ? (
        <Button title="Li e estou ciente" onPress={accept} loading={busy} />
      ) : (
        <>
          <Button title="Exportar meus dados" variant="secondary" onPress={exportData} loading={busy} />
          <Button title="Voltar" variant="ghost" onPress={() => router.back()} />
        </>
      )}
    </Screen>
  );
}
