import { Redirect, Stack } from 'expo-router';
import { useSession } from '../../lib/session';

export default function KioskLayout() {
  const { mode, initializing } = useSession();
  if (!initializing && mode !== 'kiosk') return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />;
}
