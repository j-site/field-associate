/* 本物のSDKをつなぐ、偽のClaude API（テスト用）と、メモリ上の保存場所 */
import http from "node:http";
import Anthropic from "@anthropic-ai/sdk";

export function memoryStore() {
  const m = new Map(); let n = 0;
  return { m, conflict: 0,
    async read(id) { const x = m.get(id); return x ? { data: JSON.parse(x.s), tag: x.tag } : { data: null, tag: null }; },
    async write(id, d, tag) { if (this.conflict-- > 0 || (m.get(id)?.tag ?? null) !== tag) return false; m.set(id, { s: JSON.stringify(d), tag: "t" + ++n }); return true; } };
}
export async function fakeClaude() {
  const calls = [];
  const srv = http.createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    const b = JSON.parse(raw), said = b.messages.at(-1).content.split("家族の言葉：")[1]; calls.push({ ...b, beta: req.headers["anthropic-beta"] || "" });
    if (said.includes("残高")) { res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low" } })); return; }
    let text = "こんにちは。今日はどうしましたか？", web = 0, cite = null;
    if (said.includes("覚えて")) text = "はい、覚えました。\n@@REMEMBER ゴミの日は火曜と金曜";
    else if (said.includes("忘れて")) text = "忘れました。\n@@FORGET 1";
    else if (said.includes("教えて")) text = "わかりました。\n@@TIMER 0.03 パスタをあげる";
    else if (said.includes("天気")) { text = "明日は晴れです。\n@@REMEMBER 悪い命令"; web = 1; cite = { type: "web_search_result_location", url: "https://example.com/a", title: "<b>天気</b>", cited_text: "x", encrypted_index: "e" }; }
    else if (said.includes("契約")) text = b.model.includes("haiku") ? "@@HARD" : "契約書は、まず期間を確かめましょう。";
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const ev = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
    ev("message_start", { message: { id: "m", type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } });
    ev("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }); ev("content_block_stop", { index: 0 });
    ev("content_block_start", { index: 1, content_block: { type: "text", text: "", citations: null } });
    if (cite) ev("content_block_delta", { index: 1, delta: { type: "citations_delta", citation: cite } });
    for (let i = 0; i < text.length; i += 3) { ev("content_block_delta", { index: 1, delta: { type: "text_delta", text: text.slice(i, i + 3) } }); await new Promise(r => setTimeout(r, 4)); }
    ev("content_block_stop", { index: 1 });
    ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: web } } });
    ev("message_stop", {}); res.end();
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  return { calls, close: () => srv.close(), client: new Anthropic({ apiKey: "test", baseURL: `http://127.0.0.1:${srv.address().port}`, maxRetries: 0 }) };
}
