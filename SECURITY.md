# Security

## Reporting a problem

Open a private security advisory on this repository (Security → Report a vulnerability). Please do not open a
public issue for anything that could expose a key, an account, or someone's conversations.

Include what you did, what happened, and the smallest reproduction you have. This is a small project, so expect a
first reply rather than a fix timeline.

## How credentials are handled

- **Kaggle.** The API token is entered by the person, kept in the device's encrypted storage (SecureStore; memory
  only on the web), and sent with the single request that needs it. It is never written to the database, never
  logged, and never returned by an operation.
- **Chat provider.** Same rule: the key stays on the device and is handed to one streaming request at a time.
- **Account.** Sign-in is optional. Conversations are device-first and mirror to the account only when signed in;
  signing out removes them from the device.
- **No secrets in the repository.** `.env` holds a Supabase publishable key, which is safe in a client. Anything
  else belongs in the host's secret store.

## Where the trust boundary sits

The phone talks to the backend through zod-declared operations under `src/routes/api/public/` and the generated
client in `expo/lib/api.gen.ts`. The backend decides what the connected account may touch; the app never talks to
Kaggle directly, and a Kaggle key never travels in a URL.
