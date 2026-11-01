/**
 * HARU Cookies: automatic acknowledgement for orders@harucookies.com (docs/DEPLOYMENT.md,
 * "Automatic email replies"). Runs as a Google Apps Script in the Gmail account that
 * Cloudflare Email Routing forwards to. Free: Apps Script with a consumer Gmail account,
 * at most 100 email recipients a day (this script stops at DAILY_LIMIT).
 *
 * Why not Gmail's vacation reply or a filter template: Cloudflare rewrites the envelope
 * sender to an SRS0=…@harucookies.com address when it forwards, and those Gmail features
 * answer the envelope sender. This script reads the message's From header instead, which
 * Cloudflare leaves unchanged, and sends to that address explicitly.
 *
 * What it does every CHECK_EVERY_MINUTES:
 *   - finds inbox threads addressed to orders@harucookies.com that it hasn't handled;
 *   - skips: mail from you, threads you already answered, automated or bulk mail
 *     (Auto-Submitted, Precedence, List-Id, no-reply style addresses), mail older than
 *     the moment the script was set up, and senders it already answered in the last 24 h;
 *   - sends one friendly reply from orders@harucookies.com and labels the thread, so a
 *     thread is answered at most once. Spam never reaches the inbox, so it's never answered.
 *
 * Setup and testing: docs/DEPLOYMENT.md. Keep TEST_MODE true until the test addresses
 * receive correct replies.
 */

// ── Settings ────────────────────────────────────────────────────────────────────────────

const ORDERS_ADDRESS = "orders@harucookies.com";
const SENDER_NAME = "HARU Cookies";

// While true, only mail from TEST_SENDERS is answered; everything else is left untouched.
const TEST_MODE = true;
const TEST_SENDERS = [
  // Your own test addresses, for example a second Gmail account.
];

// Google allows 1, 5, 10, 15 or 30. Run setup again after changing it.
const CHECK_EVERY_MINUTES = 1;
const DAILY_LIMIT = 80; // stays under Gmail's 100 recipients a day for scripts
const SENDER_COOLDOWN_HOURS = 24; // one reply per customer address per day at most
const MAX_THREADS_PER_RUN = 20;

const LABEL_REPLIED = "HARU/auto-replied";
const LABEL_SKIPPED = "HARU/auto-skipped";

// Signature card. A button is shown only when its link is filled in.
const WEBSITE_URL = "https://harucookies.com";
// Loaded from the website: Gmail's phone apps show attached images apart from the text.
const LOGO_URL = "https://harucookies.com/brand/email-logo.png";
const INSTAGRAM_URL = "";
const FACEBOOK_URL = "";
const WHATSAPP_URL = ""; // e.g. https://wa.me/94771234567 (country code, no + or spaces)

// Plain-text version, for email apps that don't show the designed one. No emoji: Apps Script
// garbles them into "??" (in the designed version they're written as HTML codes instead).
const REPLY_TEXT = [
  "Hi there, sweet friend!",
  "",
  "Thank you for reaching out to HARU Cookies! We're so happy you're here.",
  "",
  "Your message has safely landed in our inbox, and we're looking forward to getting back to you as soon as possible.",
  "",
  "Whether you're curious about our irresistible flavours, planning a little treat for yourself, or choosing something sweet to share with someone special, we're always happy to help.",
  "",
  "We're a small, home-baked business in Sri Lanka, and every message, order, and bit of love means so much to us. Thank you for being part of our sweet little journey!",
  "",
  "We'll be in touch soon. Until then, stay sweet!",
  "",
  "With love,",
  "Team HARU Cookies",
  "",
  "--",
  "HARU Cookies - Freshly baked cookies, irresistible flavours, and something sweet worth sharing.",
  `Email: ${ORDERS_ADDRESS}`,
  `Web: ${WEBSITE_URL}`,
  "Home-baked in Sri Lanka - Gift-ready",
].join("\n");

