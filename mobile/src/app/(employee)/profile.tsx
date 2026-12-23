import { router } from 'expo-router';
import { Alert, Text } from 'react-native';
import { maskCpf } from '../../../../shared/cpf';
import { Button, Card, Muted, Screen, Title } from '../../components/ui';
import { APP_BRAND, APP_VERSION } from '../../lib/config';
import { call, errorMessage } from '../../lib/firebase';
import { useSession } from '../../lib/session';
import { useTheme } from '../../lib/theme';
import { removeEncrypted } from '../../lib/secureStore';
import { usePendingCount } from '../../lib/queue';

export default function Profile() {
  const t = useTheme();
  const { employee, tenant, signOut, refreshProfile } = useSession();
  const pending = usePendingCount();
  if (!employee || !tenant) return null;
  const f = tenant.settings.features;

  function confirmSignOut() {
    Alert.alert(
      'Sair',
      pending ? `Há ${pending} marcação(ões) aguardando internet. Elas continuam salvas neste aparelho e serão enviadas no próximo login.` : 'Deseja sair do aplicativo?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Sair', style: 'destructive', onPress: () => signOut().then(() => router.replace('/login')) },
      ],
    );
  }

  function removeFace() {
    Alert.alert('Remover biometria', 'Seu modelo facial será apagado. Você poderá continuar marcando o ponto por GPS ou QR Code.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          try {
            await call('deleteFaceTemplate', {});
            await removeEncrypted('jads_my_face_v1');
            await refreshProfile();
          } catch (err) {
            Alert.alert('Erro', errorMessage(err));
          }
        },
      },
    ]);
  }

  return (
    <Screen>
      <Title sub={tenant.name}>{employee.name}</Title>
      <Card>
        <Text style={{ color: t.text }}>CPF: {maskCpf(employee.cpf)}</Text>
        {employee.position ? <Text style={{ color: t.text }}>Cargo: {employee.position}</Text> : null}
        {employee.department ? <Text style={{ color: t.text }}>Setor: {employee.department}</Text> : null}
      </Card>

      {f.kiosk && f.qr ? <Button title="Meu crachá QR" icon="▦" variant="secondary" onPress={() => router.push('/badge')} /> : null}
      <Button title="Meu espelho de ponto" icon="🗓" variant="secondary" onPress={() => router.push('/timesheet')} />
      {f.payslips ? <Button title="Meus holerites" icon="💵" variant="secondary" onPress={() => router.push('/payslips')} /> : null}
      {f.face ? (
        employee.faceEnrolled ? (
          <Button title="Remover reconhecimento facial" variant="ghost" onPress={removeFace} />
        ) : (
          <Button title="Cadastrar reconhecimento facial" variant="ghost" onPress={() => router.push('/face-enroll')} />
        )
      ) : null}
      <Button title="Privacidade e meus dados (LGPD)" variant="ghost" onPress={() => router.push('/privacy')} />
      <Button title="Trocar senha" variant="ghost" onPress={() => router.push('/change-password')} />
      <Button title="Sair" variant="danger" onPress={confirmSignOut} />
      <Muted>
        {APP_BRAND.appName} v{APP_VERSION} · Suporte: {APP_BRAND.supportEmail}
      </Muted>
    </Screen>
  );
}
