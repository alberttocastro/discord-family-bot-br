# 🔒 Documentação de Blindagem HTTP da Aplicação (Hardening)

Este documento registra as alterações aplicadas ao código-fonte do **discord-family-bot-br** para garantir operação segura em produção (atrás do Cloudflare Tunnel na VM *Always Free* do GCP), evitando execução não autenticada de endpoints internos e consumo indevido de recursos.

---

## 📋 Resumo das Alterações por Arquivo

| Arquivo | O que foi alterado | Objetivo de Segurança |
| :--- | :--- | :--- |
| [src/config/index.ts](../src/config/index.ts) | Adicionada variável opcional `API_SECRET` no schema Zod (`envSchema`). | Permitir segredo dedicado para rotas REST internas (`/api/commands/*`, `/api/channels/*`, `/api/compras/*`), separado do `CRON_SECRET`. |
| [.env.example](../.env.example) | Documentado `API_SECRET` e o comportamento de fallback para `CRON_SECRET` em produção. | Padronizar a configuração de variáveis de ambiente de segurança. |
| [src/index.ts](../src/index.ts) | Adicionados avisos (*warnings*) no boot quando `NODE_ENV=production` e `DISCORD_PUBLIC_KEY` ou `CRON_SECRET`/`API_SECRET` estiverem ausentes. | Facilitar diagnóstico rápido nos logs do PM2/Cloud Run caso o ambiente suba sem chaves de segurança. |
| [src/server/index.ts](../src/server/index.ts) | Implementados *middlewares* de autenticação, modo *fail-closed*, comparação *timing-safe*, limite de payload e `trust proxy`. | Proteger todas as rotas `/api/*` em produção contra acesso não autorizado e payloads abusivos. |
| [src/server/index.test.ts](../src/server/index.test.ts) | Adicionada suíte `Blindagem de Segurança em Produção (Hardening)` com 4 testes automatizados. | Garantir regressão zero nas regras de bloqueio e autenticação. |
| [docs/INFRASTRUCTURE.md](INFRASTRUCTURE.md) | Atualizada tabela de rotas e seção de Camadas de Segurança (WAF, Rate Limit e tokens). | Manter a arquitetura de rede e aplicação alinhadas. |

---

## 🛡️ Comportamento Detalhado em Produção (`NODE_ENV=production`)

### 1. Webhook do Discord (`POST /api/interactions`)
- **Fail-closed sem chave pública:** Se `DISCORD_PUBLIC_KEY` não estiver definida, o endpoint responde **`503 Service Unavailable`** em vez de aceitar requisições sem verificação.
- **Exigência de `req.rawBody`:** Removido o fallback `Buffer.from(JSON.stringify(req.body))`; a validação Ed25519 exige o buffer bruto original capturado pelo `express.json({ verify })`, retornando **`401 Invalid request signature`** se ausente ou inválido.

### 2. Rotas Administrativas e de Domínio (`/api/commands/*`, `/api/channels/*`, `/api/compras/*`)
- Protegidas pelo middleware `requireAdminApiAuth`:
  - Em `production`, exige cabeçalho `Authorization: Bearer <token>`, usando `API_SECRET` (ou `CRON_SECRET` como fallback).
  - Se nenhum dos dois segredos estiver configurado em produção, responde **`503 Service Unavailable`** (*fail-closed*).
  - Se o token estiver ausente ou incorreto, responde **`401 Unauthorized`**.
  - Em `development` e `test`, caso `API_SECRET` não esteja definido, o acesso local permanece liberado para facilitar testes automatizados e desenvolvimento.

### 3. Rotas de Agendamento (`POST /api/cron/:job`)
- Protegidas pelo middleware `requireCronAuth`:
  - Aceita `CRON_SECRET` (ou `API_SECRET` como fallback).
  - Em `production`, se nenhum segredo estiver configurado, responde **`503 Service Unavailable`** (*fail-closed*).

### 4. Comparação *Timing-Safe*, Limite de Payload e Proxy
- **`isValidBearerToken()`:** Compara tokens usando `timingSafeEqual` (`node:crypto`) após checagem de tamanho de buffer, evitando ataques de *timing*.
- **Limite de JSON (`100kb`):** `express.json({ limit: "100kb" })` rejeita corpos maiores com **`413 Payload Too Large`**, protegendo memória e CPU da instância `e2-micro`.
- **`trust proxy` restrito:** Configurado `app.set("trust proxy", "loopback")` para aceitar cabeçalhos de proxy apenas do túnel local (`cloudflared` em `localhost`).

---

## ✅ Cobertura de Testes Adicionada

Os seguintes cenários foram adicionados em [src/server/index.test.ts](../src/server/index.test.ts) e validados com `npm run typecheck`, `npm test` (129 testes passando) e `npm run build`:

1. Bloqueio de `POST /api/interactions` com HTTP `503` em produção sem `DISCORD_PUBLIC_KEY`.
2. Exigência de `Authorization: Bearer` (`401` sem token, `200` com token válido) em `/api/commands/*`, `/api/channels/*` e `/api/compras/*` em produção.
3. Resposta *fail-closed* (`503`) em `/api/cron/:job` e `/api/commands/:name` em produção sem segredo configurado.
4. Rejeição de payload JSON acima de `100kb` com HTTP `413`.