/**
 * The designed version. Email apps only understand tables and inline styles. One column, so
 * it fits a phone. Emoji are HTML codes, because Apps Script turns real emoji into "??".
 */
function replyHtml_() {
  const e = {
    hearts: "&#128149;",
    strawberry: "&#127827;",
    chocolate: "&#127851;",
    pinkHeart: "&#128151;",
    sparkles: "&#10024;",
    cookie: "&#127850;",
    redHeart: "&#10084;&#65039;",
  };
  const pink = "#C2416B";
  const pinkStrong = "#9A2E52"; // pink text on the blush buttons (6.36:1)
  const font = "Arial,Helvetica,sans-serif";
  const label = `font:bold 12px/1.4 ${font};letter-spacing:2px;color:${pink};`;
  const p = `margin:0 0 16px;font:15px/1.6 ${font};color:#2B2B2B;`;
  const buttons = [
    ["Instagram", INSTAGRAM_URL],
    ["Facebook", FACEBOOK_URL],
    ["WhatsApp", WHATSAPP_URL],
  ]
    .filter(([, url]) => url)
    .map(
      ([name, url]) =>
        `<a href="${url}" style="display:inline-block;margin:0 6px 8px 0;padding:8px 16px;` +
        `border:1px solid #F3C6D3;border-radius:20px;background:#FBEDE6;color:${pinkStrong};` +
        `font:bold 14px/1 ${font};text-decoration:none;">${name}</a>`,
    )
    .join("");
  const buttonRow = buttons ? `<tr><td style="padding:0 20px 12px;">${buttons}</td></tr>` : "";
  const detail = (name, value, href) =>
    `<tr><td valign="top" style="${label}padding:3px 10px 3px 0;white-space:nowrap;">${name}</td>` +
    `<td style="font:14px/1.4 ${font};padding:3px 0;white-space:nowrap;">` +
    `<a href="${href}" style="color:#2B2B2B;text-decoration:none;">${value}</a></td></tr>`;
  return `<div style="max-width:600px;">
<p style="${p}">Hi there, sweet friend! ${e.hearts}</p>
<p style="${p}">Thank you for reaching out to <b>HARU Cookies</b>! We're so happy you're here.</p>
<p style="${p}">Your message has safely landed in our inbox, and we're looking forward to getting back to you as soon as possible.</p>
<p style="${p}">Whether you're curious about our irresistible flavours, planning a little treat for yourself, or choosing something sweet to share with someone special, we're always happy to help. ${e.strawberry}${e.chocolate}</p>
<p style="${p}">We're a small, home-baked business in Sri Lanka, and every message, order, and bit of love means so much to us. Thank you for being part of our sweet little journey! ${e.pinkHeart}</p>
<p style="${p}">We'll be in touch soon. Until then, stay sweet! ${e.sparkles}</p>
<p style="${p}margin-bottom:28px;">With love,<br><b>Team HARU Cookies ${e.cookie}</b></p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;border:1px solid #F3C6D3;border-radius:16px;border-collapse:separate;background:#FEF7EC;">
<tr><td style="padding:18px 20px 10px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td valign="middle" style="padding-right:14px;"><img src="${LOGO_URL}" width="72" height="72" alt="HARU Cookies" style="display:block;width:72px;height:72px;border:0;"></td>
<td valign="middle"><div style="${label}font-size:13px;margin-bottom:6px;">HARU COOKIES</div>
<div style="font:italic 14px/1.45 ${font};color:#7A4A3A;">Freshly baked cookies, irresistible flavours, and something sweet worth sharing.</div></td>
</tr></table>
</td></tr>
<tr><td style="padding:4px 20px 12px;">
<table role="presentation" cellpadding="0" cellspacing="0">
${detail("EMAIL", ORDERS_ADDRESS, `mailto:${ORDERS_ADDRESS}`)}
${detail("WEB", WEBSITE_URL.replace("https://", ""), WEBSITE_URL)}
</table>
</td></tr>
${buttonRow}
<tr><td align="center" style="padding:10px 12px;border-top:1px solid #F3C6D3;border-radius:0 0 16px 16px;background:#FBE4EA;font:bold 13px/1.4 ${font};color:#7A4A3A;">${e.redHeart} Home-baked in Sri Lanka &middot; Gift&#8209;ready ${e.redHeart}</td></tr>
</table>
</div>`;
}

