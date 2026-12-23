import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useSession } from '../lib/session';

/** Roteia para login, troca de senha, aceite de privacidade, app do colaborador ou quiosque. */
export default function Index() {
  const { initializing, mode, employee, tenant } = useSession();
  if (initializing) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (mode === 'signedOut') return <Redirect href="/login" />;
  if (mode === 'kiosk') return <Redirect href="/kiosk" />;
  if (!tenant || !employee) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (employee.mustChangePassword) return <Redirect href="/change-password" />;
  if (!employee.consents?.privacy?.accepted) return <Redirect href="/privacy?firstRun=1" />;
  return <Redirect href="/(employee)" />;
}
