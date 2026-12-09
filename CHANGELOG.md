# 📋 Changelog — `discord-family-bot-br`

Histórico consolidado de todas as funcionalidades, comandos, integrações, endpoints e melhorias de segurança adicionados ao projeto até o momento.

---

## 🔒 Segurança, Hardening HTTP, Cloudflare e Custos (`2026-12-08` — `2026-12-09`)

- **Hardening do Servidor HTTP** ([`src/server/index.ts`](src/server/index.ts), [`src/config/index.ts`](src/config/index.ts), [`src/index.ts`](src/index.ts)):
  - **Modo *fail-closed* em produção (`NODE_ENV=production`):** `POST /api/interactions` exige `DISCORD_PUBLIC_KEY` (retorna `HTTP 503` se ausente) e exige `req.rawBody` para validação Ed25519 (removido fallback de serialização).
  - **Autenticação *timing-safe* nas rotas internas e cron:** `requireAdminApiAuth` e `requireCronAuth` exigem `Authorization: Bearer` validado com `crypto.timingSafeEqual` em `/api/commands/*`, `/api/channels/*`, `/api/compras/*` e `/api/cron/:job`, usando `API_SECRET` ou fallback para `CRON_SECRET` (`HTTP 503` se ausente em produção).
  - **Limite de payload JSON:** `express.json({ limit: "100kb" })` retorna `HTTP 413` acima de 100 KB.
  - **Proxy restrito:** `app.set("trust proxy", "loopback")` para aceitar cabeçalhos de proxy apenas do túnel local (`cloudflared`).
  - **Diagnóstico de boot e testes:** Avisos de inicialização em produção caso faltem chaves de segurança e nova suíte de testes em [`src/server/index.test.ts`](src/server/index.test.ts).
- **Proteção na Borda (Cloudflare Free) e Documentação:**
  - DNS `CNAME` *proxied* (`bot.alberttocastro.dev`) apontando para o Cloudflare Tunnel.
  - WAF Customizado com lista branca estrita de rotas e cabeçalhos (`x-signature-ed25519`/`x-signature-timestamp` ou `Authorization: Bearer`).
  - Rate Limiting de **20 requisições a cada 10 segundos por IP** na borda.
  - Criado [`docs/SECURITY_HARDENING.md`](docs/SECURITY_HARDENING.md) e atualizado [`docs/INFRASTRUCTURE.md`](docs/INFRASTRUCTURE.md) com análise real de custos (GCP Always Free `e2-micro` + Cloudflare Free).

---

## 🩺 Módulo Saúde (`/saude`)

- **Slash Command `/saude`** ([`src/commands/saudeCommand.ts`](src/commands/saudeCommand.ts)):
  - Gestão de documentos, consultas e lembretes de saúde da família.
  - Integração com **Google Drive** ([`src/services/saude/saudeDriveService.ts`](src/services/saude/saudeDriveService.ts)) com limite de tamanho de download.
  - Integração com **Google Calendar** ([`src/services/googleCalendarService.ts`](src/services/googleCalendarService.ts)) e **Google Sheets** ([`src/services/saude/saudeRepository.ts`](src/services/saude/saudeRepository.ts)).
  - Correção de fuso horário (`-03:00`) em `parseHealthDate`.
- **Cron:** Endpoint `POST /api/cron/saude-lembretes` para avaliação de lembretes futuros.

---

## ⚡💧 Módulo Consumo (`/consumo`)

- **Slash Command `/consumo`** ([`src/commands/consumoCommand.ts`](src/commands/consumoCommand.ts)):
  - Registro e acompanhamento de medições de energia elétrica (luz) e água.
  - Cálculo de média diária e alertas automáticos de anomalia de consumo ([`src/services/consumo/consumoService.ts`](src/services/consumo/consumoService.ts)).
  - Persistência em Google Sheets ([`src/services/consumo/consumoRepository.ts`](src/services/consumo/consumoRepository.ts)).
- **Refatoração:** Extração de [`src/services/googleSheetsHelper.ts`](src/services/googleSheetsHelper.ts) compartilhado entre os módulos de Consumo, Carro e Vaga.

---

## 🚗 Módulo Carro & Mobilidade (`/carro`, `/vaga`, `/calibragem`)

- **Slash Command `/carro`** ([`src/commands/carroCommand.ts`](src/commands/carroCommand.ts)):
  - Subcomandos para abastecimento (cálculo de consumo km/L), registro de manutenção, custo por km rodado e controle de revisões preventivas ([`src/services/carro/carroService.ts`](src/services/carro/carroService.ts) e [`carroRepository.ts`](src/services/carro/carroRepository.ts)).
  - Endpoint Cron `POST /api/cron/carro-manutencao` para alertas preventivos.
  - Leitura do Google Sheets com `UNFORMATTED_VALUE` e `parsePtBrNumber`.
