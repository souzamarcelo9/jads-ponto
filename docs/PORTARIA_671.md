# Portaria MTP 671/2021 — situação do JADS Ponto

O JADS Ponto se enquadra como **REP-P** (Registrador Eletrônico de Ponto via Programa): software em nuvem com coletores (app, quiosque, WhatsApp, navegador).

> Não é consultoria jurídica. Valide com advogado trabalhista e com o leiaute oficial vigente publicado pelo Ministério do Trabalho e Emprego antes de comercializar como "conforme a Portaria 671".

## Já implementado

| Requisito | Onde |
|---|---|
| Marcações **imutáveis** (cliente não grava; só a Function) | `firestore.rules` (`punches: write false`), `fns/punches.ts` |
| **NSR** sequencial, sem lacunas, por empresa (marcações + eventos tipo 2 e 5) | `sequenceTenant()` em `fns/punches.ts` |
| Data/hora da marcação **e** da gravação, fuso, online/offline, identificador do coletor | `PunchRecord`, `core/afd.ts` |
| **Hash SHA-256 encadeado** do registro tipo 7 | `punchHash()` |
| Envio posterior das marcações offline assim que o coletor fica on-line | fila em `mobile/src/lib/queue.ts` |
| Relógio com horas, minutos e segundos no coletor | `LiveClock` (app e quiosque) |
| **AFD** com cabeçalho, tipos 2, 5 e 7, trailer, CRC-16 KERMIT, ISO-8859-1, CRLF | `core/afd.ts` + testes |
| Ajustes **sem alterar** o registro original (inclusão/desconsideração com autor) | `punchAdjustments`, `reviewAdjustment` |
| Comprovante com empregador, local, trabalhador, CPF, data/hora, NSR e hash | `mobile/src/app/receipt/[id].tsx` |
| Espelho de ponto e assinatura eletrônica do colaborador | `signTimesheet`, telas de espelho |

## Pendente para operar como REP-P formal

1. **Registro do programa no INPI** (Registro de Programa de Computador). O número entra no cabeçalho do AFD (`REP_INPI_NUMBER`).
2. **Atestado técnico e termo de responsabilidade** do desenvolvedor, entregue a cada empresa cliente.
3. **Assinaturas digitais ICP-Brasil** do desenvolvedor: **CAdES** (arquivo `.p7s`) para AFD/AEJ e **PAdES** para o comprovante em PDF. Exige certificado digital da sua empresa e um serviço de assinatura (ex.: biblioteca PKI em uma Function + certificado em KMS/Secret Manager).
4. **Comprovante em PDF assinado** disponível ao trabalhador (hoje o comprovante é exibido no app e compartilhável em texto).
5. **AEJ** (Arquivo Eletrônico de Jornada), gerado pelo programa de tratamento de ponto.
6. Rodar os arquivos no **validador oficial** e revisar os pontos marcados `VALIDAR` em `core/afd.ts` (versão do leiaute, caixa do hexadecimal do hash, texto da linha de assinatura, campos numéricos vazios).
7. Disponibilizar o AFD/AEJ à fiscalização dentro do prazo, com armazenamento redundante e de alta disponibilidade (Firestore multirregional ou backups agendados).

## Observações de produto
- A marcação por WhatsApp usa o horário do servidor da Meta e recusa localização com mais de 5 minutos. Locais "escolhidos" (com nome/endereço) são sinalizados como suspeitos.
- Antifraude: GPS falso (Android), fora da cerca, relógio alterado, sincronização tardia, QR fora da janela de tempo, rosto com baixa similaridade e marcações duplicadas viram **alertas** no Relatório de Ocorrências, nunca descarte silencioso.
