# GitHub App Worker - PR自動コメント

Cloudflare Workers + Hono で動く GitHub App。

**機能:** PRがオープンされたら「レビューします！」とコメント

## デプロイ手順

### 1. GitHub App を作成

https://github.com/settings/apps/new

**設定:**
| 項目 | 値 |
|------|-----|
| GitHub App name | 好きな名前 |
| Homepage URL | `https://github.com` |
| Webhook URL | デプロイ後に入力 |
| Webhook secret | 適当な文字列（メモしておく） |
| Repository permissions | Contents: Read, Pull requests: Read & Write |
| Subscribe to events | Pull request |
| Where can this GitHub App be installed? | Any account |

**作成後:**
1. **App ID** をメモ
2. **Generate a private key** をクリック → `.pem` ファイルをダウンロード

### 2. Wrangler ログイン

```bash
cd /config/.openclaw/workspace/project/github-app-worker
npx wrangler login
```

### 3. デプロイ

```bash
npm run deploy
```

デプロイ完了時に表示されるURL（`https://github-app-webhook.<subdomain>.workers.dev`）をコピー。

### 4. Secret 設定

```bash
# App ID
npx wrangler secret put GITHUB_APP_ID
# 入力: メモしたApp ID

# Private Key
npx wrangler secret put GITHUB_APP_PRIVATE_KEY
# 入力: .pemファイルの中身をそのまま貼り付け
```

### 5. GitHub App に Webhook URL を設定

GitHub App 設定ページに戻って：
- **Webhook URL** に Worker の URL + `/webhook` を入力
  - 例: `https://github-app-webhook.xxx.workers.dev/webhook`

### 6. インストール

GitHub App 設定ページの **Install App** から、リポジトリにインストール。

---

## 動作確認

1. インストールしたリポジトリでPRを作成
2. 自動でコメントが投稿される 🎉

```
## 🎋 レビューします！

ありがとうございます。確認いたしますね。

---
*このコメントは GitHub App によって自動送信されました*
```

---

## ローカル開発

```bash
npm run dev
# http://localhost:8787 で起動
```

**注意:** ローカルテストには `.dev.vars` ファイルが必要：

```
GITHUB_APP_ID=your-app-id
GITHUB_APP_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n..."
```

---

## ログ確認

```bash
npm run tail
```

---

## トラブルシューティング

**コメントが投稿されない場合:**

1. ログを確認: `npm run tail`
2. GitHub App の権限を確認（Pull requests: Write）
3. Secret が正しく設定されているか確認
4. Webhook URL が正しいか確認

**Private Key エラー:**

```bash
# 確認
npx wrangler secret put GITHUB_APP_PRIVATE_KEY
```

入力時、改行を `\n` に変換せず、そのまま貼り付けてください。
