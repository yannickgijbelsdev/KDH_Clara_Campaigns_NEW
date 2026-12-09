// Generates email-safe HTML from newsletter blocks (table-based, inline styles).

export const SOCIAL_ICON_BASE = "https://img.icons8.com/ios-filled/100/FFFFFF/";
export const SOCIAL_PLATFORMS = [
  { key: "facebook", label: "Facebook", icon: "facebook" },
  { key: "instagram", label: "Instagram", icon: "instagram-new" },
  { key: "x", label: "X (Twitter)", icon: "twitterx" },
  { key: "linkedin", label: "LinkedIn", icon: "linkedin" },
  { key: "youtube", label: "YouTube", icon: "youtube-play" },
  { key: "tiktok", label: "TikTok", icon: "tiktok" },
  { key: "whatsapp", label: "WhatsApp", icon: "whatsapp" },
];

export const FONTS = {
  system: { label: "Modern (Segoe UI)", css: "'Segoe UI',Arial,sans-serif" },
  helvetica: { label: "Clean (Helvetica)", css: "'Helvetica Neue',Helvetica,Arial,sans-serif" },
  georgia: { label: "Classic (Georgia)", css: "Georgia,'Times New Roman',serif" },
  verdana: { label: "Wide (Verdana)", css: "Verdana,Geneva,sans-serif" },
};
export const STYLE_DEFAULTS = { bg: "#F1F5F9", card: "#ffffff", font: "system", radius: 14 };

const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;
const color = (v, fallback) => (HEX.test(String(v || "").trim()) ? String(v).trim() : fallback);
const num = (v, fallback, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
const align = (v, fallback = "left") => (["left", "center", "right"].includes(v) ? v : fallback);
function escapeText(t) {
  return String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
const attr = (t) => escapeText(t).replace(/"/g, "&quot;");
const href = (u) => {
  let v = String(u || "").trim();
  // "facebook.com/you" or "www.site.be": people often leave out https://
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(v)) v = `https://${v}`;
  if (/^(https?:|mailto:|tel:)/i.test(v) || v === "#" || /^\{\{[a-z_]+(\|[^}]*)?\}\}$/i.test(v)) return attr(v);
  return "#";
};

/** YouTube / Vimeo link → a thumbnail we can show in an email. */
export function videoThumb(url) {
  const m = String(url || "").match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/i);
  return m ? `https://img.youtube.com/vi/${m[1]}/hqdefault.jpg` : "";
}

// Bold / italic / underline per text field, stored as props.fx[field] = { b, i, u }.
// What each field looks like when nobody changed it:
export const FX_DEFAULTS = {
  title: { text: { b: true } },
  button: { text: { b: true } },
  quote: { text: { i: true }, author: { b: true } },
  imagetext: { title: { b: true }, text: {}, buttonText: { b: true } },
  video: { label: { b: true } },
  image: { caption: {} },
};
export function fxOf(block, field) {
  const d = (FX_DEFAULTS[block.type] || {})[field] || {};
  const o = ((block.props || {}).fx || {})[field] || {};
  return { b: o.b ?? !!d.b, i: o.i ?? !!d.i, u: o.u ?? !!d.u };
}
function fx(b, field, boldWeight = 700) {
  const f = fxOf(b, field);
  return `font-weight:${f.b ? boldWeight : 400};font-style:${f.i ? "italic" : "normal"};text-decoration:${f.u ? "underline" : "none"};`;
}

