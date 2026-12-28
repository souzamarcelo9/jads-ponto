import { Redirect, Tabs } from 'expo-router';
import { Text, type ColorValue } from 'react-native';
import { useSession } from '../../lib/session';
import { useTheme } from '../../lib/theme';

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ fontSize: 20, color }}>{glyph}</Text>;

export default function EmployeeLayout() {
  const t = useTheme();
  const { mode, initializing } = useSession();
  if (!initializing && mode !== 'employee') return <Redirect href="/" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.muted,
        tabBarStyle: { backgroundColor: t.card, borderTopColor: t.border },
        sceneStyle: { backgroundColor: t.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Ponto', tabBarIcon: icon('⏱') }} />
      <Tabs.Screen name="history" options={{ title: 'Marcações', tabBarIcon: icon('🗒') }} />
      <Tabs.Screen name="requests" options={{ title: 'Solicitações', tabBarIcon: icon('✉') }} />
      <Tabs.Screen name="profile" options={{ title: 'Perfil', tabBarIcon: icon('👤') }} />
    </Tabs>
  );
}