- **Slash Command `/vaga`** ([`src/commands/vagaCommand.ts`](src/commands/vagaCommand.ts)):
  - Registro do local/número da vaga de estacionamento com suporte a anexo de foto (resolvido via `data.resolved.attachments` em `/api/interactions`) e persistência no Google Sheets ([`src/services/vaga/vagaRepository.ts`](src/services/vaga/vagaRepository.ts)).
- **Slash Command `/calibragem`** ([`src/commands/calibragemCommand.ts`](src/commands/calibragemCommand.ts)):
  - Consulta rápida da tabela de calibragem (PSI) normal e carregado, configurável pelas variáveis `CARRO_MODELO` e `CARRO_PSI_*` no `.env`.

---

## 🧾 Módulo Notas Fiscais / SEFAZ (`/nfce`, `/testar-nota`)

- **Parser SEFAZ / NFC-e** ([`src/services/sefazParser.ts`](src/services/sefazParser.ts)):
  - Scraping e extração de itens, valores, estabelecimento e data a partir de links NFC-e.
  - Consolidação de itens duplicados escaneados separadamente no caixa.
  - Sanitização de HTML, detecção de páginas com CAPTCHA, validação de domínios SEFAZ contra SSRF e respeito aos limites de campos de embeds do Discord.
- **Comandos e Handler:** `/nfce` ([`src/commands/nfceCommand.ts`](src/commands/nfceCommand.ts)), `/testar-nota` (*dry-run*) e [`NotasFiscaisHandler`](src/handlers/domain/notasFiscaisHandler.ts).
- **Integração Google Drive & Sheets** ([`src/services/googleDriveService.ts`](src/services/googleDriveService.ts)):
  - Criação automática da aba `Notas Fiscais` no Sheets com cache `sheetEnsured` e salvamento do comprovante em Markdown no Google Drive.

---

## 🛒 Módulo Lista de Compras (`/compras` & API REST)

- **Slash Command `/compras`** ([`src/commands/comprasCommand.ts`](src/commands/comprasCommand.ts)):
  - Gerenciamento de *Stage* (itens pendentes) e *Lista Ativa* de compras.
- **Interações Tipo 3 no Discord (Buttons e Select Menus em `/api/interactions`):**
  - `shopping_create_all`, `shopping_stage_clear`, `shopping_check_item`, `shopping_finish_menu`, `shopping_finish_keep`, `shopping_finish_new`, `shopping_finish_stage` e `shopping_refresh_list`.
- **Domínio, Handler e REST:**
  - [`ComprasHandler`](src/handlers/domain/comprasHandler.ts), [`ComprasService`](src/services/compras/comprasService.ts) e repositórios ([`comprasRepository.ts`](src/services/compras/comprasRepository.ts) e [`googleSheetsComprasRepository.ts`](src/services/compras/googleSheetsComprasRepository.ts)).
  - Endpoints REST em `/api/compras/*` (`stage`, `lists`, `active/check`, `active/finish`).

---

## ⚙️ Arquitetura Base, HTTP-First & Infraestrutura

- **Arquitetura 100% HTTP / Zero Socket:**
  - Servidor Express ([`src/server/index.ts`](src/server/index.ts)) com `helmet`, `cors` e probes `/healthz`, `/live` e `/ready`.
  - Webhook oficial `POST /api/interactions` com validação criptográfica Ed25519 ([`src/server/discordSecurity.ts`](src/server/discordSecurity.ts)) e respostas diferidas (`Type 5 DEFERRED` + edição via [`DiscordWebhookService`](src/services/discordWebhookService.ts)) para evitar timeout de 3s do Discord.
  - Endpoints de execução e simulação: `POST /api/commands/:name`, `POST /api/channels/messages` e `POST /api/cron/:job`.
- **Comandos Base e Roteamento:**
  - `/ping` e `/status` ([`src/commands/index.ts`](src/commands/index.ts)) e script de registro de Slash Commands ([`src/scripts/deployCommands.ts`](src/scripts/deployCommands.ts)).
  - [`MessageRouter`](src/routing/router.ts) desacoplado com isolamento de falhas e handlers iniciais ([`GeneralHelperHandler`](src/handlers/domain/generalHelperHandler.ts) e [`FinanceiroHandler`](src/handlers/domain/financeiroHandler.ts)).
- **Tooling & Deploy:**
  - Validação tipada de ambiente com Zod ([`src/config/index.ts`](src/config/index.ts)).
  - Build rápido com `esbuild` (`dist/index.js`), scripts de PM2 (`deploy:prod`, `pm2:*`), `Dockerfile` multi-stage, workflow de deploy via GitHub Actions e suíte de testes Vitest + Supertest.
