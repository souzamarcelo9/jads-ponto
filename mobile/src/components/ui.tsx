import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../lib/theme';
import { usePendingCount } from '../lib/queue';

export function Screen({ children, scroll = true, style }: { children: ReactNode; scroll?: boolean; style?: ViewStyle }) {
  const t = useTheme();
  const body = <View style={[{ padding: 20, gap: 16 }, style]}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.background }} edges={['top', 'left', 'right']}>
      {scroll ? <ScrollView keyboardShouldPersistTaps="handled">{body}</ScrollView> : body}
    </SafeAreaView>
  );
}

export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 24, fontWeight: '700', color: t.text }}>{children}</Text>
      {sub ? <Text style={{ fontSize: 14, color: t.muted }}>{sub}</Text> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <View style={[{ backgroundColor: t.card, borderRadius: 16, padding: 16, gap: 10, borderWidth: 1, borderColor: t.border }, style]}>
      {children}
    </View>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  big,
  icon,
}: {
  title: string;
  onPress: () => unknown;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  big?: boolean;
  icon?: string;
}) {
  const t = useTheme();
  const bg = { primary: t.primary, secondary: t.secondary, ghost: 'transparent', danger: t.danger }[variant];
  const fg = variant === 'ghost' ? t.primary : t.onPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, paddingVertical: big ? 22 : 14 },
        variant === 'ghost' && { borderWidth: 1, borderColor: t.border },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={{ color: fg, fontSize: big ? 20 : 16, fontWeight: '700' }}>{icon ? `${icon}  ${title}` : title}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 13, color: t.muted, fontWeight: '600' }}>{label}</Text>
      <TextInput
        placeholderTextColor={t.placeholder}
        {...props}
        style={{ borderWidth: 1, borderColor: t.border, borderRadius: 12, padding: 14, fontSize: 16, backgroundColor: t.inputBg, color: t.text }}
      />
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={{ color: t.muted, fontSize: 13, lineHeight: 19 }}>{children}</Text>;
}

export function Badge({ text, color }: { text: string; color: string }) {
  return (
    <View style={{ backgroundColor: `${color}1A`, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' }}>
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

/** Relógio com horas, minutos e segundos (exigência da Portaria 671 para coletores do REP-P). */
export function LiveClock({ nowFn, large }: { nowFn: () => number; large?: boolean }) {
  const t = useTheme();
  const [now, setNow] = useState(nowFn());
  useEffect(() => {
    const id = setInterval(() => setNow(nowFn()), 1000);
    return () => clearInterval(id);
  }, [nowFn]);
  const d = new Date(now);
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={{ fontSize: large ? 72 : 52, fontWeight: '800', color: t.text, fontVariant: ['tabular-nums'] }}>{time}</Text>
      <Text style={{ fontSize: large ? 20 : 15, color: t.muted, textTransform: 'capitalize' }}>{date}</Text>
    </View>
  );
}

export function SyncStatus() {
  const t = useTheme();
  const pending = usePendingCount();
  if (!pending) return <Badge text="✓ Tudo sincronizado" color={t.success} />;
  return <Badge text={`⏳ ${pending} marcação(ões) aguardando internet`} color={t.warning} />;
}

const styles = StyleSheet.create({
  btn: { borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
});
