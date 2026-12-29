# Phase 1 Local Setup Guide

Follow these steps to bring up Chatwoot, PostgreSQL, Redis, the Fastify automation server, the embedded Dashboard App, and the 3-scene interactive demo in under 10 minutes.

## 1. Environment File

Copy `.env.example` to `.env` in the repository root:

```powershell
Copy-Item .env.example .env
```

Keep `APP_MODE=demo` and `DEMO_FALLBACK_MODE=true` for Phase 1.

## 2. Start Docker Stack

Start Chatwoot (`:3000`), Sidekiq, Chatwoot PostgreSQL/Redis, App PostgreSQL (`:5433`), and App Redis (`:6380`):

```powershell
docker compose up -d
```

Check container status (wait until `chatwoot-rails`, `app-postgres`, and `app-redis` are healthy):

```powershell
docker compose ps
```

## 3. Install Dependencies, Apply Migrations & Generate Prisma Client

```powershell
npm install
npx prisma migrate deploy --schema=prisma/schema.prisma
npm run prisma:generate
```

## 4. Configure Local Chatwoot (One Time)

Open [http://localhost:3000](http://localhost:3000) and finish creating your first admin account.

### 4a. Create the API Inbox (`WhatsApp Official`)
1. Go to **Settings -> Inboxes -> Add Inbox -> API**.
2. Set **Channel Name** to `WhatsApp Official`.
3. Set **Webhook URL** to `http://host.docker.internal:4000/webhooks/chatwoot`.
4. Add yourself as an agent and finish setup.
5. Note the Account ID (`1` by default) and Inbox ID (`1` by default) from the URL.

### 4b. Copy Your `CHATWOOT_API_TOKEN`
1. Click your profile avatar (bottom left) -> **Profile Settings**.
2. Copy the **Access Token**.
3. Update `CHATWOOT_API_TOKEN`, `CHATWOOT_ACCOUNT_ID`, and `CHATWOOT_INBOX_ID` inside `.env`.

### 4c. Register the Account Webhook
1. Go to **Settings -> Integrations -> Webhooks -> Configure -> Add new webhook**.
2. Set **Webhook URL** to `http://host.docker.internal:4000/webhooks/chatwoot`.
3. Subscribe to **Message Created** (`message_created`) and **Conversation Updated** (`conversation_updated`).
4. Copy the webhook signing secret (if shown) or leave `CHATWOOT_WEBHOOK_SECRET=local_dev_webhook_secret` for local demo mode.

### 4d. Add the Embedded Dashboard App
1. Go to **Settings -> Integrations -> Dashboard Apps -> Configure -> Add a new dashboard app**.
2. Set **Name** to `Live ROAS & FEFO Radar`.
3. Set **URL** to `http://localhost:4001`.
4. Save. The sidebar panel appears inside every Chatwoot conversation.

## 5. Seed Demo Data

Ensure the Fastify server and Docker services are running, then seed PostgreSQL and Chatwoot (attributes, color labels, FEFO batches, KPI baseline, and 12 Egyptian contacts):

```powershell
npm run seed
```

## 6. Start the Services

Open two terminals (or run in background):

```powershell
# Terminal 1: Fastify API, webhooks, and SSE hub (:4000)
npm run dev:server

# Terminal 2: Embedded React Dashboard App (:4001)
npm run dev:dashboard
```

Verify health:

```powershell
Invoke-RestMethod http://localhost:4000/health
```

## 7. Run the Interactive 3-Scene Demo

```powershell
npm run demo
```

Keys inside the CLI:
- `[1]` Scene 1: Voice note intake, private note transcript, deterministic stim-free cutting stack reply.
- `[2]` Scene 2: J&T delivery failure rescue, label swap (`rescue-needed` -> `saved-return`), KPI increment (`7 -> 8`).
- `[3]` Scene 3: Day-58 Creatine refill + 20% FEFO clearance upsell, COD collected, Google Ads Real ROAS conversion flash (`18,400 -> 20,230 EGP`).
- `[R]` Reset demo state cleanly for another recording take.

## Troubleshooting
- **Chatwoot webhook cannot reach `:4000`:** Confirm Fastify binds on `0.0.0.0` / reachable host port and Docker Desktop `host.docker.internal` resolves.
- **Dashboard App shows empty state outside Chatwoot:** Append `?conversationId=<id>` to `http://localhost:4001`.
- **Database schema mismatch:** Run `docker compose up -d app-postgres` and `npx prisma migrate deploy --schema=prisma/schema.prisma`.
