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

// Signature: the box sticker's layout as a small card. A contact row is shown only when its
// value is set; Facebook shows the page name, linked once FACEBOOK_URL is filled in.
const TAGLINE = "Your Cookie Moment";
const PHONE = "077 448 8163";
const PHONE_LINK = "tel:+94774488163";
const WEBSITE_URL = "https://harucookies.com";
const INSTAGRAM_HANDLE = "@harucookies.co";
const INSTAGRAM_URL = "https://www.instagram.com/harucookies.co/";
const FACEBOOK_NAME = "Haru Cookies";
const FACEBOOK_URL = ""; // the page's link, e.g. https://www.facebook.com/<page>
// Loaded from the website: Gmail's phone apps show attached images apart from the text.
// The badge and contact icons come from `pnpm icons` (site/brand/). Gmail keeps its own copy of
// every image URL, so add or raise a ?v= number whenever an image changes, or the old copy
// keeps showing.
const LOGO_URL = "https://harucookies.com/brand/email-badge.png";
const ICON_URL = "https://harucookies.com/brand/email/";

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
  `HARU Cookies - ${TAGLINE}`,
  PHONE ? `Phone: ${PHONE}` : null,
  `Email: ${ORDERS_ADDRESS}`,
  `Web: ${WEBSITE_URL}`,
  INSTAGRAM_URL ? `Instagram: ${INSTAGRAM_HANDLE} (${INSTAGRAM_URL})` : null,
  FACEBOOK_URL ? `Facebook: ${FACEBOOK_NAME} (${FACEBOOK_URL})` : null,
]
  .filter((line) => line !== null) // unset contact rows
  .join("\n");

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
  };
  const brown = "#753418"; // logo chocolate
  const rose = "#E76B8D"; // logo rose: divider and icons only (too light for text)
  const cream = "#FEF7EC"; // logo cream
  const font = "Arial,Helvetica,sans-serif";
  const p = `margin:0 0 16px;font:15px/1.6 ${font};color:#2B2B2B;`;
  const row = (icon, label, text, href) => {
    if (!text) return "";
    const value = href
      ? `<a href="${href}" style="color:${brown};text-decoration:none;">${text}</a>`
      : text;
    return (
      `<tr><td valign="middle" style="padding:3px 7px 3px 0;"><img src="${ICON_URL}${icon}.png" width="22" height="22" alt="${label}" style="display:block;width:22px;height:22px;border:0;"></td>` +
      `<td valign="middle" style="padding:3px 0;font:13px/1.3 ${font};color:${brown};white-space:nowrap;">${value}</td></tr>`
    );
  };
  const contacts = [
    row("phone", "Phone", PHONE, PHONE_LINK),
    row("email", "Email", ORDERS_ADDRESS, `mailto:${ORDERS_ADDRESS}`),
    row("web", "Website", WEBSITE_URL.replace("https://", "www."), WEBSITE_URL),
    row("instagram", "Instagram", INSTAGRAM_HANDLE, INSTAGRAM_URL),
    row("facebook", "Facebook", FACEBOOK_NAME, FACEBOOK_URL),
  ].join("");
  return `<div style="max-width:600px;">
<p style="${p}">Hi there, sweet friend! ${e.hearts}</p>
<p style="${p}">Thank you for reaching out to <b>HARU Cookies</b>! We're so happy you're here.</p>
<p style="${p}">Your message has safely landed in our inbox, and we're looking forward to getting back to you as soon as possible.</p>
<p style="${p}">Whether you're curious about our irresistible flavours, planning a little treat for yourself, or choosing something sweet to share with someone special, we're always happy to help. ${e.strawberry}${e.chocolate}</p>
<p style="${p}">We're a small, home-baked business in Sri Lanka, and every message, order, and bit of love means so much to us. Thank you for being part of our sweet little journey! ${e.pinkHeart}</p>
<p style="${p}">We'll be in touch soon. Until then, stay sweet! ${e.sparkles}</p>
<p style="${p}margin-bottom:28px;">With love,<br><b>Team HARU Cookies ${e.cookie}</b></p>
<table role="presentation" cellpadding="0" cellspacing="0" style="border:2px solid ${brown};border-radius:6px;border-collapse:separate;background:${cream};"><tr>
<td valign="middle" align="center" style="width:104px;padding:8px 2px 10px 8px;">
<img src="${LOGO_URL}" width="104" height="104" alt="HARU Cookies" style="display:block;width:104px;height:104px;margin:0 auto;border:0;">
<div style="margin-top:4px;font:italic bold 12px/1.3 'Courier New',Courier,monospace;color:${brown};">${TAGLINE}</div>
</td>
<td valign="middle" style="padding:10px 10px 10px 8px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-left:2px solid ${rose};padding-left:8px;">
<table role="presentation" cellpadding="0" cellspacing="0">
${contacts}
</table>
</td></tr></table>
</td>
</tr></table>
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
