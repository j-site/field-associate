/* 合言葉でのログイン。合言葉を変えると、前のログインは全部切れる */
import { createHmac, createHash, timingSafeEqual } from "node:crypto";

const COOKIE = "jarvis";
const sha = s => createHash("sha256").update(s).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));

export function houses(env) {
  const m = new Map();
  for (const part of (env.JARVIS_PASSCODES || "").split(";")) {
    const i = part.indexOf(":"), id = part.slice(0, i).trim(), code = part.slice(i + 1).trim();
    if (i > 0 && /^[a-z0-9-]{1,40}$/.test(id) && code.length >= 12) m.set(id, code);
  }
  return m;
}
const sign = (id, code) => createHmac("sha256", code).update("jarvis-session:" + id).digest("base64url");

export function login(code, env) {
  let hit = null;
  for (const [id, c] of houses(env)) if (same(String(code).trim(), c)) hit = id;
  if (!hit) return null;
  return `${COOKIE}=${hit}.${sign(hit, houses(env).get(hit))}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`;
}
export function houseOf(request, env) {
  const v = (request.headers.get("cookie") || "").split(/;\s*/).find(c => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  if (!v) return null;
  const i = v.indexOf("."), id = v.slice(0, i), code = houses(env).get(id);
  return code && same(v.slice(i + 1), sign(id, code)) ? id : null;
}
