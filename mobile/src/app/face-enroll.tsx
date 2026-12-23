import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { FaceCapture, type FaceCaptureResult } from '../components/FaceCapture';
import { Button, Card, Muted, Screen, Title } from '../components/ui';
import { FACE_MODEL_VERSION } from '../lib/face/faceService';
import { call, errorMessage } from '../lib/firebase';
import { saveEncrypted } from '../lib/secureStore';
import { useSession } from '../lib/session';
import { useTheme } from '../lib/theme';

/** Cadastro facial com termo de consentimento específico (LGPD art. 11, I). */
export default function FaceEnroll() {
  const t = useTheme();
  const { refreshProfile, tenant } = useSession();
  const [agreed, setAgreed] = useState(false);
  const [step, setStep] = useState<'consent' | 'capture' | 'saving'>('consent');

  async function onResult(r: FaceCaptureResult) {
    setStep('saving');
    try {
      await call('saveFaceTemplate', { embedding: r.embedding, modelVersion: FACE_MODEL_VERSION, consentAccepted: true });
      await saveEncrypted('jads_my_face_v1', { embedding: r.embedding, modelVersion: FACE_MODEL_VERSION });
      await refreshProfile();
      Alert.alert('Pronto!', 'Reconhecimento facial cadastrado.');
      router.back();
    } catch (err) {
      Alert.alert('Erro', `${errorMessage(err)}\nO cadastro facial precisa de internet.`);
      setStep('capture');
    }
  }

  if (step !== 'consent') {
    return (
      <Screen>
        <Title>Cadastro facial</Title>
        {step === 'saving' ? <Muted>Salvando…</Muted> : <FaceCapture mode="enroll" onResult={onResult} onCancel={() => router.back()} />}
      </Screen>
    );
  }

  return (
    <Screen>
      <Title sub="Leia com atenção antes de continuar.">Termo de uso de biometria facial</Title>
      <Card>
        <Muted>
          Autorizo {tenant?.legalName ?? 'meu empregador'} a tratar meu dado biométrico facial, exclusivamente para confirmar minha identidade no registro de
          ponto e prevenir fraudes.{'\n\n'}• As fotos são processadas no aparelho e descartadas; apenas um vetor numérico é armazenado, de forma protegida.{'\n'}• O
          cadastro é opcional: posso registrar o ponto por GPS ou QR Code.{'\n'}• Posso revogar este consentimento a qualquer momento no Perfil, e o modelo será
          apagado.{'\n'}• O modelo é excluído automaticamente quando eu deixar a empresa.
        </Muted>
      </Card>
      <Pressable onPress={() => setAgreed(!agreed)} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <View style={{ width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: t.primary, backgroundColor: agreed ? t.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {agreed ? <Text style={{ color: '#fff', fontWeight: '800' }}>✓</Text> : null}
        </View>
        <Text style={{ flex: 1, color: t.text }}>Li e concordo com o termo de uso de biometria facial.</Text>
      </Pressable>
      <Button title="Continuar" disabled={!agreed} onPress={() => setStep('capture')} />
      <Button title="Agora não" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
