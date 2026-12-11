#!/usr/bin/env node
/**
 * Local reverse proxy for Pachat Dark Mode (127.0.0.1:18472 -> https://pachat.ai)
 * - Zero external dependencies (Node.js built-ins only)
 * - Dynamically remaps light-mode CSS tokens to dark mode while leaving icons, avatars & images 100% untouched
 * - Injects ~/.pachat-dark/dark.css for hand-tuned overrides (Cmd+R reloads live)
 * - Streams SSE, media, uploads, downloads, and WebSockets transparently
 */

import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import zlib from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PACHAT_DARK_PORT || 18472);
const HOST = "127.0.0.1";
const UPSTREAM_HOST = "pachat.ai";
const UPSTREAM_ORIGIN = `https://${UPSTREAM_HOST}`;
const LOCAL_ORIGIN = `http://${HOST}:${PORT}`;
const DARK_CSS_PATH = path.join(__dirname, "dark.css");

const agent = new https.Agent({ keepAlive: true, maxSockets: 32 });
const cssCache = new Map();

// ---------------- Color Mapping Engine ----------------

const SKIP_SELECTOR_RE =
  /\.(?:g-peach|g-mint|g-sun|g-sky|g-lilac|c-peach|c-lilac|c-sky|amb-card|amb-hero|lp-dark|tile-human|conv-badge|nav-new|msg-video|iv-|send-fail|pid-stage|pc-ring)\b/;

