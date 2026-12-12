# TailorBook AI Gateway

This is a separate Node.js service. It is not bundled into Expo and is the only place provider credentials may be stored.

## Security boundary

- Expo sends a short-lived user access token to this service.
- The gateway verifies the token against the configured identity provider JWKS, issuer and audience.
- Provider API keys remain server-side environment secrets.
- Requests are schema-validated, size-limited, rate-limited and assigned request IDs.
- Authorization headers and uploaded image payloads are redacted from request logs.
- CORS is an additional browser control, not an authentication mechanism.

## Relay stages

The relay has four configurable stages: vision, reasoning, design and review. Each stage is assigned a provider adapter and model through server environment variables. Adapters implement `AIProviderAdapter` and are registered in `src/ai/provider-registry.ts`.

No live provider adapters or credentials are included yet. Until adapters and stage settings are configured, the gateway deliberately returns `AI_RELAY_NOT_CONFIGURED`; it does not silently pretend a mock response is a real AI result.

## Local setup

1. Use Node.js 20 or newer.
2. Copy `.env.example` to `.env` and configure the identity provider's JWKS URL, issuer and audience.
3. Install dependencies with `npm install`.
4. Run `npm run dev`.
5. Deploy this service behind HTTPS. Set strict CORS origins and production rate limits.

Do not commit `.env`, provider keys, user tokens, or real customer images. Add production secrets through the hosting provider's secret manager.

## API

- `GET /health`: liveness only; exposes no configuration.
- `POST /v1/ai/relay`: authenticated four-stage relay. Accepts `task`, `prompt`, optional structured `context`, and up to four JPEG/PNG/WebP references.

The identity provider must issue JWT access tokens whose issuer and audience match the configured values. TailorBook's current local SQLite app does not yet have a completed sign-in flow; connect its future auth session to the mobile gateway token provider before enabling this endpoint for users.