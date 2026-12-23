/**
 * Reconhecimento facial 100% no aparelho (funciona offline).
 *
 * Pipeline: foto (expo-camera) → detecção de rosto com Google ML Kit
 * (react-native-vision-camera-face-detector, modo imagem estática) → recorte 112×112
 * (expo-image-manipulator) → embedding com MobileFaceNet (react-native-fast-tflite)
 * → comparação por similaridade do cosseno.
 *
 * Nenhuma foto sai do aparelho nem é guardada: apenas o vetor numérico do cadastro.
 * Requer "development build" (não funciona no Expo Go) e o modelo .tflite publicado
 * (veja scripts/download-face-model.sh). Se algo faltar, `isFaceAvailable()` retorna false
 * e o app esconde as opções faciais.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as jpeg from 'jpeg-js';
import type { TfliteModel } from 'react-native-fast-tflite';
import type { Face, ImageFaceDetector } from 'react-native-vision-camera-face-detector';
import { FACE_MODEL_URL } from '../config';
import { l2normalize } from './math';

export const FACE_MODEL_VERSION = 'mobilefacenet-112-v1';
const INPUT_SIZE = 112;

let model: TfliteModel | null = null;
let detector: ImageFaceDetector | null = null;
let availability: Promise<boolean> | null = null;

function nativeModulesPresent(): boolean {
  try {
    require('react-native-fast-tflite');
    require('react-native-vision-camera-face-detector');
    return true;
  } catch {
    return false;
  }
}

async function ensureModelFile(): Promise<File> {
  const dir = new Directory(Paths.document, 'models');
  if (!dir.exists) dir.create({ intermediates: true });
  const file = new File(dir, `${FACE_MODEL_VERSION}.tflite`);
  if (!file.exists) await File.downloadFileAsync(FACE_MODEL_URL, file);
  return file;
}

/** Carrega detector e modelo (baixa o modelo na 1ª vez — depois funciona offline). */
export function isFaceAvailable(): Promise<boolean> {
  if (!availability) {
    availability = (async () => {
      if (!nativeModulesPresent()) return false;
      try {
        const { loadTensorflowModel } = require('react-native-fast-tflite') as typeof import('react-native-fast-tflite');
        const { createImageFaceDetector } = require('react-native-vision-camera-face-detector') as typeof import('react-native-vision-camera-face-detector');
        const file = await ensureModelFile();
        model = await loadTensorflowModel({ url: file.uri }, []);
        detector = createImageFaceDetector({ performanceMode: 'accurate', runClassifications: true, minFaceSize: 0.2 });
        return true;
      } catch (err) {
        console.warn('[face] indisponível', err);
        availability = null; // permite tentar de novo (ex.: sem internet no 1º download)
        return false;
      }
    })();
  }
  return availability;
}

export interface FaceShot {
  embedding: number[];
  yaw: number;
  eyesOpen: number | null;
}

export type FaceError = 'NO_FACE' | 'MULTIPLE_FACES' | 'FACE_TOO_SMALL' | 'NOT_READY';

async function normalizePhoto(uri: string): Promise<{ uri: string; width: number; height: number }> {
  // Aplica a orientação EXIF e reduz o tamanho (detecção mais rápida).
  const ref = await ImageManipulator.manipulate(uri).resize({ width: 720 }).renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

function decodeBase64(b64: string): Uint8Array {
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function embeddingFromCrop(photoUri: string, face: Face, imgW: number, imgH: number): Promise<number[]> {
  if (!model) throw new Error('NOT_READY');
  // Recorte quadrado com 15% de margem em volta do rosto.
  const { x, y, width, height } = face.bounds;
  const side = Math.min(Math.max(width, height) * 1.15, imgW, imgH);
  const cx = x + width / 2;
  const cy = y + height / 2;
  const originX = Math.max(0, Math.min(imgW - side, cx - side / 2));
  const originY = Math.max(0, Math.min(imgH - side, cy - side / 2));
  const ref = await ImageManipulator.manipulate(photoUri)
    .crop({ originX, originY, width: side, height: side })
    .resize({ width: INPUT_SIZE, height: INPUT_SIZE })
    .renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 1, base64: true });
  const raw = jpeg.decode(decodeBase64(saved.base64 ?? ''), { useTArray: true, formatAsRGBA: true });

  const input = model.inputs[0];
  const batch = Math.max(1, input.shape[0] ?? 1);
  const pixels = INPUT_SIZE * INPUT_SIZE;
  let buffer: ArrayBuffer;
  if (input.dataType === 'uint8') {
    const t = new Uint8Array(batch * pixels * 3);
    for (let i = 0; i < pixels; i++) {
      t[i * 3] = raw.data[i * 4];
      t[i * 3 + 1] = raw.data[i * 4 + 1];
      t[i * 3 + 2] = raw.data[i * 4 + 2];
    }
    buffer = t.buffer;
  } else {
    const t = new Float32Array(batch * pixels * 3);
    for (let i = 0; i < pixels; i++) {
      t[i * 3] = (raw.data[i * 4] - 127.5) / 128;
      t[i * 3 + 1] = (raw.data[i * 4 + 1] - 127.5) / 128;
      t[i * 3 + 2] = (raw.data[i * 4 + 2] - 127.5) / 128;
    }
    buffer = t.buffer;
  }
  const [out] = model.runSync([buffer]);
  const dims = model.outputs[0].shape[model.outputs[0].shape.length - 1] ?? 192;
  return l2normalize(new Float32Array(out).subarray(0, dims));
}

/** Analisa uma foto: exige exatamente um rosto grande o suficiente e gera o embedding. */
export async function analyzePhoto(photoUri: string): Promise<{ ok: true; shot: FaceShot } | { ok: false; error: FaceError }> {
  if (!(await isFaceAvailable()) || !detector) return { ok: false, error: 'NOT_READY' };
  const photo = await normalizePhoto(photoUri);
  const faces = detector.detectFaces(photo.uri);
  if (!faces.length) return { ok: false, error: 'NO_FACE' };
  const sorted = [...faces].sort((a, b) => b.bounds.width * b.bounds.height - a.bounds.width * a.bounds.height);
  const main = sorted[0];
  if (sorted.length > 1 && sorted[1].bounds.width > main.bounds.width * 0.6) return { ok: false, error: 'MULTIPLE_FACES' };
  if (main.bounds.width < photo.width * 0.25) return { ok: false, error: 'FACE_TOO_SMALL' };
  const embedding = await embeddingFromCrop(photo.uri, main, photo.width, photo.height);
  const eyes =
    main.leftEyeOpenProbability != null && main.rightEyeOpenProbability != null
      ? (main.leftEyeOpenProbability + main.rightEyeOpenProbability) / 2
      : null;
  // Liberamos o arquivo temporário normalizado.
  try {
    new File(photo.uri).delete();
  } catch {
    /* ignore */
  }
  return { ok: true, shot: { embedding, yaw: main.yawAngle, eyesOpen: eyes } };
}

export const FACE_ERROR_MESSAGE: Record<FaceError, string> = {
  NO_FACE: 'Nenhum rosto encontrado. Centralize o rosto e melhore a iluminação.',
  MULTIPLE_FACES: 'Mais de um rosto na imagem. Apenas uma pessoa por vez.',
  FACE_TOO_SMALL: 'Aproxime o rosto da câmera.',
  NOT_READY: 'Reconhecimento facial indisponível neste aparelho.',
};
