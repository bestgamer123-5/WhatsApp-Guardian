# Security Policy

## Reporting a vulnerability

Do not disclose vulnerabilities, API keys, WhatsApp session files, QR codes, or private group data in public issues. Contact the repository maintainers privately with a concise description, affected version, impact, and reproduction details that do not expose real member data.

## Deployment guidance

- Keep `WEB_USER`, `WEB_PASSWORD`, Gemini keys, and WhatsApp auth files private.
- Use persistent storage for `data/` and `auth_info/` and restrict filesystem access.
- Do not expose the dashboard or QR pairing endpoint publicly without authentication and HTTPS.
- Use a dedicated WhatsApp account and test moderation changes in a small group.
- Review AI moderation decisions; keep automated removal disabled until thresholds have been validated.
- Do not store sticker or image content in logs.
