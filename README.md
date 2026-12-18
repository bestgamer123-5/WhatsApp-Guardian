# WhatsApp Guardian

A self-hosted group moderation bot for WhatsApp, built with Node.js and Baileys.

## What it can and cannot do

WhatsApp does not expose a native per-member "mute for one hour" permission for groups. The `!mute` command here is therefore a **soft mute**: while active, the bot attempts to delete each new message from that member. The bot must be a group admin for message deletion to work. This does not stop the member from sending messages.

The bot also supports basic flood/repeat detection, optional link filtering, configurable blocked words, warnings, and admin commands. Keep a human admin in the group: automated moderation can make mistakes.

## Requirements

- Node.js 20+
- A separate WhatsApp account is strongly recommended for unofficial automation.
- Add that account to the group and promote it to group admin.
- Persistent disk storage for `auth_info/` and `data/`.

## Run locally on Windows

1. Install Node.js 20 LTS.
2. Download this repository and extract it.
3. Open PowerShell in the extracted folder.
4. Run:

```powershell
npm install
npm start
```

5. Scan the QR code from WhatsApp > Linked devices.
6. Keep the terminal running. Do not share the QR code or the `auth_info` folder.

## Commands

Commands are restricted to group admins. Mention the member in the same command.

- `!help`
- `!mute @member 30m` — soft-mute; supported units: s, m, h, d; maximum 7 days
- `!unmute @member` — clear the member's soft mute
- `!clear @member` — clear the member's soft mute, warning count, and recent spam/flood history
- `!warnings @member`
- `!userinfo @member`, `!stats`, `!clearwarnings @member`
- `!lock 30m` / `!unlock` — soft-lock non-admin messages; the bot deletes messages while active
- `!slowmode 10s` / `!slowmode off` — enforce or disable a per-member minimum interval (soft enforcement)
- `!case 123` and `!appeal` — view a case and explain the appeal route
- `!settings` — show the current group's configuration
- `!punishment 1 warn` or `!punishment 3 mute15m` — configure escalation at 1, 2, 3, or 5 warnings
- `!trust add|remove @member` — exempt trusted members from automated filters
- `!schedule on 22:00 07:00` / `!schedule off` — schedule protection in UTC
- `!backup` and `!restore` — save/restore this group's settings (reply to the backup text)
- `!adminperm @member command` / `!adminperm @member remove` — delegate one command to a moderator
- `!notify @admin` — send private alerts to a current group admin
- `!report daily|weekly|off` — send scheduled summaries to configured alert admins
- `!antispam on` or `!antispam off`
- `!links on` or `!links off`
- `!badword add WORD`
- `!badword remove WORD`
- `!logs`

The bot also records join/leave events and raises anti-raid alerts when a burst of joins is detected. Anti-raid alerts notify configured admins; the bot does not automatically punish new members. Warning expiry defaults to 30 days and can be changed in the dashboard. The dashboard exposes per-group anti-raid, slowmode, and warning-expiry settings, along with recent cases and activity.

**Important:** WhatsApp does not provide a native group-wide timed lock or per-member slowmode through this integration. These are soft controls enforced by deleting non-admin messages, so they require the bot to remain a group admin. Scheduled protection uses UTC. Automatic reports are sent only after at least one admin is configured with `!notify @admin`.

## Private web dashboard

The bot serves the pairing page at `/` and the moderation dashboard at `/dashboard` on the same private, password-protected web server.

Set these environment variables in your hosting panel:

- `WEB_USER`: dashboard login username.
- `WEB_PASSWORD`: a long, unique password.
- `SERVER_PORT`: the port assigned by your host (the existing deployment currently reports `6265`).

Open your server's public URL followed by `/dashboard`, then sign in with the credentials above. The dashboard can show connected groups, change per-group protection settings, edit blocked words, clear warnings, clear soft-mutes, and view recent moderation logs. Keep the URL and credentials private. The QR pairing page uses the same login.

## Cloud deployment

Deploy as a **persistent Docker worker/service**, not a serverless function. Attach a persistent volume and mount it at `/app/auth_info` and `/app/data` (or persist the whole `/app` directory). The service must allow outbound WebSocket connections and remain running.

There is no guarantee that a free cloud tier will provide always-on compute or persistent storage. Check current pricing and sleep/volume policies before deploying. Never put WhatsApp session files, QR codes, or credentials in GitHub or environment logs.

## Security and reliability notes

- Baileys is an unofficial WhatsApp Web client library, not an official WhatsApp product. Using unofficial automation may violate WhatsApp terms and can lead to account restrictions.
- Use a spare account rather than your personal account.
- Keep this repository private.
- Back up the persistent session securely; never commit `auth_info/` or `data/`.
- Test in a small group before enabling filters in a busy group.
- The bot currently stores group settings and recent moderation logs in a local JSON file. For a single bot process this is simple; do not run multiple replicas against the same files.
- The bot cannot guarantee deletion in every situation. WhatsApp connectivity, admin status, and message type affect what is possible.


## Configuration

Copy `.env.example` to `.env` when running locally. On a hosting panel, configure the same variables in the service environment. Keep `WEB_USER`, `WEB_PASSWORD`, and Gemini API keys private.

Guardian stores group settings, warning history, punishments, and moderation records in `data/guardian.sqlite` (SQLite). Existing `data/groups.json` data is imported automatically when the SQLite database is empty. Keep the `data/` and `auth_info/` directories persistent across restarts.

## Moderation controls

New optional controls are disabled by default and can be configured per group by an administrator:

- `!set dryRun on|off` — simulate moderation actions without deleting messages or applying punishments.
- `!set warningMute 0-20` — automatically soft-mute at this warning count; `0` disables it.
- `!set warningKick 0-20` — automatically remove at this warning count; `0` disables it.
- `!set warningExpiry 1-365` — warning expiry in days.
- `!set rules <text>` — set the group's rules text.
- `!rules` — show the current group rules.
- `!unwarn @member` — remove one warning.
- `!whitelist add|remove @member` — manage the per-group trusted/whitelist list.
- `!set stickers on|off`, `!set scamClassifier on|off`, and `!set ocr on|off` — reserved per-group switches; the corresponding scanning pipelines are not yet implemented.

The auto-kick threshold requires Guardian to be a group admin. Dry-run should be used to review behavior before enabling automated punishments.
