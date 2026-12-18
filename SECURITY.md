# Security

Metups 1.x is built for a single team on a **private network** and is not hardened for exposure to the public internet (see the README, "Status and known limits"). Do not publish it directly to the internet.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private advisory form (Security → Report a vulnerability) on <https://github.com/LyKhan77/metups>, or message [@kahn_ly on X](https://x.com/kahn_ly) to arrange a private channel. Include the version, how to reproduce, and the impact you see.

## Things worth knowing

- Voice prints are biometric data. They are stored only on your server, only with consent, and can be deleted by the user at any time.
- API keys saved in Settings are encrypted with `SECRET_KEY`; changing `SECRET_KEY` makes saved keys unreadable. A saved key is only ever sent to the host it was saved for.
- Admins can read every meeting. There is no audit log and no viewer role yet.
