import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from '../lib/session';
import { ThemePrefProvider, useTheme } from '../lib/theme';
import { BrandIntro } from '../components/BrandIntro';

function ThemedStack() {
  const t = useTheme();
  return (
    <>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.background } }}>
        <Stack.Screen name="scan-qr" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="face-punch" options={{ presentation: 'modal' }} />
        <Stack.Screen name="face-enroll" options={{ presentation: 'modal' }} />
        <Stack.Screen name="receipt/[id]" options={{ presentation: 'modal' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemePrefProvider>
        <SessionProvider>
          <ThemedStack />
          <BrandIntro />
        </SessionProvider>
      </ThemePrefProvider>
    </SafeAreaProvider>
  );
}
