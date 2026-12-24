# Jarvis（家のコンシェルジュ・サーバー版）

スマホのブラウザで合言葉を入れるだけで、声で話せるコンシェルジュ。使う人のClaudeアカウントは不要。

- `public/index.html` 画面。声の聞き取りと読み上げは、ブラウザの機能を使う
- `api/` 入口（login / state / ask）、`lib/` 中身
- 普段は Claude Haiku 5.5、難しい話だけ Claude Sonnet 5.6
- 家ごとの設定、記憶、利用回数は、非公開の Vercel Blob に保存。会話の文章は保存しない

## 設定（Vercel の Environment Variables）

`.env.example` を参照。キーと合言葉は GitHub に書かない。変えたあとは再デプロイが必要。

## 試作の制限

- 会話は全体で月1,500回まで（Blob の無料枠が月2,000回の書き込みまでのため）
- 実際の課金はしない。料金の画面は計算だけ
- Vercel の Hobby プランは個人・非商用向け。お客様に売る前に、有料プランか別のサーバーへ移す

## テスト

`npm install && npm test`
