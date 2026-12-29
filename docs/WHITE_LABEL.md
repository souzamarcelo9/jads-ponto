# White-label: duas formas de entregar a marca do cliente

## 1) App compartilhado "JADS Ponto" (padrão — zero custo por cliente)
Todos os clientes baixam o mesmo app. Após o login, nome, cores e logo vêm de `tenants/{id}.brand`, editáveis no painel em **Configurações**. O painel web também assume a marca.

## 2) App exclusivo na loja (plano premium)
1. Copie `mobile/brands/jads` para `mobile/brands/<cliente>` e edite `brand.json`: nome, `slug`, `scheme`, `iosBundleIdentifier`, `androidPackage`, cores, ícone e splash.
2. Defina `"lockedTenantSlug": "<codigo-da-empresa>"` (entre aspas) — o colaborador não precisa digitar o código da empresa.
   Para logo no login e ilustração de abertura, coloque `logo.png` e `intro.png` (PNG transparente) na pasta da marca
   e registre-os em `mobile/src/brand/assets.ts` (veja o exemplo `nucleo`). Ícones: `icon.png` (1024×1024, fundo branco),
   `adaptive-icon.png` e `splash-icon.png` (1024×1024, transparentes, com margem).
3. Teste com `BRAND=<marca> npx expo start -c` e adicione um perfil em `eas.json` (ex.: `production-nucleo` com `"env": { "BRAND": "nucleo" }`).
4. `eas build -p android --profile production-acme` e `eas submit`.

> Contas de loja: publique na sua conta de desenvolvedor (mais simples) ou na do cliente (exigência de algumas empresas). A Apple pode recusar apps "clonados" sem diferenciação na sua conta (diretriz 4.3) — para iOS, prefira publicar na conta do cliente ou usar o app compartilhado.

## Domínio do painel
Para um painel com domínio do cliente (ex.: `ponto.cliente.com.br`), adicione o domínio no Firebase Hosting. A marca é carregada pelo login do usuário, então o mesmo build atende todos os domínios.
