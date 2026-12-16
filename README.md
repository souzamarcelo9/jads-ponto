# JADS Ponto — MVP

Controle de ponto eletrônico **multiempresa (SaaS white-label)** com app React Native (Expo), painel web do RH e backend Firebase.

| Módulo | Pasta | Tecnologia |
|---|---|---|
| App do colaborador + modo quiosque | `mobile/` | Expo SDK 58, React Native 0.88, Expo Router, Firebase JS SDK |
| Painel do RH + área da plataforma | `admin-web/` | Vite + React 19 (deploy no Firebase Hosting) |
| Backend | `firebase/` | Cloud Functions v2 (Node 22, `southamerica-east1`), Firestore, Auth, Storage |
| Regras de negócio comuns | `shared/` | TypeScript puro — usado pelos três acima (e testado) |

## O que já funciona

**Formas de registro** (equivalentes às do Pontomais):

- **Registro simples**: horário + geolocalização, com cerca virtual opcional por local.
- **Ponto offline**: toda marcação vai primeiro para uma fila **cifrada** (AES-256-GCM) no aparelho e sincroniza sozinha quando a rede volta. O ID gerado no aparelho torna o reenvio idempotente (não duplica). O relógio é "ancorado" no servidor para detectar alteração manual de hora.
- **QR Code**: (a) QR do local impresso na parede, (b) QR **dinâmico** exibido no quiosque (muda a cada 30 s, não pode ser fotografado e reutilizado), (c) **crachá QR** do colaborador lido pelo quiosque.
- **Quiosque (PontoREP)**: um tablet para todos, com crachá QR ou rosto, **funcionando offline**.
- **Reconhecimento facial offline**: ML Kit (detecção) + MobileFaceNet/TFLite (embedding) **no aparelho**; prova de vida por movimento de cabeça. Só o vetor numérico é guardado, nunca a foto. 1:1 no celular do colaborador e 1:N no quiosque.
- **Ponto por WhatsApp**: o colaborador manda "ponto", compartilha a localização e recebe o comprovante (WhatsApp Business Cloud API).

**Gestão (painel do RH)**: visão do dia, marcações (com mapa e alertas antifraude), espelho de ponto (imprimir/PDF/CSV), **Relatório de Ocorrências** automático (marcação ímpar, ponto faltante, falta, batida durante férias, atraso, hora extra > 2h, intervalo < 1h, interjornada < 11h, marcações suspeitas), solicitações de ajuste (a marcação original nunca é alterada), escalas (semanal, 6x1, 12x36 diurno/noturno), feriados, férias/folgas, holerites (PDF com registro de visualização), checklist de admissão, locais + QR para impressão, quiosques, exportação do **AFD** (Portaria 671) e banco de horas em CSV, marca e módulos por empresa.

**App do colaborador**: bater ponto (GPS / QR / rosto), comprovante com NSR e hash, histórico com status de sincronização, espelho mensal com **assinatura eletrônica**, solicitações de ajuste e férias/folgas, crachá QR, holerites, privacidade (aviso LGPD, exportar meus dados, revogar biometria).

**Plataforma (você)**: cadastro de empresas clientes, trial, ativação/suspensão.

## Estrutura multiempresa (SaaS)

- Um único projeto Firebase atende todas as empresas. Cada empresa é um documento `tenants/{id}` com subcoleções; o isolamento é garantido pelas **claims** do token (`tenantId`, `role`) nas **regras do Firestore/Storage** e nas Functions.
- Login do colaborador: **código da empresa + CPF + senha** (o e-mail técnico `cpf.empresa@login.jadsponto.app` fica invisível).
- Marca por empresa (nome, cores, logo) carregada após o login — ou um **build exclusivo** por cliente (`BRAND=acme`), com ícone/nome próprios na loja. Veja `docs/WHITE_LABEL.md`.

## Como rodar (passo a passo)

### 1. Firebase
1. Crie o projeto no console do Firebase (plano **Blaze**, necessário para Functions). Crie Firestore e Storage na região **southamerica-east1 (São Paulo)**.
2. Ative **Authentication → E-mail/senha**.
3. Na conta de serviço das Functions (`<projeto>@appspot.gserviceaccount.com` ou a conta padrão do Compute), conceda **Service Account Token Creator** (necessário para ativar quiosques).
4. ```bash
   npm i -g firebase-tools
   cd firebase && cp .firebaserc.example .firebaserc   # ajuste o ID do projeto
   cd functions && npm install && cp .env.example .env && cd ..
   firebase deploy --only firestore,storage,functions
   ```
5. Promova você a administrador da plataforma:
   ```bash
   cd firebase/functions
   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/set-super-admin.mjs voce@jads.com.br SenhaForte123
   ```

### 2. Painel do RH
```bash
cd admin-web && npm install && cp .env.example .env   # preencha com o app Web do Firebase
npm run dev                                          # http://localhost:5173
npm run build                      # gera em firebase/hosting
cd ../firebase && firebase deploy --only hosting
```
Entre como administrador da plataforma → **Empresas clientes → Nova empresa**. Depois entre com o código da empresa + CPF do admin para configurar locais, escalas e colaboradores.

### 3. App
```bash
cd mobile && npm install && cp .env.example .env     # mesmos valores do app Web
npx expo start                                       # GPS, QR, offline e quiosque funcionam no Expo Go
```
O **reconhecimento facial** usa módulos nativos: gere um *development build* (`npx expo run:android` ou `eas build --profile development`) e publique o modelo:
```bash
bash mobile/scripts/download-face-model.sh && (cd firebase && firebase deploy --only hosting)
```

### 4. WhatsApp (opcional)
Crie um app na Meta for Developers com WhatsApp Business Cloud API, defina os segredos (`firebase functions:secrets:set WHATSAPP_TOKEN` / `WHATSAPP_APP_SECRET` / `WHATSAPP_VERIFY_TOKEN`), o `WHATSAPP_PHONE_NUMBER_ID` no `.env` e aponte o webhook para a URL da função `whatsappWebhook`. Cadastre o celular do colaborador e habilite o módulo em Configurações.

## Testes e verificação
```bash
cd firebase/functions && npm test          # 21 testes: AFD (leiaute, CRC-16, hash encadeado), QR, cerca, antifraude, ocorrências
npm run typecheck                          # também em mobile/ (npx tsc --noEmit) e admin-web/ (npm run typecheck)
```

## Antes de vender — leia
- `docs/PORTARIA_671.md` — o que falta para ser um **REP-P** formal (registro no INPI, atestado técnico, assinaturas ICP-Brasil).
- `docs/LGPD.md` — papéis (controlador × operador), biometria, retenção, contrato de operador e incidentes.
- `docs/ROADMAP.md` — próximos passos sugeridos.
