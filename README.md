# Aultrum Canvas

Canvas runs Aultrum's modules, **Gateway** (one conversation layer for every
channel, agent and person) and **Peak** (recognition and rewards), and streams
them into the platforms customers already use, starting with **Pleasant**.

- App and sign-in: `canvas.aultrum.co.uk`
- Marketing: `aultrum.co.uk/canvas`
- Aultrum ID and Aultrum Workspace live in their own repository,
  [`Addyx2/aultrum-id`](https://github.com/Addyx2/aultrum-id).
- Contract between Canvas, modules and platforms: [`docs/MODULE_CONTRACT.md`](docs/MODULE_CONTRACT.md)

## What's here

| Area | Path |
|---|---|
| Console: overview, Elements, connected systems, installations, events, developer guide | `app/(console)` |
| Platform API: modules, installations, events, embed tokens | `app/api/v1` |
| Module screens embedded in platforms | `app/embed/[module]` |
| Module manifests | `lib/modules.ts` |
| Embed tokens, webhook signatures, platform credentials | `lib/embed-token.ts`, `lib/webhook-signature.ts`, `lib/credentials.ts` |

## Run locally

```bash
cp .env.example .env        # set DATABASE_URL and AUTH_SECRET
npm install
npm run db:deploy
npm run db:seed             # admin@canvas.demo / canvas-demo-123
npm run dev -- -p 3200
```

`npm run check` runs typecheck, lint and tests.

## Deploy (Vercel)

1. Import this repository as a new Vercel project.
2. Storage → create a Postgres database for it. That sets `DATABASE_URL`, the
   only setting it needs: the signing secret is made on first start and kept
   in the database, and the address defaults to `https://canvas.aultrum.co.uk`.
3. Add the domain `canvas.aultrum.co.uk` to the project, and the CNAME record
   Vercel shows to your DNS.
4. Open the site and create your organisation. Sign-up stays open to anyone
   (set `ALLOW_SIGNUP=false` to make it invite-only).

### Gateway numbers and billing

- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`: Aultrum's Twilio account. Gateway
  buys each organisation a UK mobile number on it, under the account's approved
  UK mobile regulatory bundle (found automatically). The auth token checks that
  calls and texts really come from Twilio.
- `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`: recommended. A Twilio API key
  (Console → Account → API keys & tokens → Create API key, Standard); requests
  to Twilio use it instead of the auth token.
- Gateway spends from each organisation's Allowance in Aultrum ID (calls by the
  minute, texts, AI replies, the number monthly). Nothing is charged until
  Stripe is set up there.

### Claude

Gateway answers with Claude Sonnet 5.6 (`lib/gateway/claude.ts`):

- `AI_GATEWAY_API_KEY`: through Vercel's AI Gateway, the same key as Flowstate.
  Every request says that nothing may be kept or trained on, and that only
  companies based in the UK, US, France, Germany or the Netherlands may answer.
- `ANTHROPIC_API_KEY`: Anthropic direct. The backup when both are set; works
  alone too.

With neither, Gateway passes every message to the team. Name Vercel's AI
Gateway and the companies behind it in the privacy notice before adding its key.

### Gateway on the phone

Calls ring the office until an admin lets Gateway answer (Gateway's settings,
"Who answers the phone"): always, or only when the office doesn't. Twilio tells
the caller it's an AI, then connects them to OpenAI's GPT-Live, which does the
talking (`lib/gateway/live`). When something has to be looked up or passed on,
OpenAI asks Gateway, and Claude works it out with the same tools it uses for
texts and web chat. It never books anything. Every word is checked for danger:
the caller is told to call 999, and the team is alerted while they're still on
the line. If OpenAI doesn't pick up, the office rings; if nobody does, the
caller leaves a message. Every call is a conversation in the inbox.

To switch it on, give an OpenAI project access to GPT-Live over SIP, and add a
webhook in its settings for `live.transport.incoming` to
`https://canvas.aultrum.co.uk/api/webhooks/openai`. Then set:

- `OPENAI_API_KEY`, `OPENAI_PROJECT_ID`, `OPENAI_WEBHOOK_SECRET`, and
  Claude for the look-ups (below). Without all of these, calls ring the office.
- Optional: `OPENAI_LIVE_MODEL` (`gpt-live-1.2`), `OPENAI_LIVE_VOICE` (`marin`),
  `GATEWAY_CALLS_PER_DAY` (50 calls with Gateway for one organisation in a day).

Name OpenAI in the privacy notice before switching it on for anyone. A server
listens for the whole call and hands over to a fresh one before its five
minutes are up.

## Changing the database

Deploys run `scripts/db-deploy.mjs`: it applies the migrations in `prisma/migrations`, then checks the live database matches `prisma/schema.prisma` and stops the deploy if it doesn't. A database from before migrations is marked as at `0_baseline` once.

To change the schema: edit `prisma/schema.prisma`, run `npm run db:migrate -- --name what_changed` (creates the migration and applies it locally), and commit both. CI fails if the schema changes without a migration, or if a migration drops or rewrites data without a `-- destructive: reviewed` line in it.

## Signing in

People sign in with **Aultrum ID** or an Elements password (`lib/aultrum-id.ts`,
`lib/sign-in.ts`). Elements is Aultrum ID's client `aid_canvas` and proves it
with its own published key, so there's nothing to set up. The first time,
someone with an account confirms its password once to link the two: an email
address alone never opens an account. Invited people can join with either.
Resetting a password unlinks the Aultrum ID until its owner confirms again.
