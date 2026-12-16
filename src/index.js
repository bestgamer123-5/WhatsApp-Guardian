import makeWASocket, {
  DisconnectReason,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  jidNormalizedUser
} from "@whiskeysockets/baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve("data");
const AUTH_DIR = path.resolve("auth_info");
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(AUTH_DIR, { recursive: true });

const DB_FILE = path.join(DATA_DIR, "groups.json");
const defaultGroup = () => ({
  antispam: true,
  linkFilter: false,
  badWords: [],
  warnings: {},
  mutedUntil: {},
  recent: {},
  logs: []
});

function loadDb() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, "utf8")); }
  catch { return {}; }
}
const db = loadDb();
function saveDb() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}
function stateFor(groupJid) {
  db[groupJid] ??= defaultGroup();
  return db[groupJid];
}
function log(group, line) {
  const s = stateFor(group);
  s.logs.push({ at: new Date().toISOString(), line });
  s.logs = s.logs.slice(-100);
  console.log(`[${group}] ${line}`);
  saveDb();
}
function parseDuration(value) {
  const m = /^(\d+)(s|m|h|d)$/i.exec(value ?? "");
  if (!m) return null;
  const amount = Number(m[1]);
  const unit = m[2].toLowerCase();
  const ms = amount * ({ s: 1000, m: 60000, h: 3600000, d: 86400000 })[unit];
  return ms > 0 && ms <= 7 * 86400000 ? ms : null;
}
const normalize = jid => jidNormalizedUser(jid ?? "");
const isGroup = jid => jid?.endsWith("@g.us");
const textOf = msg => {
  const m = msg.message ?? {};
  return m.conversation
    ?? m.extendedTextMessage?.text
    ?? m.imageMessage?.caption
    ?? m.videoMessage?.caption
    ?? m.documentMessage?.caption
    ?? "";
};
const senderOf = msg => normalize(msg.key.participant ?? msg.key.remoteJid);
const mentionList = msg => msg.message?.extendedTextMessage?.contextInfo?.mentionedJid ?? [];
const isAdmin = (metadata, jid) => metadata.participants?.some(p =>
  normalize(p.id) === normalize(jid) && (p.admin === "admin" || p.admin === "superadmin")
);

