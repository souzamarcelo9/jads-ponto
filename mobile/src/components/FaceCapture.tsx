/**
 * Captura facial com prova de vida simples (movimento de cabeça):
 *   1) foto de frente  2) foto com o rosto levemente virado.
 * Uma foto impressa ou tela parada não consegue mudar o ângulo do rosto.
 * Obs.: é uma barreira básica; não substitui liveness certificado (ISO 30107-3).
 */
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { analyzePhoto, FACE_ERROR_MESSAGE, isFaceAvailable, type FaceShot } from '../lib/face/faceService';
import { averageEmbedding, cosine } from '../lib/face/math';
import { useTheme } from '../lib/theme';
import { Button, Muted } from './ui';

type Step = { kind: 'front' } | { kind: 'turn' };

export interface FaceCaptureResult {
  embedding: number[];
  liveness: boolean;
}

export function FaceCapture({
  mode,
  onResult,
  onCancel,
  autoCapture = false,
}: {
  mode: 'enroll' | 'verify';
  onResult: (r: FaceCaptureResult) => void;
  onCancel?: () => void;
  autoCapture?: boolean;
}) {
  const t = useTheme();
  const cam = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [shots, setShots] = useState<FaceShot[]>([]);
  const [countdown, setCountdown] = useState<number | null>(null);

  // Cadastro: 3 fotos de frente + 1 virada. Verificação: 1 de frente + 1 virada.
  const fronts = mode === 'enroll' ? 3 : 1;
  const step: Step = shots.length < fronts ? { kind: 'front' } : { kind: 'turn' };

  useEffect(() => {
    isFaceAvailable().then(setReady);
  }, []);

  useEffect(() => {
    if (!autoCapture || !ready || busy || !permission?.granted) return;
    setCountdown(3);
    const id = setInterval(() => {
      setCountdown((c) => {
        if (c === null) return null;
        if (c <= 1) {
          clearInterval(id);
          void capture();
          return null;
        }
        return c - 1;
      });
    }, 900);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCapture, ready, busy, shots.length, permission?.granted]);

  async function capture() {
    if (!cam.current || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const pic = await cam.current.takePictureAsync({ quality: 0.8, skipProcessing: false });
      const res = await analyzePhoto(pic.uri);
      if (!res.ok) {
        setMessage(FACE_ERROR_MESSAGE[res.error]);
        return;
      }
      const shot = res.shot;
      if (step.kind === 'front') {
        if (Math.abs(shot.yaw) > 15) return setMessage('Olhe de frente para a câmera.');
        if (shot.eyesOpen !== null && shot.eyesOpen < 0.4) return setMessage('Mantenha os olhos abertos.');
        if (shots.length && cosine(shots[0].embedding, shot.embedding) < 0.55) {
          setShots([]);
          return setMessage('Rosto diferente detectado. Vamos recomeçar.');
        }
        setShots([...shots, shot]);
        return;
      }
      // Passo "virar o rosto": prova de vida + mesma pessoa
      const turned = Math.abs(shot.yaw - shots[0].yaw) >= 12;
      const same = cosine(shots[0].embedding, shot.embedding) >= 0.5;
      if (!turned) return setMessage('Vire um pouco mais o rosto para o lado.');
      if (!same) {
        setShots([]);
        return setMessage('Não conseguimos confirmar que é a mesma pessoa. Tente novamente.');
      }
      onResult({ embedding: averageEmbedding(shots.map((s) => s.embedding)), liveness: true });
      setShots([]);
    } catch (err) {
      setMessage(`Erro na captura: ${String((err as Error).message ?? err)}`);
    } finally {
      setBusy(false);
    }
  }

  if (ready === null) return <ActivityIndicator style={{ marginTop: 40 }} />;
  if (!ready) {
    return (
      <View style={{ gap: 12 }}>
        <Muted>{FACE_ERROR_MESSAGE.NOT_READY} Na primeira vez é preciso internet para baixar o modelo (~5 MB).</Muted>
        {onCancel ? <Button title="Voltar" variant="ghost" onPress={onCancel} /> : null}
      </View>
    );
  }
  if (!permission?.granted) {
    return (
      <View style={{ gap: 12 }}>
        <Muted>Precisamos da câmera para o reconhecimento facial. A foto é processada no aparelho e descartada.</Muted>
        <Button title="Permitir câmera" onPress={requestPermission} />
      </View>
    );
  }

  const instruction =
    step.kind === 'front'
      ? mode === 'enroll'
        ? `Olhe de frente para a câmera (${shots.length + 1}/${fronts})`
        : 'Olhe de frente para a câmera'
      : 'Agora vire levemente o rosto para o lado';

  return (
    <View style={{ gap: 12 }}>
      <View style={{ borderRadius: 24, overflow: 'hidden', aspectRatio: 3 / 4, backgroundColor: '#000' }}>
        <CameraView ref={cam} style={{ flex: 1 }} facing="front" animateShutter={false} />
        <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: '70%', aspectRatio: 0.78, borderRadius: 999, borderWidth: 4, borderColor: busy ? t.warning : '#FFFFFFCC' }} />
          {countdown !== null ? <Text style={{ position: 'absolute', fontSize: 64, color: '#fff', fontWeight: '800' }}>{countdown}</Text> : null}
        </View>
      </View>
      <Text style={{ fontSize: 18, fontWeight: '700', textAlign: 'center', color: t.text }}>{instruction}</Text>
      {message ? <Text style={{ color: t.danger, textAlign: 'center' }}>{message}</Text> : null}
      {!autoCapture ? <Button title={busy ? 'Analisando…' : 'Capturar'} loading={busy} onPress={capture} big /> : null}
      {onCancel ? <Button title="Cancelar" variant="ghost" onPress={onCancel} /> : null}
    </View>
  );
}
