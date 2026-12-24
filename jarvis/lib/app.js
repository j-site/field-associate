import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { login, houseOf, houses } from "./auth.js";
import { fill, view, month, capped, change, setCfg, remember, forget, count, jst } from "./house.js";
import { think } from "./brain.js";

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
async function body(request) {
  if (!/^application\/json/.test(request.headers.get("content-type") || "")) return null;
  const t = await request.text();
  if (t.length > 40000) return null;
  try { const v = JSON.parse(t); return v && typeof v === "object" ? v : null; } catch { return null; }
}
export function explain(e) {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return "AIのキーが正しくないようです。設定を確かめてください。";
  if (/credit balance|billing/i.test(e?.message || "")) return "AIの残高が足りません。Claude Consoleで残高を確かめてください。";
  if (e instanceof Anthropic.RateLimitError) return "AIが混み合っています。少し待ってから話しかけてください。";
  if (e instanceof Anthropic.APIConnectionError || e?.status >= 500) return "AIにつながりませんでした。少し待ってから話しかけてください。";
  return "うまく返事を作れませんでした。もう一度話しかけてください。";
}

export function createApp({ store, client, env, waitUntil = () => {}, clock = () => new Date() }) {
  const need = request => houseOf(request, env);
  const noStore = () => json({ error: "保存場所がまだ用意されていません。" }, 503);
  return {
    async login(request) {
      if (!houses(env).size) return json({ error: "合言葉がまだ設定されていません。" }, 503);
      const b = await body(request), cookie = b && login(b.code || "", env);
      if (!cookie) { await new Promise(r => setTimeout(r, 400)); return json({ error: "合言葉が違います。" }, 401); }
      return json({ ok: true }, 200, { "Set-Cookie": cookie });
    },
    async getState(request) {
      const id = need(request);
      if (!id) return json({ error: "login" }, 401);
      if (!store) return noStore();
      return json({ ...view(fill((await store.read(id)).data), clock()), ready: !!env.ANTHROPIC_API_KEY });
    },
    async postState(request) {
      const id = need(request);
      if (!id) return json({ error: "login" }, 401);
      if (!store) return noStore();
      const b = await body(request);
      if (!b || !["cfg", "remember", "forget"].includes(b.op)) return json({ error: "bad request" }, 400);
      const h = await change(store, id, h => {
        if (b.op === "cfg") setCfg(h, b.cfg || {});
        if (b.op === "remember") remember(h, b.text || "", randomUUID());
        if (b.op === "forget") forget(h, String(b.id));
      });
      return json(view(h, clock()));
    },
    async ask(request) {
      const id = need(request);
      if (!id) return json({ error: "login" }, 401);
      if (!store) return noStore();
      const b = await body(request), text = typeof b?.text === "string" ? b.text.trim().slice(0, 500) : "";
      if (!text) return json({ error: "bad request" }, 400);
      if (!env.ANTHROPIC_API_KEY) return json({ error: "AIのキーがまだ入っていません。" }, 503);
      const h = fill((await store.read(id)).data), turns = month(h, clock()).turns;
      // 全体の上限は、家の数で均等に割って守る
      const hard = Math.floor((Number(env.JARVIS_MONTH_LIMIT) || 1500) / houses(env).size);
      if (turns >= hard) return json({ error: "試作で決めた今月の回数に達しました。" }, 429);
      if (capped(h.cfg, turns)) return json({ error: "今月の上限額に達しました。料金の画面で上限を変えられます。" }, 429);

      const enc = new TextEncoder(), t0 = Date.now(), stop = new AbortController();
      let out, first = 0;
      const send = o => { try { out.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { /* 相手が画面を閉じた */ } };
      const stream = new ReadableStream({ start(c) { out = c; }, cancel() { stop.abort(); } });
      const save = add => change(store, id, x => {
        for (const t of add.remember || []) remember(x, t, randomUUID());
        for (const f of add.forget || []) forget(x, f);
        count(x, add, clock());
      });
      const work = (async () => {
        try {
          const r = await think({ client, house: h, text, history: b.history, now: clock(), signal: stop.signal, onText: t => { first ||= Date.now(); send({ t }); } });
          const answer = r.refused ? "すみません、それにはお答えできません。" : r.answer || "わかりました。";
          const sec = Math.min(60, Math.max(0, Number(b.sec) || text.length / 5));
          const saved = await save({ ...r, turns: 1, sec, chr: answer.length, wait: ((first || Date.now()) - t0) / 1000 });
          send({ done: true, answer, src: r.src || [], timers: r.timers || [], state: view(saved, clock()) });
        } catch (e) {
          if (!stop.signal.aborted) console.error("jarvis:", e?.name, e?.status || "", e?.message);
          // 失敗した会話は回数に数えないが、かかったAI代は記録する
          if (e?.spent?.ai) await change(store, id, x => { const k = jst(clock()).month; x.months[k] = { ...month(x, clock()), ai: month(x, clock()).ai + e.spent.ai }; }).catch(() => {});
          send({ error: explain(e) });
        } finally { try { out.close(); } catch { /* 閉じ済み */ } }
      })();
      waitUntil(work);
      return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
    }
  };
}