async function start() {
  console.log("WhatsApp Guardian: loading saved session...");
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  console.log("WhatsApp Guardian: checking the current WhatsApp Web version...");
  const versionResult = await fetchLatestWaWebVersion();
  if (!versionResult.isLatest) {
    throw new Error("Could not verify the current WhatsApp Web version. Refusing to start with a potentially outdated version.");
  }
  const { version } = versionResult;
  console.log(`WhatsApp Guardian: using WhatsApp Web version ${version.join(".")}; opening connection...`);
  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: ["WhatsApp Guardian", "Chrome", "1.0.0"],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", update => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      console.log("\nScan this QR using WhatsApp > Linked devices. Use a separate account if possible.\n");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") console.log("WhatsApp Guardian is connected.");
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        console.log("Connection closed; reconnecting...");
        setTimeout(() => start().catch(console.error), 3000);
      } else {
        console.error("Logged out. Remove auth_info only if you intend to pair again.");
      }
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      const group = msg.key.remoteJid;
      if (!isGroup(group) || msg.key.fromMe || !msg.message) continue;

      const sender = senderOf(msg);
      const body = textOf(msg).trim();
      const s = stateFor(group);
      const now = Date.now();

      // A soft mute deletes messages from the selected member until expiry.
      const mutedUntil = s.mutedUntil[sender] ?? 0;
      if (mutedUntil > now) {
        try { await sock.sendMessage(group, { delete: msg.key }); }
        catch (e) { log(group, `Could not delete a soft-muted member's message: ${e.message}`); }
        continue;
      } else if (mutedUntil) {
        delete s.mutedUntil[sender];
        saveDb();
      }

      let metadata;
      try { metadata = await sock.groupMetadata(group); }
      catch { continue; }
      const senderIsAdmin = isAdmin(metadata, sender);
      const prefix = "!";
      const [command, ...args] = body.startsWith(prefix) ? body.slice(1).split(/\s+/) : [];
      const cmd = (command ?? "").toLowerCase();

      if (cmd) {
        if (!senderIsAdmin) {
          await sock.sendMessage(group, { text: "Only group admins can use moderation commands." }, { quoted: msg });
          continue;
        }
        const targets = mentionList(msg).map(normalize);
        const target = targets[0];

        if (cmd === "help") {
          await sock.sendMessage(group, { text:
            "WhatsApp Guardian commands:\n" +
            "!mute @member 30m — soft-mute (delete their messages)\n" +
            "!unmute @member\n" +
            "!warnings @member\n" +
            "!antispam on|off\n" +
            "!links on|off\n" +
            "!badword add|remove WORD\n" +
            "!logs"
          }, { quoted: msg });
        } else if (cmd === "mute") {
          const duration = parseDuration(args[0]);
          if (!target || !duration) {
            await sock.sendMessage(group, { text: "Usage: !mute @member 30m (max 7 days)." }, { quoted: msg });
          } else if (isAdmin(metadata, target)) {
            await sock.sendMessage(group, { text: "I won't soft-mute another group admin." }, { quoted: msg });
          } else {
            s.mutedUntil[target] = now + duration;
            log(group, `Soft-muted ${target} for ${args[0]} (messages will be deleted).`);
            await sock.sendMessage(group, { text: `Soft mute enabled for ${args[0]}.` }, { quoted: msg });
          }
        } else if (cmd === "unmute") {
          if (!target) await sock.sendMessage(group, { text: "Mention a member: !unmute @member" }, { quoted: msg });
          else {
            delete s.mutedUntil[target];
            log(group, `Soft mute cleared for ${target}.`);
            await sock.sendMessage(group, { text: "Soft mute cleared." }, { quoted: msg });
          }
        } else if (cmd === "warnings") {
          if (!target) await sock.sendMessage(group, { text: "Mention a member: !warnings @member" }, { quoted: msg });
          else await sock.sendMessage(group, { text: `Warnings: ${s.warnings[target] ?? 0}` }, { quoted: msg });
        } else if (cmd === "antispam" && ["on", "off"].includes(args[0])) {
          s.antispam = args[0] === "on"; saveDb();
          await sock.sendMessage(group, { text: `Anti-spam ${args[0]}.` }, { quoted: msg });
        } else if (cmd === "links" && ["on", "off"].includes(args[0])) {
          s.linkFilter = args[0] === "on"; saveDb();
          await sock.sendMessage(group, { text: `Link filter ${args[0]}.` }, { quoted: msg });
        } else if (cmd === "badword" && ["add", "remove"].includes(args[0]) && args[1]) {
          const word = args.slice(1).join(" ").toLowerCase();
          if (args[0] === "add" && !s.badWords.includes(word)) s.badWords.push(word);
          if (args[0] === "remove") s.badWords = s.badWords.filter(w => w !== word);
          saveDb();
          await sock.sendMessage(group, { text: "Bad-word list updated." }, { quoted: msg });
        } else if (cmd === "logs") {
          const lines = s.logs.slice(-8).map(x => `• ${x.line}`).join("\n") || "No moderation events yet.";
          await sock.sendMessage(group, { text: lines.slice(0, 3500) }, { quoted: msg });
        }
        continue;
      }

      if (senderIsAdmin) continue;
      const lower = body.toLowerCase();
      let reason = null;

      if (s.linkFilter && /(https?:\/\/|www\.|chat\.whatsapp\.com\/)/i.test(body)) {
        reason = "link filter";
      } else if (s.badWords.some(word => word && lower.includes(word))) {
        reason = "blocked word";
      }

      if (!reason && s.antispam) {
        const entries = (s.recent[sender] ?? []).filter(x => now - x.at < 10000);
        entries.push({ at: now, body: lower });
        s.recent[sender] = entries.slice(-12);
        if (entries.length >= 6) reason = "message flood";
        else if (body.length > 0 && entries.filter(x => x.body === lower).length >= 3) reason = "repeated message";
      }

      if (reason) {
        try {
          await sock.sendMessage(group, { delete: msg.key });
          s.warnings[sender] = (s.warnings[sender] ?? 0) + 1;
          log(group, `Deleted message from ${sender}: ${reason}; warning ${s.warnings[sender]}.`);
          await sock.sendMessage(group, { text: `⚠️ @${sender.split("@")[0]}: message removed (${reason}). Warning ${s.warnings[sender]}.`, mentions: [sender] });
        } catch (e) {
          log(group, `Moderation action failed for ${sender}: ${e.message}`);
        }
      }
      saveDb();
    }
  });
}

start().catch(err => {
  console.error("Fatal startup error:", err);
  process.exitCode = 1;
});
