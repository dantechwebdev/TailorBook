# Provider adapter implementation guide

Create one server-only adapter per vendor/API. An adapter must implement `AIProviderAdapter` from `../contracts.js` and must read its credential from server environment variables or the hosting secret manager.

Adapter responsibilities:

- Accept one `StageRequest` and return a normalized `StageResult`.
- Use the supplied `model` value rather than hard-coding a model in the Expo app.
- Respect the stage, task and structured prior-stage results in `context`.
- Pass reference images only to providers/models that support the requested visual task.
- Apply a network timeout, bounded retries for transient errors, and provider-specific response validation.
- Never log API keys, bearer tokens, image base64, customer measurements, or raw provider request bodies.
- Convert vendor-specific responses into `text`, `imageData`, `mimeType` and safe metadata.

After implementing an adapter, register it once during server startup:

```ts
import { providerRegistry } from '../provider-registry.js';
import { YourProviderAdapter } from './your-provider.adapter.js';

providerRegistry.register(new YourProviderAdapter());
```

Then set the relevant `AI_STAGE_*_PROVIDER` and `AI_STAGE_*_MODEL` values in the server environment. The four stage provider identifiers can be the same or different, depending on the relay design and vendor capabilities.

Do not import these adapters into Expo. Do not add vendor SDKs or vendor credentials to the mobile package.
