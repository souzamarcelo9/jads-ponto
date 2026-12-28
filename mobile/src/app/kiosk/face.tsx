import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FaceCapture, type FaceCaptureResult } from '../../components/FaceCapture';
import { KioskResult, type KioskOutcome } from '../../components/KioskResult';
import { FACE_MODEL_VERSION } from '../../lib/face/faceService';
import { bestMatch } from '../../lib/face/math';
import { markPunched, recentlyPunched, useKioskPack } from '../../lib/kiosk';
import { registerPunch } from '../../lib/punch';
import { useTheme } from '../../lib/theme';

/** Identificação 1:N offline: compara o rosto com os modelos baixados para este quiosque. */
export default function KioskFace() {
  const { pack } = useKioskPack(false);
  const [outcome, setOutcome] = useState<KioskOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const t = useTheme();

  useEffect(() => {
    const id = setTimeout(() => router.back(), 90_000);
    return () => clearTimeout(id);
  }, []);

  async function onResult(r: FaceCaptureResult) {
    if (!pack) return;
    const candidates = pack.faceTemplates.filter((t) => t.modelVersion === FACE_MODEL_VERSION);
    const match = bestMatch(r.embedding, candidates, pack.tenant.settings.faceMatchThreshold);
    if (!match) {
      setOutcome({ kind: 'error', title: 'Rosto não reconhecido', detail: 'Tente novamente olhando para a câmera, ou use o crachá.' });
      return;
    }
    const emp = pack.employees.find((e) => e.id === match.employeeId);
    if (!emp) return;
    const recent = recentlyPunched(emp.id);
    if (recent) {
      setOutcome({ kind: 'info', title: emp.name, detail: `Ponto já registrado às ${new Date(recent).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` });
      return;
    }
    const res = await registerPunch({
      employeeId: emp.id,
      employeeName: emp.name,
      method: 'kiosk_face',
      face: { score: Math.round(match.score * 1000) / 1000, liveness: r.liveness, modelVersion: FACE_MODEL_VERSION },
    });
    if (res.status !== 'rejected') markPunched(emp.id);
    setOutcome({ kind: res.status === 'rejected' ? 'error' : 'success', title: emp.name, result: res });
  }

  if (outcome) {
    return (
      <KioskResult
        outcome={outcome}
        onDone={() => router.back()}
        onRetry={
          outcome.kind === 'error'
            ? () => {
                setOutcome(null);
                setAttempt(attempt + 1);
              }
            : undefined
        }
      />
    );
  }
  return (
    <SafeAreaView style={{ flex: 1, padding: 20, backgroundColor: t.background }}>
      <FaceCapture key={attempt} mode="verify" autoCapture onResult={onResult} onCancel={() => router.back()} />
    </SafeAreaView>
  );
}
