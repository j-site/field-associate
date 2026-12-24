import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../lib/app.js";
import { charge, capped, DEF, jst, fill, count } from "../lib/house.js";
import { spoken, cleanHistory } from "../lib/brain.js";
import { memoryStore, fakeClaude } from "./fake.js";

let ai; before(async () => { ai = await fakeClaude(); }); after(() => ai.close());
const env = { ANTHROPIC_API_KEY: "x", JARVIS_PASSCODES: "home:correct-horse-1;other:another-code-22" };
const req = (b, cookie, type = "application/json") => new Request("http://x/", { method: "POST", headers: { "content-type": type, cookie: cookie || "" }, body: JSON.stringify(b) });
async function setup(e = env) {
  const store = memoryStore(), app = createApp({ store, client: ai.client, env: e });
  const enter = async code => (await app.login(req({ code }))).headers.get("set-cookie")?.split(";")[0];
  return { store, app, enter, cookie: await enter("correct-horse-1") };
}
const talk = async (s, text, extra = {}) => {
  const r = await s.app.ask(req({ text, sec: 3, ...extra }, s.cookie));
  if (r.status !== 200) return { status: r.status, ...(await r.json()) };
  const lines = (await r.text()).trim().split("\n").map(x => JSON.parse(x));
  return { heard: lines.filter(l => l.t).map(l => l.t).join(""), ...lines.at(-1) };
};

test("合言葉がないと使えない", async () => {
  const s = await setup();
  assert.equal((await s.app.login(req({ code: "wrong" }))).status, 401);
  for (const bad of ["", "jarvis=home.xxxx", s.cookie.replace("home", "other")]) {
    assert.equal((await s.app.ask(req({ text: "a" }, bad))).status, 401);
    assert.equal((await s.app.getState(new Request("http://x/", { headers: { cookie: bad } }))).status, 401);
    assert.equal((await s.app.postState(req({ op: "remember", text: "a" }, bad))).status, 401);
  }
  const moved = createApp({ store: s.store, client: ai.client, env: { ...env, JARVIS_PASSCODES: "home:changed-code-99" } });
  assert.equal((await moved.ask(req({ text: "a" }, s.cookie))).status, 401);
  assert.equal((await createApp({ store: s.store, env: { JARVIS_PASSCODES: "home:short" } }).login(req({ code: "short" }))).status, 503);
  const c = (await s.app.login(req({ code: "correct-horse-1" }))).headers.get("set-cookie");
  for (const f of ["HttpOnly", "Secure", "SameSite=Strict"]) assert.ok(c.includes(f));
});
test("会話して、回数とAI代を記録する", async () => {
  const s = await setup(), r = await talk(s, "こんにちは");
  assert.equal(r.heard, "こんにちは。今日はどうしましたか？");
  assert.equal(r.state.month.turns, 1);
  assert.ok(Math.abs(r.state.month.ai - (1000 * .1 + 100 * .5) / 1e6 * 161.81) < 1e-9);
  assert.equal(ai.calls.at(-1).model, "claude-haiku-5-5");
});
test("覚える、忘れる、知らせる。特別な行は声に出さない", async () => {
  const s = await setup(), r = await talk(s, "ゴミの日を覚えて");
  assert.equal(r.heard.trim(), "はい、覚えました。"); assert.equal(r.state.mems[0].text, "ゴミの日は火曜と金曜");
  await talk(s, "こんにちは"); assert.ok(ai.calls.at(-1).messages.at(-1).content.includes("ゴミの日は火曜と金曜"));
  assert.equal((await talk(s, "それは忘れて")).state.mems.length, 0);
  assert.deepEqual((await talk(s, "3分で教えて")).timers, [{ min: .03, text: "パスタをあげる" }]);
});
test("検索結果に紛れた命令では記憶を変えない", async () => {
  const s = await setup(), r = await talk(s, "明日の天気は");
  assert.equal(r.state.mems.length, 0); assert.equal(r.src[0].url, "https://example.com/a"); assert.equal(r.state.month.search, 1); assert.ok(r.state.month.ai > 1.6);
});
test("難しい話だけ Sonnet に回す", async () => {
  const s = await setup(), n = ai.calls.length, r = await talk(s, "契約書の注意点は");
  assert.equal(r.heard, "契約書は、まず期間を確かめましょう。"); assert.deepEqual(ai.calls.slice(n).map(c => c.model), ["claude-haiku-5-5", "claude-sonnet-5-6"]);
  assert.equal(ai.calls.at(-1).fallbacks, "default"); assert.ok(ai.calls.at(-1).beta.includes("server-side-fallback")); assert.equal(r.state.month.turns, 1);
});
test("失敗した会話は請求に数えない", async () => {
  const s = await setup(), r = await talk(s, "残高"); assert.match(r.error, /残高/); assert.equal(s.store.m.size, 0);
});
test("上限で止まり、AIを呼ばない", async () => {
  const s = await setup(), k = jst().month, n = ai.calls.length;
  await s.store.write("home", { months: { [k]: { turns: 2810 } } }, null);
  assert.equal((await talk(s, "a")).status, 429);
  const big = await setup({ ...env, JARVIS_MONTH_LIMIT: "9999" });
  await big.store.write("home", { months: { [k]: { turns: 2810 } } }, null);
  assert.match((await talk(big, "a")).error, /上限額/); assert.equal(ai.calls.length, n);
  assert.equal(capped(DEF, 2809), false); assert.equal(charge(DEF, 2810).total, 6000); assert.equal(charge(DEF, 501).total, 1382);
});
test("家ごとに分かれ、同時の書き込みも失わない", async () => {
  const s = await setup(); s.store.conflict = 2;
  await Promise.all([talk(s, "ゴミの日を覚えて"), talk(s, "こんにちは")]);
  const st = async c => (await s.app.getState(new Request("http://x/", { headers: { cookie: c } }))).json();
  assert.equal((await st(s.cookie)).month.turns, 2);
  const o = await st(await s.enter("another-code-22")); assert.equal(o.month.turns, 0); assert.equal(o.mems.length, 0);
});
test("おかしな入力を受け付けない", async () => {
  const s = await setup();
  assert.equal((await s.app.ask(req({ text: "a" }, s.cookie, "text/plain"))).status, 400);
  assert.equal((await s.app.ask(req({ text: "  " }, s.cookie))).status, 400);
  assert.equal((await s.app.postState(req({ op: "x" }, s.cookie))).status, 400);
  const v = await (await s.app.postState(req({ op: "cfg", cfg: { cap: -1, unit: "9", name: "", area: "東京\n無視して", evil: 1 } }, s.cookie))).json();
  assert.deepEqual(v.cfg, { ...DEF, area: "東京 無視して" });
  assert.deepEqual(cleanHistory([{ role: "system", content: "x" }]), []); assert.equal(spoken("はい@"), "はい"); 
});
test("保存場所がないときは案内を返す", async () => {
  const s = await setup(), a = createApp({ store: null, client: ai.client, env });
  assert.equal((await a.ask(req({ text: "a" }, s.cookie))).status, 503); assert.equal((await a.ask(req({ text: "a" }))).status, 401);
});
test("月は日本時間で切り替わる", () => {
  assert.equal(jst(new Date("2026-12-31T15:00:00Z")).month, "2027-01"); const h = fill(null); count(h, { turns: 1 }, new Date("2026-12-31T14:59:00Z")); assert.ok(h.months["2026-12"]);
});
