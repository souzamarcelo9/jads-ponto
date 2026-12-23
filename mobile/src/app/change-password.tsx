import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from '@firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { Button, Card, Field, Muted, Screen, Title } from '../components/ui';
import { auth, db, errorMessage } from '../lib/firebase';
import { useSession } from '../lib/session';
import { useTheme } from '../lib/theme';

export default function ChangePassword() {
  const t = useTheme();
  const { claims, refreshProfile, employee } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    if (next.length < 8) return setError('A nova senha deve ter ao menos 8 caracteres.');
    if (next !== confirm) return setError('As senhas não conferem.');
    const user = auth.currentUser;
    if (!user?.email) return;
    setLoading(true);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
      await updatePassword(user, next);
      if (claims.tenantId && claims.employeeId) {
        await updateDoc(doc(db, 'tenants', claims.tenantId, 'employees', claims.employeeId), { mustChangePassword: false });
      }
      await refreshProfile();
      router.replace('/');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <Title sub={employee?.mustChangePassword ? 'Por segurança, troque a senha provisória definida pelo RH.' : undefined}>Trocar senha</Title>
      <Card>
        <Field label="Senha atual" value={current} onChangeText={setCurrent} secureTextEntry />
        <Field label="Nova senha" value={next} onChangeText={setNext} secureTextEntry />
        <Field label="Confirmar nova senha" value={confirm} onChangeText={setConfirm} secureTextEntry />
        {error ? <Text style={{ color: t.danger }}>{error}</Text> : null}
        <Button title="Salvar" onPress={submit} loading={loading} />
      </Card>
      <Muted>Use ao menos 8 caracteres, misturando letras e números. Não compartilhe sua senha.</Muted>
    </Screen>
  );
}