const DARK_BG_RE = /^(?:#141414|#000(?:000)?|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\))$/i;
const WHITE_TEXT_RE = /^(?:#fff(?:fff)?|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))$/i;
const ACCENT_BG_RE =
  /(?:#ff3b30|#c9372c|#b3261e|#005fb8|#2f6fed|#2457d6|#1e7a3c|#17614a|#1a73e8|#d3382e)/i;

const BG_HEX_MAP = new Map([
  ["#fff", "#17181c"],
  ["#ffffff", "#17181c"],
  ["#fffdf9", "#202430"],
  ["#fafafa", "#1b1c21"],
  ["#fafafc", "#1b1c21"],
  ["#fafafb", "#1b1c21"],
  ["#fcfafb", "#1b1c21"],
  ["#f8f8fa", "#1c1e24"],
  ["#f7f7f9", "#1d1f26"],
  ["#f7f7f8", "#1d1f26"],
  ["#f6f6f8", "#1e2027"],
  ["#f5f5f7", "#21232a"],
  ["#f4f4f6", "#22242b"],
  ["#f3f3f6", "#23252d"],
  ["#f3f3f5", "#23252d"],
  ["#f2f2f5", "#24262e"],
  ["#f1f1f4", "#25272f"],
  ["#f0f0f4", "#262831"],
  ["#efeff2", "#272932"],
  ["#eeeef2", "#282a34"],
  ["#ededf0", "#292c36"],
  ["#e7e7ec", "#2d303a"],
  ["#e6e6ea", "#2e313c"],
  ["#e9e9ec", "#2c2f39"],
  ["#ebebef", "#2b2e37"],
  ["#ececf0", "#2a2d36"],
  ["#e2e2e7", "#323540"],
  ["#dadadf", "#353844"],
  ["#d5d5da", "#3a3e4a"],
  ["#d8d8de", "#3a3e4a"],
  ["#c9c9ce", "#343742"],
  ["#bdbdc2", "#2d303a"],
  ["#b6b6be", "#4c505e"],
  ["#efeff3eb", "rgba(25,26,32,0.92)"],
  // Pastel status & bubble surfaces
  ["#e8f7ec", "#162e20"],
  ["#e3f3ec", "#1b2e28"],
  ["#f4fbf7", "#162621"],
  ["#fdecea", "#341a1a"],
  ["#fff5f4", "#321b1c"],
  ["#fff4d6", "#332914"],
  ["#fff2d6", "#332914"],
  ["#f0edff", "#252038"],
  ["#eeeaff", "#241f36"],
  ["#f6f4ff", "#211d30"],
  ["#f3effd", "#1f1c2e"],
  ["#e9e4f8", "#2a253d"],
  ["#eef3fe", "#1a2438"],
  ["#edf4ff", "#1a2438"],
  ["#f6f2ec", "#272c3a"],
  // Frosted whites -> frosted darks
  ["#ffffff8c", "rgba(23,24,28,0.68)"],
  ["#ffffffb3", "rgba(23,24,28,0.78)"],
  ["#ffffffc7", "rgba(23,24,28,0.84)"],
  ["#ffffffd9", "rgba(23,24,28,0.88)"],
  ["#ffffffe6", "rgba(23,24,28,0.92)"],
  ["#fff3", "rgba(255,255,255,0.06)"],
]);

const TEXT_HEX_MAP = new Map([
  ["#141414", "#eceef2"],
  ["#000", "#eceef2"],
  ["#000000", "#eceef2"],
  ["#000000db", "#eceef2"],
  ["#000000e0", "#eceef2"],
  ["#000000de", "#eceef2"],
  ["#000c", "#e4e7ee"],
  ["#000000b8", "#cfd3de"],
  ["#000000a3", "#b8bdc9"],
  ["#2a2a30", "#d8dce6"],
  ["#2e2e33", "#d4d8e2"],
  ["#39414f", "#c6ccd8"],
  ["#3a3a3f", "#c8ccd6"],
  ["#4a4a50", "#b2b6c2"],
  ["#55555a", "#a6aab6"],
  ["#55525c", "#a6aab6"],
  ["#5a5a60", "#a2a6b2"],
  ["#5f5f64", "#9ea2ae"],
  ["#6e6e73", "#8d919e"],
  ["#8e8e93", "#858996"],
  // Status ink colors for dark backgrounds
  ["#1e7a3c", "#6ee7a0"],
  ["#17614a", "#6ee7b7"],
  ["#c9372c", "#ff7b72"],
  ["#b3261e", "#ff7b72"],
  ["#9a2a1e", "#ff8a80"],
  ["#d3382e", "#ff7b72"],
  ["#7a4f00", "#f5c451"],
  ["#2e5fd0", "#7aa7ff"],
  ["#2457d6", "#7aa7ff"],
  ["#1a73e8", "#7aa7ff"],
]);

function parseHex(hex) {
  let h = hex.slice(1).toLowerCase();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2] + "ff";
  else if (h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  else if (h.length === 6) h = h + "ff";
  else if (h.length !== 8) return null;
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
    a: parseInt(h.slice(6, 8), 16) / 255,
  };
}

function rgbToHsl(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }
  return { h: h * 360, s, l };
}

function hslToCss(h, s, l, a = 1) {
  const hh = Math.round(h);
  const ss = Math.round(s * 100);
  const ll = Math.round(l * 100);
  if (a < 0.995) return `hsla(${hh},${ss}%,${ll}%,${+a.toFixed(3)})`;
  return `hsl(${hh},${ss}%,${ll}%)`;
}

function hexAlphaToWhiteAlpha(hex8) {
  // #000000XX -> rgba(255,255,255,a)
  const aByte = parseInt(hex8.slice(7, 9), 16);
  if (aByte === 0) return hex8; // keep transparent
  const a = aByte / 255;
  if (a <= 0.35) {
    return `rgba(255,255,255,${Math.min(0.28, +(a * 1.15).toFixed(3))})`;
  }
  return hex8;
}

function mapColorToken(token, kind) {
  const lower = token.toLowerCase();
  if (lower === "#0000" || lower === "#fff0" || lower === "transparent") return token;

  // rgba(0, 0, 0, alpha)
  const rgbaBlack = lower.match(/^rgba?\(\s*0\s*,\s*0\s*,\s*0\s*(?:,\s*([0-9.]+)\s*)?\)$/);
  if (rgbaBlack) {
    const a = rgbaBlack[1] === undefined ? 1 : parseFloat(rgbaBlack[1]);
    if (a === 0) return token;
    if (kind === "text") {
      if (a >= 0.75) return "#eceef2";
      if (a >= 0.5) return "#b2b6c2";
      return "#858996";
    }
    if (a <= 0.3) return `rgba(255,255,255,${Math.min(0.26, +(a * 1.15).toFixed(3))})`;
    return token;
  }

  // rgba(255, 255, 255, alpha)
  const rgbaWhite = lower.match(/^rgba?\(\s*255\s*,\s*255\s*,\s*255\s*(?:,\s*([0-9.]+)\s*)?\)$/);
  if (rgbaWhite) {
    const a = rgbaWhite[1] === undefined ? 1 : parseFloat(rgbaWhite[1]);
    if (a === 0) return token;
    if (kind === "bg" && a >= 0.5) {
      return `rgba(23,24,28,${+a.toFixed(2)})`;
    }
    return token;
  }

  if (kind === "bg") {
    if (BG_HEX_MAP.has(lower)) return BG_HEX_MAP.get(lower);
    if (/^#000000[0-9a-f]{2}$/.test(lower)) return hexAlphaToWhiteAlpha(lower);
    if (lower.startsWith("#")) {
      const p = parseHex(lower);
      if (p && p.a > 0) {
        const { h, s, l } = rgbToHsl(p.r, p.g, p.b);
        // Subtle dark alpha tint used as light-mode hover (e.g. #1414280f, #3c1e8c0a)
        if (p.a <= 0.22 && l <= 0.35) {
          return `rgba(255,255,255,${Math.min(0.18, +(p.a * 1.2).toFixed(3))})`;
        }
        // Any light solid or frosted surface (neutral gray/white OR light pastel)
        if (l >= 0.72 && p.a >= 0.45) {
          if (s <= 0.22) {
            // Map l: 1.0 -> 0.10 (#17181c), 0.72 -> 0.22 (#343742)
            const darkL = 0.10 + (1 - l) * 0.44;
            return hslToCss(226, 0.11, darkL, p.a);
          } else {
            // Light pastel -> rich deep dark tint of the same hue
            const darkL = 0.145 + (1 - l) * 0.25;
            return hslToCss(h, Math.min(s, 0.42), darkL, p.a);
          }
        }
      }
    }
    return token;
  }

  if (kind === "text") {
    if (TEXT_HEX_MAP.has(lower)) return TEXT_HEX_MAP.get(lower);
    if (/^#000000[0-9a-f]{2}$/.test(lower)) {
      const a = parseInt(lower.slice(7, 9), 16) / 255;
      if (a === 0) return token;
      if (a >= 0.72) return "#eceef2";
      if (a >= 0.45) return "#a8acb8";
      return "#808492";
    }
    if (lower.startsWith("#")) {
      const p = parseHex(lower);
      if (p && p.a >= 0.35) {
        const { h, s, l } = rgbToHsl(p.r, p.g, p.b);
        if (l <= 0.48 && s <= 0.22) {
          const lightL = 0.93 - l * 0.62;
          return hslToCss(224, 0.12, lightL, p.a);
        }
        if (l <= 0.46 && s > 0.22) {
          return hslToCss(h, Math.min(0.85, Math.max(s, 0.55)), 0.72, p.a);
        }
      }
    }
    return token;
  }

  if (kind === "border") {
    if (lower === "#141414" || lower === "#000" || lower === "#000000") return "rgba(255,255,255,0.34)";
    if (lower === "#fff" || lower === "#ffffff") return "#17181c";
    if (BG_HEX_MAP.has(lower)) return "rgba(255,255,255,0.12)";
    if (/^#000000[0-9a-f]{2}$/.test(lower)) return hexAlphaToWhiteAlpha(lower);
    if (/^#141428[0-9a-f]{2}$/.test(lower)) return "rgba(255,255,255,0.11)";
    if (lower.startsWith("#")) {
      const p = parseHex(lower);
      if (p && p.a > 0) {
        const { s, l } = rgbToHsl(p.r, p.g, p.b);
        if (p.a <= 0.45 && l <= 0.28) {
          return `rgba(255,255,255,${Math.min(0.28, +(p.a * 1.15).toFixed(3))})`;
        }
        if (p.a > 0.45 && l >= 0.72 && s <= 0.22) {
          return "rgba(255,255,255,0.12)";
        }
      }
    }
    return token;
  }

  return token;
}

const COLOR_TOKEN_RE = /rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}\b/g;

function transformDeclValue(val, kind) {
  return val.replace(COLOR_TOKEN_RE, (tok) => mapColorToken(tok, kind));
}

function splitDeclarations(body) {
  const decls = [];
  let cur = "";
  let depth = 0;
  let quote = null;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      cur += ch;
      if (ch === quote && body[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === "(") {
      depth++;
      cur += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === ";" && depth === 0) {
      if (cur.trim()) decls.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) decls.push(cur);
  return decls;
}

function transformRule(selector, body) {
  const sel = selector.trim();
  if (!sel || SKIP_SELECTOR_RE.test(sel)) {
    return `${selector}{${body}}`;
  }

  const rawDecls = splitDeclarations(body);
  const parsed = rawDecls.map((d) => {
    const idx = d.indexOf(":");
    if (idx === -1) return { raw: d, prop: "", val: "" };
    return { raw: d, prop: d.slice(0, idx).trim().toLowerCase(), val: d.slice(idx + 1).trim() };
  });

  // Detect primary dark CTA buttons (black bg + white text, or .btn-dark / .cta-dark)
  const bgDecl = parsed.find((p) => p.prop === "background" || p.prop === "background-color");
  const fgDecl = parsed.find((p) => p.prop === "color");
  const isDarkCta =
    /\.(?:btn-dark|cta-dark)\b/.test(sel) ||
    (bgDecl && DARK_BG_RE.test(bgDecl.val) && fgDecl && WHITE_TEXT_RE.test(fgDecl.val));

  const isAccentSurface = bgDecl && ACCENT_BG_RE.test(bgDecl.val);

  const out = parsed.map((d) => {
    if (!d.prop) return d.raw;
    // Never touch masks or filter
    if (d.prop.includes("mask") || d.prop === "filter" || d.prop === "-webkit-filter") {
      return d.raw;
    }

    if (isDarkCta) {
      if (d.prop === "background" || d.prop === "background-color") {
        if (DARK_BG_RE.test(d.val)) {
          return `${d.prop}:${sel.includes(":hover") ? "#ffffff" : "#eceef2"}`;
        }
      }
      if (d.prop === "color" && WHITE_TEXT_RE.test(d.val)) {
        return `color:#111214`;
      }
      if (d.prop === "border-color" && DARK_BG_RE.test(d.val)) {
        return `border-color:${sel.includes(":hover") ? "#ffffff" : "#eceef2"}`;
      }
      return d.raw;
    }

    if (isAccentSurface) {
      // Preserve accent badge backgrounds and their white text
      return d.raw;
    }

    if (d.prop === "background" || d.prop === "background-color" || d.prop === "--st-bg") {
      if (d.val.includes("gradient(")) return d.raw; // handled cleanly by dark.css overrides
      return `${d.prop}:${transformDeclValue(d.val, "bg")}`;
    }
    if (d.prop === "color" || d.prop === "caret-color" || d.prop === "--st-ink") {
      return `${d.prop}:${transformDeclValue(d.val, "text")}`;
    }
    if (d.prop === "box-shadow") {
      const mapped = d.val
        .replace(/(inset\s+0\s+0\s+0\s+[^,]+?\s+)(?:#141414|#000(?:000)?)\b/gi, "$1#eceef2")
        .replace(/(inset\s+0\s+0\s+0\s+[^,]+?\s+)(?:#c7c7cc|#d2d2d7|#0000002[0-9a-f]|#0000001[0-9a-f]|#0000000[0-9a-f])\b/gi, "$1rgba(255,255,255,0.24)")
        .replace(/(0\s+0\s+0\s+[^,]+?\s+)(?:#fff(?:fff)?(?:[0-9a-f]{2})?)\b/gi, "$1#17181c");
      return `${d.prop}:${mapped}`;
    }
    if (
      d.prop === "border" ||
      d.prop === "border-color" ||
      d.prop === "border-top" ||
      d.prop === "border-bottom" ||
      d.prop === "border-left" ||
      d.prop === "border-right" ||
      d.prop === "border-top-color" ||
      d.prop === "border-bottom-color" ||
      d.prop === "border-left-color" ||
      d.prop === "border-right-color" ||
      d.prop === "outline" ||
      d.prop === "outline-color"
    ) {
      return `${d.prop}:${transformDeclValue(d.val, "border")}`;
    }

    return d.raw;
  });

  return `${selector}{${out.join(";")}}`;
}

function transformCss(css) {
  let out = "";
  let i = 0;
  const n = css.length;

  while (i < n) {
    // Preserve comments
    if (css[i] === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end === -1) {
        out += css.slice(i);
        break;
      }
      out += css.slice(i, end + 2);
      i = end + 2;
      continue;
    }

    // Find next '{' or ';' at top level
    let start = i;
    let quote = null;
    while (i < n) {
      const ch = css[i];
      if (quote) {
        if (ch === quote && css[i - 1] !== "\\") quote = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === "/" && css[i + 1] === "*") {
        const end = css.indexOf("*/", i + 2);
        i = end === -1 ? n : end + 2;
        continue;
      }
      if (ch === "{" || ch === ";") break;
      i++;
    }

    if (i >= n) {
      out += css.slice(start);
      break;
    }

    if (css[i] === ";") {
      out += css.slice(start, i + 1);
      i++;
      continue;
    }

    // css[i] === '{': find matching '}'
    const prelude = css.slice(start, i);
    const bodyStart = i + 1;
    let depth = 1;
    i = bodyStart;
    quote = null;
    while (i < n && depth > 0) {
      const ch = css[i];
      if (quote) {
        if (ch === quote && css[i - 1] !== "\\") quote = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === "/" && css[i + 1] === "*") {
        const end = css.indexOf("*/", i + 2);
        i = end === -1 ? n : end + 2;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      i++;
    }
    const body = css.slice(bodyStart, i - 1);
    const trimmedPrelude = prelude.trim();

    if (/^@(?:keyframes|-webkit-keyframes|font-face|property|page)\b/i.test(trimmedPrelude)) {
      out += `${prelude}{${body}}`;
    } else if (/^@(?:media|supports|layer|container|scope|document)\b/i.test(trimmedPrelude)) {
      out += `${prelude}{${transformCss(body)}}`;
    } else {
      out += transformRule(prelude, body);
    }
  }

  return out;
}

// ---------------- Cookie & Header Rewriting ----------------

function rewriteOutboundCookie(cookieHeader) {
  if (!cookieHeader) return cookieHeader;
  return cookieHeader
    .replace(/\b__pdlh_/g, "__Host-")
    .replace(/\b__pdls_/g, "__Secure-");
}

function rewriteSetCookie(cookies) {
  if (!cookies) return cookies;
  const arr = Array.isArray(cookies) ? cookies : [cookies];
  return arr.map((c) => {
    let s = c
      .replace(/^__Host-/i, "__pdlh_")
      .replace(/^__Secure-/i, "__pdls_")
      .replace(/;\s*Secure\b/gi, "")
      .replace(/;\s*Domain=[^;]+/gi, "")
      .replace(/;\s*SameSite=None\b/gi, "; SameSite=Lax");
    return s;
  });
}

function decompress(buf, encoding) {
  if (!encoding) return buf;
  const enc = encoding.toLowerCase();
  if (enc.includes("zstd") && typeof zlib.zstdDecompressSync === "function") {
    return zlib.zstdDecompressSync(buf);
  }
  if (enc.includes("br")) return zlib.brotliDecompressSync(buf);
  if (enc.includes("gzip")) return zlib.gunzipSync(buf);
  if (enc.includes("deflate")) return zlib.inflateSync(buf);
  return buf;
}

const BOOT_VER = Date.now().toString(36);
const UNWHITE_SCRIPT = `<script>(function(){if(document.getElementById("pachat-dark-svg"))return;var s=document.createElementNS("http://www.w3.org/2000/svg","svg");s.id="pachat-dark-svg";s.setAttribute("aria-hidden","true");s.style.cssText="position:fixed;width:0;height:0;pointer-events:none";s.innerHTML='<defs><filter id="pachat-unwhite" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  -10 -10 -10 28.5 0"/></filter></defs>';document.documentElement.appendChild(s);})();</script>`;
const INJECT_HEAD = `<meta name="color-scheme" content="dark"><style id="pachat-dark-boot">html,body{background:#111214!important;color:#eceef2;color-scheme:dark}</style><link rel="stylesheet" href="/__pachat_dark.css?v=${BOOT_VER}">${UNWHITE_SCRIPT}`;

function transformHtml(html) {
  // Bust Electron's immutable disk cache on Next.js CSS chunks whenever proxy restarts
  let out = html.replace(
    /(href=["']\/_next\/static\/chunks\/[^"']+\.css)(\?[^"']*)?(["'])/gi,
    (_, base, qs, quote) => `${base}${qs ? qs + "&" : "?"}pdl=${BOOT_VER}${quote}`
  );
  // Transform inline <style> blocks (used on landing / sign-in pages)
  out = out.replace(/<style([^>]*)>([\s\S]*?)<\/style>/gi, (m, attrs, css) => {
    try {
      return `<style${attrs}>${transformCss(css)}</style>`;
    } catch {
      return m;
    }
  });

  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${INJECT_HEAD}</head>`);
  } else {
    out = INJECT_HEAD + out;
  }
  return out;
}

// ---------------- HTTP & WebSocket Server ----------------

const server = http.createServer((req, res) => {
  if (req.url === "/__pachat_dark_health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }

  if (req.url === "/__pachat_dark.css" || req.url?.startsWith("/__pachat_dark.css?")) {
    try {
      const css = fs.readFileSync(DARK_CSS_PATH, "utf8");
      res.writeHead(200, {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(css);
    } catch (err) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(err));
    }
    return;
  }

  // Build upstream headers
  const headers = { ...req.headers };
  headers.host = UPSTREAM_HOST;
  headers["accept-encoding"] = "gzip, deflate, br";
  if (headers.origin) headers.origin = UPSTREAM_ORIGIN;
  if (headers.referer) {
    headers.referer = headers.referer.replace(LOCAL_ORIGIN, UPSTREAM_ORIGIN);
  }
  if (headers.cookie) {
    headers.cookie = rewriteOutboundCookie(headers.cookie);
  }

  const upstreamReq = https.request(
    {
      hostname: UPSTREAM_HOST,
      port: 443,
      path: req.url,
      method: req.method,
      headers,
      agent,
    },
    (upstreamRes) => {
      const ct = String(upstreamRes.headers["content-type"] || "").toLowerCase();
      const isHtml = ct.includes("text/html");
      const isCss = ct.includes("text/css");

      const outHeaders = { ...upstreamRes.headers };
      if (outHeaders["set-cookie"]) {
        outHeaders["set-cookie"] = rewriteSetCookie(outHeaders["set-cookie"]);
      }
      if (outHeaders.location) {
        outHeaders.location = String(outHeaders.location).replace(
          /^https:\/\/pachat\.ai(?=\/|$|\?|#)/i,
          LOCAL_ORIGIN
        );
      }
      if (outHeaders.link) {
        outHeaders.link = String(outHeaders.link).replace(
          /(<\/_next\/static\/chunks\/[^>]+\.css)(\?[^>]*)?(>)/gi,
          (_, base, qs, end) => `${base}${qs ? qs + "&" : "?"}pdl=${BOOT_VER}${end}`
        );
      }
      delete outHeaders["strict-transport-security"];

      // Stream everything except HTML & CSS directly (zero buffering for SSE/media/API)
      if (!isHtml && !isCss) {
        res.writeHead(upstreamRes.statusCode || 200, outHeaders);
        upstreamRes.pipe(res);
        return;
      }

      // Check CSS cache
      if (isCss && req.method === "GET" && cssCache.has(req.url)) {
        upstreamRes.resume();
        const cached = cssCache.get(req.url);
        delete outHeaders["content-encoding"];
        delete outHeaders["etag"];
        outHeaders["cache-control"] = "no-store";
        outHeaders["content-length"] = String(cached.length);
        res.writeHead(upstreamRes.statusCode || 200, outHeaders);
        res.end(cached);
        return;
      }

      const chunks = [];
      upstreamRes.on("data", (c) => chunks.push(c));
      upstreamRes.on("end", () => {
        try {
          const raw = Buffer.concat(chunks);
          const text = decompress(raw, upstreamRes.headers["content-encoding"]).toString("utf8");
          const transformed = isHtml ? transformHtml(text) : transformCss(text);
          const buf = Buffer.from(transformed, "utf8");
          if (isCss && req.method === "GET" && cssCache.size < 64) {
            cssCache.set(req.url, buf);
          }
          delete outHeaders["content-encoding"];
          delete outHeaders["content-length"];
          delete outHeaders["etag"];
          if (isCss) outHeaders["cache-control"] = "no-store";
          outHeaders["content-length"] = String(buf.length);
          res.writeHead(upstreamRes.statusCode || 200, outHeaders);
          res.end(buf);
        } catch (err) {
          console.error("[pachat-dark] transform error:", err);
          res.writeHead(upstreamRes.statusCode || 200, outHeaders);
          res.end(Buffer.concat(chunks));
        }
      });
    }
  );

  upstreamReq.on("error", (err) => {
    console.error("[pachat-dark] upstream error:", err.message);
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "text/plain" });
    }
    res.end("Upstream error: " + err.message);
  });

  req.pipe(upstreamReq);
});

// Transparent WebSocket tunneling
server.on("upgrade", (req, clientSocket, head) => {
  const upstreamSocket = tls.connect(
    { host: UPSTREAM_HOST, port: 443, servername: UPSTREAM_HOST },
    () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        let v = req.rawHeaders[i + 1];
        const kl = k.toLowerCase();
        if (kl === "host") v = UPSTREAM_HOST;
        else if (kl === "origin") v = UPSTREAM_ORIGIN;
        else if (kl === "cookie") v = rewriteOutboundCookie(v);
        lines.push(`${k}: ${v}`);
      }
      lines.push("", "");
      upstreamSocket.write(lines.join("\r\n"));
      if (head && head.length) upstreamSocket.write(head);
      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    }
  );
  upstreamSocket.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstreamSocket.destroy());
});

server.listen(PORT, HOST, () => {
  console.log(`[pachat-dark] proxy listening on ${LOCAL_ORIGIN} -> ${UPSTREAM_ORIGIN}`);
});
