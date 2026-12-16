# LGPD — como o JADS Ponto trata dados pessoais

> Material de apoio técnico. Revise com advogado/DPO antes de usar como documento oficial.

## Papéis
- **Empresa cliente (empregador)**: *controladora* dos dados dos colaboradores.
- **JADS (você)**: *operadora* — trata dados em nome do cliente. Assine com cada cliente um **contrato/aditivo de tratamento de dados (DPA)** com finalidade, instruções, suboperadores, segurança, incidentes e devolução/eliminação ao fim do contrato.
- **Suboperadores**: Google Cloud/Firebase (hospedagem, região São Paulo); Meta (somente se o ponto por WhatsApp estiver habilitado). Liste-os na Política de Privacidade.

## Bases legais sugeridas
| Dado | Finalidade | Base legal (LGPD) |
|---|---|---|
| Nome, CPF, horários | Controle de jornada | Art. 7º, II — obrigação legal (CLT art. 74; Portaria 671) |
| Localização no momento da marcação | Comprovar local da prestação / antifraude | Art. 7º, II e IX (legítimo interesse) — com aviso claro; **não** há rastreamento contínuo |
| Biometria facial | Confirmar identidade na marcação | Dado **sensível** (art. 5º, II; art. 11). O app usa **consentimento específico e destacado** (art. 11, I), opcional, revogável, com alternativa (GPS/QR) |
| Holerites, documentos de admissão | Obrigações trabalhistas | Art. 7º, II e V |

## Medidas técnicas implementadas
- **Minimização**: foto do rosto nunca sai do aparelho; guarda-se apenas o vetor numérico (embedding). CPF mascarado nas telas.
- **Criptografia**: dados locais cifrados com AES-256-GCM (chave no Keychain/Keystore); trânsito HTTPS; repouso cifrado pelo Google Cloud.
- **Isolamento por empresa** via claims + regras de segurança; segredos (QR) em coleção inacessível ao cliente.
- **Trilha de auditoria** (`auditLog`, `consentLog`, `punchRejections`).
- **Direitos do titular** no app: aviso de privacidade, exportação dos dados (art. 18, II e V), revogação da biometria (art. 18, IX).
- **Eliminação**: ao desligar o colaborador, a biometria é apagada imediatamente, o acesso bloqueado e o vínculo do WhatsApp removido.
- Localização coletada **só no momento da marcação** (sem permissão de segundo plano).

## Retenção recomendada
- Registros de ponto, espelhos, AFD: **5 anos** (prescrição trabalhista quinquenal), observando até 2 anos após o fim do contrato.
- Biometria: até a revogação ou desligamento.
- Logs técnicos: 6 meses (Marco Civil, art. 15, para aplicações).
- Ao fim do contrato com o cliente: exportar e entregar os dados e eliminar o ambiente em até 30 dias (cláusula do DPA).

## Pendências recomendadas antes do lançamento
1. **Política de Privacidade** e **Termos de Uso** públicos (URL em `mobile/brands/*/brand.json`).
2. **RIPD** (Relatório de Impacto) — especialmente pelo uso de biometria.
3. **Encarregado (DPO)** da JADS e canal de contato.
4. **Plano de resposta a incidentes** (comunicação à ANPD e aos titulares em prazo razoável).
5. **App Check** no Firebase e rotação periódica de chaves.
6. Job de expurgo automático conforme a política de retenção.
