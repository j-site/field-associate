/* 1軒分の設定・記憶・利用回数と、使った分の請求額 */
export const DEF = { name: "チェント", alias: "ちぇんと、チエント、チェンド、チェントー、cento", area: "", base: 980, free: 300, unit: 2, cap: 6000 };
const ZERO = { turns: 0, sec: 0, chr: 0, search: 0, wait: 0, ai: 0, days: {} };

export function jst(d = new Date()) {
  const s = new Date(d.getTime() + 9 * 36e5).toISOString();
  return { month: s.slice(0, 7), day: s.slice(8, 10), date: s.slice(0, 10) };
}
export const fill = d => ({ mems: [], months: {}, ...d, cfg: { ...DEF, ...d?.cfg } });
export const month = (h, now) => ({ ...ZERO, ...h.months[jst(now).month] });

export function charge(cfg, turns) {
  const over = Math.max(0, turns - cfg.free), raw = cfg.base + over * cfg.unit;
  return { over, raw, total: Math.min(raw, Math.max(cfg.cap, cfg.base)) };
}
export const capped = (cfg, turns) => turns >= cfg.free && charge(cfg, turns + 1).raw > cfg.cap;

export function setCfg(h, c) {
  for (const [k, max] of [["name", 12], ["alias", 80], ["area", 30]])
    if (typeof c[k] === "string") h.cfg[k] = c[k].replace(/[\r\n]/g, " ").trim().slice(0, max) || (k === "name" ? DEF.name : "");
  for (const k of ["base", "free", "unit", "cap"])
    if (Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 1e6) h.cfg[k] = c[k];
}
export function remember(h, text, id) {
  text = String(text).replace(/\s+/g, " ").trim().slice(0, 200);
  if (text && h.mems.length < 100 && !h.mems.some(m => m.text === text)) h.mems.push({ id, text });
}
export function forget(h, id) { h.mems = h.mems.filter(m => m.id !== id); }

export function count(h, add, now) {
  const { month: k, day } = jst(now), m = { ...ZERO, ...h.months[k] };
  for (const f of ["turns", "sec", "chr", "search", "wait", "ai"]) m[f] += add[f] || 0;
  m.days = { ...m.days, [day]: (m.days[day] || 0) + 1 };
  h.months[k] = m;
  for (const old of Object.keys(h.months).sort().slice(0, -13)) delete h.months[old];
}
export function view(h, now) {
  const m = month(h, now);
  return { cfg: h.cfg, mems: h.mems, month: { ...m, days: Object.keys(m.days).length } };
}
/* 読む→変える→書く。同時に書かれたら読み直す */
export async function change(store, id, fn) {
  for (let i = 0; i < 5; i++) {
    const { data, tag } = await store.read(id), h = fill(data);
    fn(h);
    if (await store.write(id, h, tag)) return h;
    await new Promise(r => setTimeout(r, 40 * (i + 1)));
  }
  throw new Error("保存が重なりました");
}
