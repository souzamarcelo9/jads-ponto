import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from '../lib/session';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="scan-qr" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="face-punch" options={{ presentation: 'modal' }} />
          <Stack.Screen name="face-enroll" options={{ presentation: 'modal' }} />
          <Stack.Screen name="receipt/[id]" options={{ presentation: 'modal' }} />
        </Stack>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
