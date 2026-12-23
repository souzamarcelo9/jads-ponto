#!/usr/bin/env bash
# Baixa o modelo MobileFaceNet (.tflite, entrada 112x112x3) e o coloca no painel web,
# que o publica em https://<projeto>.web.app/models/mobilefacenet.tflite.
# O app baixa o modelo dessa URL na primeira vez que o reconhecimento facial é usado.
#
# Uso:
#   bash scripts/download-face-model.sh                 # usa a URL padrão abaixo
#   FACE_MODEL_SOURCE=https://.../modelo.tflite bash scripts/download-face-model.sh
#
# ⚠️ LICENÇA: verifique a licença do repositório de origem antes do uso comercial.
# Alternativas: treinar/converter seu próprio MobileFaceNet (ex.: a partir de InsightFace,
# observando as licenças dos pesos) ou contratar um SDK comercial de biometria.
set -euo pipefail
SOURCE="${FACE_MODEL_SOURCE:-https://github.com/syaringan357/Android-MobileFaceNet-MTCNN-FaceAntiSpoofing/raw/master/app/src/main/assets/MobileFaceNet.tflite}"
DEST_DIR="$(cd "$(dirname "$0")/../.." && pwd)/admin-web/public/models"
mkdir -p "$DEST_DIR"
echo "Baixando modelo de: $SOURCE"
curl -fL "$SOURCE" -o "$DEST_DIR/mobilefacenet.tflite"
SIZE=$(wc -c < "$DEST_DIR/mobilefacenet.tflite")
if [ "$SIZE" -lt 1000000 ]; then
  echo "Arquivo muito pequeno ($SIZE bytes) — a URL provavelmente está errada." >&2
  exit 1
fi
echo "✔ Modelo salvo em $DEST_DIR/mobilefacenet.tflite ($SIZE bytes)"
echo "  Publique com: cd firebase && firebase deploy --only hosting"