// Each block draws its content; the row around it carries spacing and background.
function inner(b, font) {
  const p = b.props || {};
  switch (b.type) {
    case "logo": {
      const w = num(p.width, 140, 20, 552);
      const src = p.src || "https://placehold.co/140x50/EEF2FF/4F46E5?text=LOGO";
      const img = `<img src="${attr(src)}" alt="${attr(p.alt || "Logo")}" width="${w}" style="max-width:${w}px;height:auto;display:inline-block;border:0;" />`;
      return { pad: [20, 20], align: align(p.align, "center"), html: p.link ? `<a href="${href(p.link)}">${img}</a>` : img };
    }
    case "title": {
      const level = p.level || "h1";
      const size = level === "h1" ? 30 : level === "h2" ? 24 : 19;
      return { pad: [14, 14], html: `<div style="font-family:${font};font-size:${size}px;line-height:1.25;${fx(b, "text")}color:${color(p.color, "#0F172A")};text-align:${align(p.align)};">${escapeText(p.text || "Title")}</div>` };
    }
    case "text": {
      const raw = p.text || "Enter your text here.";
      const isHtml = /<[a-z][\s\S]*>/i.test(raw);
      let body = isHtml ? raw : escapeText(raw).replace(/\n/g, "<br/>");
      if (isHtml) {
        body = body
          .replace(/<p(\s[^>]*)?>/gi, '<p style="margin:0 0 16px;">')
          .replace(/<p style="margin:0 0 16px;">\s*<\/p>/gi, '<p style="margin:0 0 16px;">&nbsp;</p>');
      }
      return { pad: [8, 8], html: `<div style="font-family:${font};font-size:${num(p.size, 15, 11, 24)}px;line-height:1.7;color:${color(p.color, "#334155")};text-align:${align(p.align)};">${body}</div>` };
    }
    case "image": {
      const w = num(p.width, 552, 40, 600);
      const src = p.src || "https://placehold.co/600x260/F1F5F9/94A3B8?text=Image";
      const img = `<img src="${attr(src)}" alt="${attr(p.alt)}" width="${w}" style="max-width:100%;height:auto;display:${align(p.align, "center") === "center" ? "block;margin:0 auto" : "inline-block"};border-radius:${num(p.radius, 8, 0, 40)}px;border:0;" />`;
      const cap = p.caption ? `<div style="font-family:${font};font-size:12px;line-height:1.5;${fx(b, "caption")}color:#64748B;margin-top:8px;text-align:${align(p.align, "center")};">${escapeText(p.caption)}</div>` : "";
      return { pad: [12, 12], align: align(p.align, "center"), html: (p.link ? `<a href="${href(p.link)}">${img}</a>` : img) + cap };
    }
    case "button": {
      const radius = num(p.radius, 8, 0, 40);
      const full = p.full ? "display:block;text-align:center;" : "display:inline-block;";
      return { pad: [16, 16], align: align(p.align, "center"), html: `<a href="${href(p.link || "#")}" style="background:${color(p.bg, "#4F46E5")};color:${color(p.color, "#ffffff")};padding:13px 30px;border-radius:${radius}px;font-family:${font};font-size:15px;${fx(b, "text", 600)}${full}">${escapeText(p.text || "Click here")}</a>` };
    }
    case "divider":
      return { pad: [8, 8], html: `<div style="border-top:${num(p.thickness, 1, 1, 8)}px ${p.dashed ? "dashed" : "solid"} ${color(p.color, "#E2E8F0")};margin:6px 0;"></div>` };
    case "spacer": {
      const h = num(p.height, 24, 4, 200);
      return { raw: `<td style="height:${h}px;line-height:${h}px;font-size:1px;">&nbsp;</td>` };
    }
    case "social": {
      const bg = color(p.bg, "#7380b6");
      const size = num(p.size, 40, 24, 64);
      const icon = Math.round(size * 0.5);
      const top = Math.round((size - icon) / 2);
      const items = (p.items || []).filter((i) => i.enabled);
      if (!items.length) return null;
      const cells = items.map((i) => {
        const meta = SOCIAL_PLATFORMS.find((s) => s.key === i.key);
        if (!meta) return "";
        return `<a href="${href((i.url || "").trim() || "#")}" target="_blank" style="display:inline-block;width:${size}px;height:${size}px;background:${bg};border-radius:9999px;text-align:center;margin:0 5px;text-decoration:none;"><img src="${SOCIAL_ICON_BASE}${meta.icon}.png" alt="${meta.label}" width="${icon}" height="${icon}" style="width:${icon}px;height:${icon}px;border:0;display:inline-block;margin-top:${top}px;" /></a>`;
      }).join("");
      return { pad: [16, 16], align: align(p.align, "center"), html: cells };
    }
    case "quote": {
      const accent = color(p.accent, "#7380b6");
      const by = p.author ? `<div style="margin-top:10px;font-size:13px;${fx(b, "author", 600)}color:#64748B;">${escapeText(p.author)}</div>` : "";
      return { pad: [12, 12], html: `<div style="border-left:4px solid ${accent};padding:6px 0 6px 18px;font-family:${font};font-size:18px;line-height:1.55;color:${color(p.color, "#0F172A")};"><span style="${fx(b, "text")}">${escapeText(p.text || "A short quote")}</span>${by}</div>` };
    }
    case "video": {
      const thumb = p.thumbnail || videoThumb(p.url) || "https://placehold.co/600x338/0F172A/FFFFFF?text=Video";
      const accent = color(p.accent, "#7380b6");
      const label = `<a href="${href(p.url || "#")}" style="display:inline-block;margin-top:12px;background:${accent};color:#ffffff;padding:10px 22px;border-radius:9999px;font-family:${font};font-size:14px;${fx(b, "label", 600)}">&#9654;&nbsp; ${escapeText(p.label || "Watch the video")}</a>`;
      return { pad: [12, 12], align: "center", html: `<a href="${href(p.url || "#")}" style="display:block;text-decoration:none;"><img src="${attr(thumb)}" alt="${attr(p.label || "Watch the video")}" width="552" style="width:100%;max-width:552px;height:auto;display:block;border-radius:${num(p.radius, 10, 0, 40)}px;border:0;" /></a>${label}` };
    }
    case "imagetext": {
      const src = p.src || "https://placehold.co/400x300/F1F5F9/94A3B8?text=Image";
      const img = `<img src="${attr(src)}" alt="${attr(p.alt)}" width="252" style="width:100%;max-width:252px;height:auto;display:block;border-radius:${num(p.radius, 8, 0, 40)}px;border:0;" />`;
      const btn = p.buttonText ? `<a href="${href(p.link || "#")}" style="display:inline-block;margin-top:6px;background:${color(p.bg, "#7380b6")};color:#ffffff;padding:10px 22px;border-radius:${num(p.btnRadius, 8, 0, 40)}px;font-family:${font};font-size:14px;${fx(b, "buttonText", 600)}">${escapeText(p.buttonText)}</a>` : "";
      const text = `<div style="font-family:${font};font-size:19px;line-height:1.3;${fx(b, "title")}color:${color(p.titleColor, "#0F172A")};margin:0 0 8px;">${escapeText(p.title || "")}</div><div style="font-family:${font};font-size:15px;line-height:1.65;${fx(b, "text")}color:${color(p.color, "#334155")};margin:0 0 10px;">${escapeText(p.text || "").replace(/\n/g, "<br/>")}</div>${btn}`;
      const imgCell = `<td class="cc-col" width="50%" valign="top" style="width:50%;padding:0 ${p.imageRight ? "0 0 12px" : "12px 0 0"};">${p.link ? `<a href="${href(p.link)}">${img}</a>` : img}</td>`;
      const textCell = `<td class="cc-col" width="50%" valign="middle" style="width:50%;padding:0 ${p.imageRight ? "12px 0 0" : "0 0 12px"};">${text}</td>`;
      return { pad: [14, 14], html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${p.imageRight ? textCell + imgCell : imgCell + textCell}</tr></table>` };
    }
    case "html":
      return { pad: [8, 8], html: p.html || "" };
    case "columns": {
      const units = Array.isArray(p.units) && p.units.length >= 1 && p.units.length <= 6
        && p.units.every((n) => Number.isInteger(n) && n >= 1) && p.units.reduce((a, b) => a + b, 0) === 12 ? p.units : null;
      const widths = units ? units.map((u) => Math.round((u / 12) * 10000) / 100) : (COLUMN_WIDTHS[p.layout] || COLUMN_WIDTHS["1-1"]);
      const gap = num(p.gap, 16, 0, 48);
      const valign = ["top", "middle", "bottom"].includes(p.valign) ? p.valign : "top";
      const stack = p.stack !== false ? ' class="cc-col"' : "";
      const cells = widths.map((w, i) => {
        const kids = ((p.cells || [])[i] || []).map((c) => renderBlock(c, { font, nested: true })).join("");
        const left = i > 0 ? Math.round(gap / 2) : 0;
        const right = i < widths.length - 1 ? Math.round(gap / 2) : 0;
        return `<td${stack} width="${Math.round(w)}%" valign="${valign}" style="width:${w}%;vertical-align:${valign};padding:0 ${right}px 0 ${left}px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${kids || "<tr><td>&nbsp;</td></tr>"}</table></td>`;
      }).join("");
      return { pad: [8, 8], html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>` };
    }
    default:
      return null;
  }
}

const COLUMN_WIDTHS = {
  "1-1": [50, 50], "1-2": [33.33, 66.67], "2-1": [66.67, 33.33], "1-1-1": [33.33, 33.33, 33.34], "1-1-1-1": [25, 25, 25, 25], "1-2-1": [25, 50, 25],
};

/** Roughly how a dark-mode mail app shows a colour: same hue, lightness flipped. */
export function darkVariant(hex) {
  const h = String(hex || "").trim();
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(h)) return "#111318";
  const full = h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let hh = 0, ss = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    ss = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    hh = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh /= 6;
  }
  const L = 1 - l;
  const q = L < 0.5 ? L * (1 + ss) : L + ss - L * ss;
  const p = 2 * L - q;
  const ch = (t) => {
    t = (t + 1) % 1;
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${ch(hh + 1 / 3)}${ch(hh)}${ch(hh - 1 / 3)}`;
}

/** The same idea for a whole HTML email (used by the preview): flip it, keep photos as they are. */
export function darkPreviewHtml(html) {
  const css = "<style>html{filter:invert(1) hue-rotate(180deg);background:#fff}img{filter:invert(1) hue-rotate(180deg)}</style>";
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${css}</head>`) : css + html;
}

export function renderBlock(b, opts = {}) {
  const font = FONTS[opts.font]?.css || (Object.values(FONTS).some((f) => f.css === opts.font) ? opts.font : FONTS.system.css);
  const r = inner(b, font);
  if (!r) return "";
  const p = b.props || {};
  const bg = HEX.test(String(p.blockBg || "")) ? `background:${p.blockBg};` : "";
  if (r.raw) return `<tr>${bg ? r.raw.replace('style="', `style="${bg}`) : r.raw}</tr>`;
  const top = p.padTop != null && p.padTop !== "" ? num(p.padTop, r.pad[0], 0, 120) : r.pad[0];
  const bottom = p.padBottom != null && p.padBottom !== "" ? num(p.padBottom, r.pad[1], 0, 120) : r.pad[1];
  const al = r.align ? `text-align:${r.align};` : "";
  const hide = p.hideMobile ? ' class="cc-hide-mobile"' : "";
  const side = opts.nested ? 0 : 24;
  return `<tr${hide}><td style="padding:${top}px ${side}px ${bottom}px;${al}${bg}">${r.html}</td></tr>`;
}

export function generateHtml(blocks, opts = {}) {
  const st = { ...STYLE_DEFAULTS, ...(opts.style || {}) };
  const bg = color(opts.bg || st.bg, STYLE_DEFAULTS.bg);
  const card = color(st.card, "#ffffff");
  const radius = num(st.radius, 14, 0, 32);
  const rows = (blocks || []).map((b) => renderBlock(b, { font: st.font })).join("");
  const pre = opts.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${bg};opacity:0;">${escapeText(opts.preheader)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>\n`
    : "";
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>@media only screen and (max-width:620px){.cc-card{width:100%!important;border-radius:0!important}.cc-col{display:block!important;width:100%!important;padding:0 0 14px!important}.cc-hide-mobile{display:none!important}}</style></head>
<body style="margin:0;padding:0;background:${bg};">
${pre}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${bg};padding:24px 0;">
<tr><td align="center">
<table class="cc-card" role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:${card};border-radius:${radius}px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
${rows}
</table>
</td></tr>
</table>
</body></html>`;
}

const CLARA_MARK = "https://koodh-clara.nbg1.your-objectstorage.com/assets/clara-mark.png";

// Mirrors the backend footer injected at send time (email_util.personalize_html),
// so the Builder can show exactly what recipients see.
export function footerHtml(branding, opts = {}) {
  const brand = (branding?.brand_primary || "#7380b6").trim() || "#7380b6";
  const website = (branding?.website || "").trim();
  const publicBase = opts.publicBase || "https://campaigns.koodh.com";
  const logoUrl = opts.logoUrl;
  const logoImg = logoUrl
    ? `<img src="${logoUrl}" alt="" width="120" style="max-width:120px;height:auto;display:block;border:0;margin:0 auto 18px;" />`
    : "";
  const websiteLink = website
    ? `<a href="${website}" style="color:${brand};text-decoration:none;font-weight:600;">${escapeText(website)}</a><br/>`
    : "";
  const claraBrand =
    `<a href="${publicBase}" style="text-decoration:none;color:#64748B;display:inline-block;margin:2px 0;">` +
    `<img src="${CLARA_MARK}" width="16" height="16" alt="Clara Campaigns" style="vertical-align:middle;border:0;display:inline-block;margin-right:6px;width:16px;height:16px;" />` +
    `<span style="vertical-align:middle;font-weight:700;color:#64748B;">Clara Campaigns</span></a>`;
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
    `<td align="center" style="padding:22px 24px 16px;font-family:'Segoe UI',Arial,sans-serif;font-size:12px;color:#94A3B8;line-height:1.7;">` +
    `${logoImg}${websiteLink}` +
    `<span style="color:#94A3B8;">Sent with </span>${claraBrand}<br/><br/>` +
    `<a href="#" style="display:inline-block;padding:9px 22px;border:1px solid ${brand};border-radius:9999px;color:${brand};text-decoration:none;font-size:12px;font-weight:600;">Unsubscribe</a>` +
    `</td></tr></table>`
  );
}

export const BLOCK_DEFAULTS = {
  logo: { src: "", alt: "Logo", width: 140, align: "center", link: "" },
  title: { text: "Welcome to our newsletter", level: "h1", align: "left", color: "#0F172A" },
  text: { text: "Write your message here. Share updates, offers or news with your readers.", align: "left", color: "#334155" },
  image: { src: "", alt: "", width: 552, align: "center", link: "" },
  button: { text: "Read more", link: "https://", bg: "#7380b6", color: "#ffffff", radius: 8, align: "center" },
  divider: { color: "#E2E8F0" },
  spacer: { height: 24 },
  quote: { text: "The best newsletter we read all month.", author: "A happy reader", accent: "#7380b6", color: "#0F172A" },
  video: { url: "", label: "Watch the video", accent: "#7380b6", radius: 10, thumbnail: "" },
  imagetext: { src: "", alt: "", title: "A title for this story", text: "A few lines about it. Keep it short — the button takes readers to the rest.", buttonText: "Read more", link: "https://", bg: "#7380b6", imageRight: false, radius: 8 },
  columns: { layout: "1-1", units: [6, 6], gap: 16, valign: "top", stack: true, cells: [[], []] },
  html: { html: "<p style=\"margin:0;font-family:Arial,sans-serif;\">Your own HTML</p>" },
  social: {
    align: "center",
    size: 40,
    bg: "#7380b6",
    items: [
      { key: "facebook", enabled: true, url: "" },
      { key: "instagram", enabled: true, url: "" },
      { key: "x", enabled: false, url: "" },
      { key: "linkedin", enabled: false, url: "" },
      { key: "youtube", enabled: false, url: "" },
      { key: "tiktok", enabled: false, url: "" },
      { key: "whatsapp", enabled: false, url: "" },
    ],
  },
};