// ── Entry points ────────────────────────────────────────────────────────────────────────

/**
 * Run by hand after every settings change (e.g. TEST_MODE → false): checks the alias, adds
 * the timed trigger and records the start time, so mail that arrived earlier is never
 * answered.
 */
function setup() {
  findOrdersAlias_();
  PropertiesService.getScriptProperties().setProperty("startedAt", String(Date.now()));
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "processInbox")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("processInbox").timeBased().everyMinutes(CHECK_EVERY_MINUTES).create();
  getLabel_(LABEL_REPLIED);
  getLabel_(LABEL_SKIPPED);
  console.log("Set up. TEST_MODE=%s. Checking every %s minute(s).", TEST_MODE, CHECK_EVERY_MINUTES);
}

/** Stops the automatic replies (removes the trigger). */
function stop() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "processInbox")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  console.log("Stopped.");
}

function processInbox() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    console.log("The previous run is still busy; trying again next time.");
    return;
  }
  try {
    const props = PropertiesService.getScriptProperties();
    const startedAt = Number(props.getProperty("startedAt") || Date.now());
    const state = loadState_(props);
    const alias = findOrdersAlias_();
    const ownAddresses = [Session.getEffectiveUser().getEmail()]
      .concat(GmailApp.getAliases())
      .map((a) => a.toLowerCase());
    const replied = getLabel_(LABEL_REPLIED);
    const skipped = getLabel_(LABEL_SKIPPED);

    const query =
      `in:inbox to:${ORDERS_ADDRESS} newer_than:2d ` +
      `-label:${LABEL_REPLIED.replace("/", "-")} -label:${LABEL_SKIPPED.replace("/", "-")}`;
    const threads = GmailApp.search(query, 0, MAX_THREADS_PER_RUN);
    console.log("TEST_MODE=%s. New emails to %s: %s", TEST_MODE, ORDERS_ADDRESS, threads.length);

    for (const thread of threads) {
      const decision = decide_(thread, { startedAt, ownAddresses, state });
      if (decision.action === "wait") {
        console.log("Waiting: TEST_MODE is on and the sender isn't in TEST_SENDERS.");
        continue;
      }
      if (decision.action === "skip") {
        thread.addLabel(skipped);
        console.log("Skipped a thread: %s", decision.reason);
        continue;
      }
      if (state.sentTimes.length >= DAILY_LIMIT) {
        console.warn(
          "Daily limit of %s replies reached; the rest wait until tomorrow.",
          DAILY_LIMIT,
        );
        break;
      }
      const message = decision.message;
      GmailApp.sendEmail(decision.to, replySubject_(message.getSubject()), REPLY_TEXT, {
        from: alias,
        name: SENDER_NAME,
        htmlBody: replyHtml_(),
      });
      thread.addLabel(replied);
      state.sentTimes.push(Date.now());
      state.lastReplyBySender[decision.to] = Date.now();
      saveState_(props, state); // after each send, so a failure later never causes a repeat
      console.log("Replied to a new enquiry.");
    }
  } finally {
    lock.releaseLock();
  }
}

// ── Decisions (no Gmail writes) ─────────────────────────────────────────────────────────

/**
 * Picks the action for a thread: reply (with the address and message), skip (label it so
 * it's never looked at again) or wait (leave it; used in test mode).
 */
