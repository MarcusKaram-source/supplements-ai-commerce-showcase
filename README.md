# Supplements Commerce AI & Operations Engine (Showcase)

![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-Node.js-000000?logo=fastify&logoColor=white)
![Chatwoot](https://img.shields.io/badge/CRM-Chatwoot_v4-1F93FF)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16_%2B_Prisma-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7_%2B_BullMQ-DC382D?logo=redis&logoColor=white)
![React](https://img.shields.io/badge/Dashboard-React_%2B_Tailwind-61DAFB?logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

An end-to-end **AI Sales, FEFO Inventory, COD Return Rescue, and Real ROAS Automation** showcase built directly on top of **Chatwoot CRM** for MENA/Egypt sports supplements e-commerce brands.

This repository demonstrates the live **Phase 1 Interactive Demo** running against a real local Chatwoot instance with an embedded sidebar Dashboard App, deterministic PostgreSQL pricing/expiry logic, and Egyptian Arabic customer flows.

---

## Live Demo Preview

![Supplements Commerce AI Demo Highlights](docs/media/demo-highlights.gif)

Watch the full edited **98-second 1080p walkthrough** (voice-note sale, J&T COD rescue, Day-58 refill + FEFO clearance, and Google Ads Real ROAS):

- **[Open GitHub Release `v1.0.0-showcase` (Full Video & Assets)](https://github.com/MarcusKaram-source/supplements-ai-commerce-showcase/releases/tag/v1.0.0-showcase)**
- **[Download Master 1080p MP4 (`supplements_demo_master_1080p.mp4`)](https://github.com/MarcusKaram-source/supplements-ai-commerce-showcase/releases/download/v1.0.0-showcase/supplements_demo_master_1080p.mp4)** (22 MB, H.264 High Profile, 1920x1080, 30fps)
- **[Download Mobile / WhatsApp MP4 (`supplements_demo_whatsapp.mp4`)](https://github.com/MarcusKaram-source/supplements-ai-commerce-showcase/releases/download/v1.0.0-showcase/supplements_demo_whatsapp.mp4)** (8.2 MB, H.264 Main Profile, 1920x1080, faststart)

---

## Business Problem & Measurable Impact

Cash-on-Delivery (COD) supplement brands in Egypt and MENA lose margin across four predictable operational leaks. This system closes all four inside a single Chatwoot workspace:

| Revenue Leak | What Happens Today | Automated Workflow in This System | Demo Proof Point |
| :--- | :--- | :--- | :--- |
| **Voice-Note Drop-Off** | Shoppers send Egyptian Arabic voice notes asking for stacks; agents miss them or quote out-of-stock SKUs. | Transcribes audio into a private agent note, runs a deterministic DB query (`containsCaffeine: false`), and sends an accurate stack with checkout link. | Stim-Free Cutting Stack quoted from live stock: `4,830 EGP` |
| **COD Return Bleed (`J&T Express`)** | Unreachable delivery attempts turn into return-to-origin (RTO) shipping losses before support notices. | Catches failed-delivery webhooks, reopens the chat with `rescue-needed`, messages the customer immediately, reschedules J&T, and flips to `saved-return`. | `J&T Returns Rescued` ticks live `7 -> 8` |
| **One-Time Buyers & Near-Expiry Loss** | Tubs run out on day 60 without follow-up while near-expiry batches sit idle until write-off. | Triggers Day-58 Creatine refill outreach paired with FEFO clearance batches (`45 days left`, `20% OFF`) and free J&T shipping to raise AOV. | New order `EO-90158` (`1,830 EGP`), label flips to `auto-reordered` |
| **Broken Ad Optimization (`Google Ads`)** | Ad pixels fire on unconfirmed COD checkouts, teaching campaigns to chase buyers who refuse delivery. | Fires `Google Ads Offline Conversion` strictly when J&T reports `DELIVERED_CASH_COLLECTED` and a valid `gclid` exists. | `Auto-Refill Revenue` ticks live `18,400 -> 20,230 EGP` |

---

## Visual Walkthrough

| Workspace Overview (Chatwoot + Embedded Dashboard) | Scene 1: Egyptian Arabic Voice Note Sale |
| :---: | :---: |
| ![Workspace overview with live KPIs and custom attributes](docs/media/01-workspace.png) | ![Voice note transcription and deterministic cutting stack reply](docs/media/02-voice-sale.png) |
| Three-column Chatwoot workspace paired with live KPI bar, refill radar, shipping tracker, and FEFO alerts. | Incoming audio bubble transcribed to a yellow private note; prices pulled strictly from PostgreSQL inventory. |

| Scene 2: J&T Express COD Return Rescue | Scene 3: Day-58 Refill + FEFO + Real ROAS |
| :---: | :---: |
| ![J&T delivery rescue confirmed and KPI incremented](docs/media/03-jnt-rescue.png) | ![Google Ads offline conversion sent after cash collected](docs/media/04-refill-fefo-roas.png) |
| Webhook failure triggers proactive WhatsApp follow-up, swaps `rescue-needed` to `saved-return`, and ticks `7 -> 8`. | Proactive refill plus 20% near-expiry upsell converts; Real ROAS fires only on collected COD cash (`18,400 -> 20,230 EGP`). |

---

## System Architecture

```mermaid
flowchart LR
    CW["Chatwoot v4 CRM (WhatsApp API Inbox)"]
    DASH["Embedded Dashboard App (React + Tailwind + SSE)"]
    API["Fastify Orchestration Server (Routes + Webhooks + SSE Hub)"]
    DOM["Domain Services (FEFO, Refill, J&T, Google Ads, Demo Runner)"]
    PORTS["Ports & Adapters Layer (APP_MODE=demo vs production)"]
    DB["PostgreSQL 16 + Prisma (Orders, Batches, Customers, KPIs)"]
    REDIS["Redis 7 + BullMQ (Queues & Event State)"]

    CW -- "message_created / conversation_updated" --> API
    API -- "REST API (Notes, Labels, Replies)" --> CW
    CW -- "appContext postMessage" --> DASH
    DASH -- "GET state / SSE live KPI stream" --> API
    API --> DOM
    DOM --> PORTS
    DOM --> DB
    API --> REDIS
    PORTS -. "Demo Mode: DB-backed Mock Adapters" .-> DB
    PORTS -. "Prod Mode: OpenRouter, EasyOrders, J&T, Google Ads" .-> API
```

---

## Key Engineering Highlights

- **Hexagonal Ports & Adapters:** Domain services (`fefo.service.ts`, `refill.service.ts`, `jnt.service.ts`, `googleAds.service.ts`) depend only on TypeScript interfaces under `server/src/adapters/interfaces/`. The exact same routes, Prisma schema, and real Chatwoot adapter power both `APP_MODE=demo` and `APP_MODE=production`.
- **Zero-Hallucination Deterministic Tooling:** Prices, bundle totals, free-shipping thresholds, FEFO batch selection (`minSellableDays`, `clearanceWindowDays`), and Day-58 refill dates are computed strictly in TypeScript and PostgreSQL, never by an LLM.
- **Real-Time Embedded Dashboard App:** Built with React, Vite, and Tailwind CSS; receives conversation context from Chatwoot via `postMessage` (`appContext`) with origin validation (`VITE_CHATWOOT_BASE_URL`) and streams instant KPI/status updates over Server-Sent Events (SSE).
- **Fail-Closed Config & Safe Webhooks:** Environment validation refuses to boot `APP_MODE=production` with demo flags, mock overrides, or placeholder secrets. Webhook handlers enforce HMAC verification, loop prevention, and SSRF-safe URL validation (`server/src/utils/safeUrl.ts`).

---

## Quickstart (Run the Local Showcase Demo)

Prerequisites: **Docker Desktop**, **Node.js >= 20**, and **npm**. Full troubleshooting details live in [SETUP_PHASE1.md](SETUP_PHASE1.md).

```powershell
# 1. Copy environment template (keep APP_MODE=demo and DEMO_FALLBACK_MODE=true)
Copy-Item .env.example .env

# 2. Boot Chatwoot, Sidekiq, PostgreSQL, and Redis
docker compose up -d

# 3. Install dependencies, apply Prisma migrations, and generate client
npm install
npx prisma migrate deploy --schema=prisma/schema.prisma
npm run prisma:generate
```

Complete the one-time Chatwoot UI setup at `http://localhost:3000`:
1. Create an **API Inbox** named `WhatsApp Official` pointing to `http://host.docker.internal:4000/webhooks/chatwoot`.
2. Copy your profile **Access Token** into `.env` as `CHATWOOT_API_TOKEN`.
3. Register an Account Webhook (`message_created`, `conversation_updated`) to `http://host.docker.internal:4000/webhooks/chatwoot`.
4. Add a **Dashboard App** named `Live ROAS & FEFO Radar` pointing to `http://localhost:4001`.

Then seed the demo data, start both apps, and run the interactive CLI:

```powershell
# Seed PostgreSQL + Chatwoot (12 contacts, custom attributes, color labels, FEFO batches)
npm run seed

# Terminal 1: Fastify API + SSE hub (:4000)
npm run dev:server

# Terminal 2: Embedded React Dashboard App (:4001)
npm run dev:dashboard

# Terminal 3: Interactive 3-scene demo controller
npm run demo
```

Inside the demo CLI, press:
- **`[1]`** Voice-note intake, Arabic transcript private note, and deterministic stim-free stack reply.
- **`[2]`** J&T delivery failure webhook, auto-reopen, WhatsApp rescue, and KPI tick (`7 -> 8`).
- **`[3]`** Day-58 Creatine refill + 20% FEFO clearance upsell, COD collection, and Real ROAS flash (`18,400 -> 20,230 EGP`).
- **`[R]`** Reset all showcase conversations, labels, orders, and KPI counters cleanly to baseline.

---

## Repository Structure

```text
server/          Fastify API, hexagonal adapters, domain services, webhook handlers, SSE hub
dashboard-app/   React + Vite + Tailwind embedded Chatwoot sidebar dashboard
prisma/          PostgreSQL schema and SQL migrations (FEFO batches, orders, attribution, KPIs)
scripts/         Demo seed script, voice asset generator, and interactive CLI runner
docs/media/      Showcase preview GIF and walkthrough screenshots
```

---

## Production Edition Notice

This public repository showcases the **Phase 1 interactive demo architecture** using database-backed mock adapters for EasyOrders, J&T Express, Google Ads, LLM, and Voice transcription.

The full production suite (live LLM tool-calling with Redis/BullMQ message debouncing, live EasyOrders and J&T Express APIs, Meta WhatsApp 24-hour template handling, Google Ads OAuth offline conversion uploads, rate limiting, and VPS/Nginx/SSL hardening) is maintained privately for client deployments.
