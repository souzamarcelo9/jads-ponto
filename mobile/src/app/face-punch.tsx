import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { FaceCapture, type FaceCaptureResult } from '../components/FaceCapture';
import { ResultCard } from '../components/ResultCard';
import { Button, Muted, Screen, Title } from '../components/ui';
import { FACE_MODEL_VERSION } from '../lib/face/faceService';
import { cosine } from '../lib/face/math';
import { db } from '../lib/firebase';
import { getPunchLocation, registerPunch, type RegisterResult } from '../lib/punch';
import { loadEncrypted, saveEncrypted } from '../lib/secureStore';
import { useSession } from '../lib/session';

interface MyFace {
  embedding: number[];
  modelVersion: string;
}

/** Ponto com verificação facial 1:1 (o rosto é comparado só com o modelo do próprio colaborador). */
export default function FacePunch() {
  const { employee, tenant, claims } = useSession();
  const [template, setTemplate] = useState<MyFace | null | undefined>(undefined);
  const [result, setResult] = useState<RegisterResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      let t = await loadEncrypted<MyFace>('jads_my_face_v1');
      try {
        const snap = await getDoc(doc(db, 'tenants', claims.tenantId!, 'faceTemplates', claims.employeeId!));
        if (snap.exists()) {
          t = { embedding: snap.data().embedding, modelVersion: snap.data().modelVersion };
          await saveEncrypted('jads_my_face_v1', t);
        }
      } catch {
        /* offline: usa o modelo salvo no aparelho */
      }
      setTemplate(t ?? null);
    })();
  }, [claims.tenantId, claims.employeeId]);

  async function onResult(r: FaceCaptureResult) {
    if (!template || !employee || !tenant) return;
    const score = cosine(r.embedding, template.embedding);
    if (score < tenant.settings.faceMatchThreshold) {
      setError('O rosto não confere com o cadastro. Tente novamente com boa iluminação ou use outra forma de marcação.');
      return;
    }
    const location = await getPunchLocation(6000);
    setResult(
      await registerPunch({
        employeeId: employee.id,
        employeeName: employee.name,
        method: 'app_face',
        location,
        face: { score: Math.round(score * 1000) / 1000, liveness: r.liveness, modelVersion: FACE_MODEL_VERSION },
      }),
    );
  }

  return (
    <Screen>
      <Title>Ponto com reconhecimento facial</Title>
      {result ? (
        <>
          <ResultCard result={result} />
          <Button title="Concluir" onPress={() => router.back()} />
        </>
      ) : template === undefined ? (
        <Muted>Carregando…</Muted>
      ) : template === null ? (
        <>
          <Muted>Você ainda não cadastrou o reconhecimento facial neste aparelho.</Muted>
          <Button title="Cadastrar agora" onPress={() => router.replace('/face-enroll')} />
        </>
      ) : (
        <>
          {error ? <Muted>{error}</Muted> : null}
          <FaceCapture mode="verify" onResult={onResult} onCancel={() => router.back()} />
        </>
      )}
    </Screen>
  );
}