function decide_(thread, ctx) {
  const messages = thread.getMessages();
  const fromOwner = messages.some((m) => ctx.ownAddresses.includes(parseAddress_(m.getFrom())));
  if (fromOwner) return { action: "skip", reason: "you already wrote in this thread" };

  // The newest message from a customer to orders@.
  const message = messages.filter((m) => addressedToOrders_(m)).pop();
  if (!message) return { action: "skip", reason: "no message to orders@" };
  if (message.getDate().getTime() < ctx.startedAt) {
    return { action: "skip", reason: "arrived before the script was set up" };
  }

  const to = parseAddress_(message.getFrom());
  if (TEST_MODE && !TEST_SENDERS.map((a) => a.toLowerCase()).includes(to)) {
    return { action: "wait" };
  }
  const why = automatedReason_(to, (name) => message.getHeader(name));
  if (why) return { action: "skip", reason: why };

  const last = ctx.state.lastReplyBySender[to];
  if (last && Date.now() - last < SENDER_COOLDOWN_HOURS * 3600 * 1000) {
    return { action: "skip", reason: "already answered this address today" };
  }
  return { action: "reply", to, message };
}

function addressedToOrders_(message) {
  const recipients = [message.getTo(), message.getCc()].join(",").toLowerCase();
  return recipients.includes(ORDERS_ADDRESS);
}

/** Returns why a message looks automated, or "" if a person probably wrote it. */
function automatedReason_(address, header) {
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) return "no usable From address";
  const local = address.split("@")[0];
  const domain = address.split("@")[1];
  if (
    /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?|notifications?|alerts?)([+._-]|$)/.test(
      local,
    )
  ) {
    return "no-reply style address";
  }
  if (domain === ORDERS_ADDRESS.split("@")[1]) return "sender is on our own domain";
  if (/^srs[01][=+]/.test(local)) return "rewritten (SRS) address";
  const autoSubmitted = (header("Auto-Submitted") || "").trim().toLowerCase();
  if (autoSubmitted && autoSubmitted !== "no") return "Auto-Submitted header";
  if (/^(bulk|junk|list|auto_reply)$/.test((header("Precedence") || "").trim().toLowerCase())) {
    return "Precedence header";
  }
  if (header("List-Id") || header("List-Unsubscribe")) return "mailing list";
  if (header("X-Autoreply") || header("X-Autorespond") || header("X-Auto-Response-Suppress")) {
    return "auto-reply header";
  }
  return "";
}

/** "Name <a@b.com>" or "a@b.com" → "a@b.com" (lower case). */
function parseAddress_(from) {
  const angled = /<([^<>]+)>\s*$/.exec(from || "");
  return (angled ? angled[1] : from || "").trim().toLowerCase();
}

function replySubject_(subject) {
  // Apps Script garbles emoji in subjects too, so they're left out.
  const s = (subject || "").replace(/[\u{10000}-\u{10FFFF}\uFE0F\u200D]/gu, "").trim();
  if (!s) return "We've received your message | HARU Cookies";
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

// ── Gmail and storage helpers ───────────────────────────────────────────────────────────

function findOrdersAlias_() {
  const alias = GmailApp.getAliases().find((a) => a.toLowerCase() === ORDERS_ADDRESS);
  if (!alias) {
    throw new Error(
      `${ORDERS_ADDRESS} isn't a "Send mail as" address in this Gmail account ` +
        "(Gmail → Settings → Accounts and Import). Add it there first.",
    );
  }
  return alias;
}

function getLabel_(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}

function loadState_(props) {
  const raw = JSON.parse(props.getProperty("state") || "{}");
  const dayAgo = Date.now() - 24 * 3600 * 1000;
  const cooldown = Date.now() - SENDER_COOLDOWN_HOURS * 3600 * 1000;
  const lastReplyBySender = {};
  for (const [address, time] of Object.entries(raw.lastReplyBySender || {})) {
    if (time > cooldown) lastReplyBySender[address] = time;
  }
  return { sentTimes: (raw.sentTimes || []).filter((t) => t > dayAgo), lastReplyBySender };
}

function saveState_(props, state) {
  props.setProperty("state", JSON.stringify(state));
}
