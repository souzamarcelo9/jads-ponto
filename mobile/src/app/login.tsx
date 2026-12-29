import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Linking, Platform, Text, View } from 'react-native';
import { Button, Card, Field, Muted, Screen } from '../components/ui';
import { APP_BRAND, FIREBASE_CONFIG } from '../lib/config';
import { BRAND_ASSETS } from '../brand/assets';
import { errorMessage } from '../lib/firebase';
import { useSession, type PublicTenant } from '../lib/session';
import { useTheme } from '../lib/theme';

function maskCpf(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

export default function Login() {
  const t = useTheme();
  const { signIn, lookupTenant, mode } = useSession();
  const locked = APP_BRAND.lockedTenantSlug;
  const [slug, setSlug] = useState(locked ?? '');
  const [company, setCompany] = useState<PublicTenant | null>(null);
  const [cpf, setCpf] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'signedOut') router.replace('/');
  }, [mode]);

  useEffect(() => {
    if (!locked) return;
    const projeto = FIREBASE_CONFIG.projectId ?? 'NÃO CONFIGURADO (verifique mobile/.env)';
    lookupTenant(locked)
      .then((c) => {
        setCompany(c);
        if (!c) setError(`Empresa "${locked}" não encontrada no projeto ${projeto}. Confira o lockedTenantSlug no brand.json e o mobile/.env.`);
      })
      .catch((err) => setError(`Não foi possível consultar a empresa "${locked}" no projeto ${projeto}: ${errorMessage(err)}`));
  }, [locked, lookupTenant]);

  async function checkCompany() {
    if (!slug.trim()) return;
    try {
      const c = await lookupTenant(slug);
      setCompany(c);
      setError(c ? null : 'Empresa não encontrada. Confira o código com o RH.');
    } catch {
      /* sem internet: segue sem pré-visualização */
    }
  }

  async function submit() {
    setError(null);
    if (!slug || cpf.replace(/\D/g, '').length !== 11 || password.length < 6) {
      setError(locked ? 'Preencha o CPF e a senha.' : 'Preencha código da empresa, CPF e senha.');
      return;
    }
    setLoading(true);
    try {
      await signIn(slug, cpf, password);
      router.replace('/');
    } catch (err) {
      console.error('[login] falha ao entrar\n' + ((err as Error)?.stack ?? String(err))); // pilha completa
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  const color = company?.brand?.primaryColor ?? t.primary;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        {BRAND_ASSETS.loginLogo ? (
          // App com marca própria do cliente: logo empacotado no app (aparece na hora, mesmo offline).
          <View style={{ alignItems: 'center', marginTop: 32, gap: 10 }}>
            <View style={{ backgroundColor: '#FFFFFF', borderRadius: 20, paddingVertical: 18, paddingHorizontal: 22, borderWidth: t.dark ? 0 : 1, borderColor: t.border }}>
              <Image source={BRAND_ASSETS.loginLogo} style={{ width: 250, height: 250 * (299 / 839) }} resizeMode="contain" accessibilityLabel={APP_BRAND.appName} />
            </View>
            <Text style={{ fontSize: 22, fontWeight: '800', color: t.text }}>{APP_BRAND.appName}</Text>
            <Muted>Registro de ponto eletrônico</Muted>
          </View>
        ) : (
        <View style={{ alignItems: 'center', marginTop: 32, gap: 8 }}>
          {company?.brand?.logoUrl ? (
            <Image source={{ uri: company.brand.logoUrl }} style={{ width: 120, height: 60, resizeMode: 'contain' }} />
          ) : (
            <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800' }}>⏱</Text>
            </View>
          )}
          <Text style={{ fontSize: 26, fontWeight: '800', color: t.text }}>{company?.brand?.appName ?? APP_BRAND.appName}</Text>
          {company ? <Muted>{company.name}</Muted> : <Muted>Registro de ponto eletrônico</Muted>}
        </View>
        )}

        <Card>
          {!locked ? (
            <Field label="Código da empresa" value={slug} onChangeText={setSlug} onBlur={checkCompany} autoCapitalize="none" autoCorrect={false} placeholder="ex.: minha-empresa" />
          ) : null}
          <Field label="CPF" value={cpf} onChangeText={(v) => setCpf(maskCpf(v))} keyboardType="number-pad" placeholder="000.000.000-00" />
          <Field label="Senha" value={password} onChangeText={setPassword} secureTextEntry placeholder="••••••••" />
          {error ? <Text style={{ color: t.danger }}>{error}</Text> : null}
          <Button title="Entrar" onPress={submit} loading={loading} />
        </Card>

        <Button title="Configurar este aparelho como quiosque" variant="ghost" onPress={() => router.push('/kiosk-setup')} />
        <Muted>
          Ao entrar, você declara estar ciente da{' '}
          <Text style={{ color: t.primary }} onPress={() => Linking.openURL(APP_BRAND.privacyPolicyUrl)}>
            Política de Privacidade
          </Text>
          . Esqueceu a senha? Fale com o RH da sua empresa.
        </Muted>
      </Screen>
    </KeyboardAvoidingView>
  );
}
