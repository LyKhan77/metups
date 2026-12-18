# Security

Metups 1.x is built for a single team on a **private network** and is not hardened for exposure to the public internet (see the README, "Status and known limits"). Do not publish it directly to the internet.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private advisory form (Security → Report a vulnerability) on <https://github.com/LyKhan77/metups>, or message [@kahn_ly on X](https://x.com/kahn_ly) to arrange a private channel. Include the version, how to reproduce, and the impact you see.

## What is hardened, and what is not

- Every API route except `/api/health` and `/api/auth/login` needs a session; state-changing requests need a CSRF token; meetings, action items, speaker clusters and chat sessions are checked per object, and other people's objects answer "not found".
- The reverse proxy sends HSTS, a strict CSP (no framing, no foreign origins), `nosniff`, and a Permissions-Policy that limits the microphone to the app's own origin; it caps request bodies per route. The `api`, `worker`, `web` and `proxy` containers run with all Linux capabilities dropped and `no-new-privileges`.
- Not covered by design: admins can read every meeting, there is no audit log or two-step sign-in, the login limiter counts per email in one process, and the app is meant for a private network or behind a VPN. Setup advice is in [docs/DEPLOY.md](docs/DEPLOY.md), section "Keamanan".
- Out of scope for reports: findings that need an already-signed-in admin to attack their own server, denial of service by someone who can already reach the machine's ports, and missing hardening that the points above already name as accepted.

## Things worth knowing

- Voice prints are biometric data. They are stored only on your server, only with consent, and can be deleted by the user at any time.
- API keys saved in Settings are encrypted with `SECRET_KEY`; changing `SECRET_KEY` makes saved keys unreadable. A saved key is only ever sent to the host it was saved for.
- Admins can read every meeting. There is no audit log and no viewer role yet.
