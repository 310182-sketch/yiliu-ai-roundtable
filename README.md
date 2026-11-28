# 議流：多 AI 圓桌討論

公開網址：<https://310182-sketch.github.io/yiliu-ai-roundtable/>

Google sitemap：<https://310182-sketch.github.io/yiliu-ai-roundtable/sitemap.xml>

此網站透過 OpenAI 相容模型進行討論，預設使用 DeepSeek：

- API 網址：`https://api.deepseek.com/v1`
- 模型名稱：`deepseek-chat`

## 啟動

電腦需安裝 Node.js 18 或更新版本。在這個資料夾開啟終端機並執行：

```sh
node server.mjs
```

接著開啟 <http://127.0.0.1:8765>。也可以在 macOS 上雙擊 `啟動.command`。

## 公開網站的模型連線

公開網站不共用網站擁有者的 API 金鑰。每位使用者在網站輸入自己的金鑰；金鑰只留在目前分頁記憶體，瀏覽器會直接將請求送到所選模型服務。關閉或重新整理頁面後需重新輸入。DeepSeek 等支援瀏覽器跨網域連線的服務可直接使用。

## 本機版連接模型

1. 點網站右上方的「連接模型」。
2. 保留或修改 API 網址與模型名稱。
3. 貼上模型服務提供的 API 金鑰，按「儲存並測試連線」。

本機版的金鑰會保存在隱藏檔 `.roundtable-config.json`，不會傳回瀏覽器。請勿分享這個設定檔。若金鑰已儲存，之後修改網址或模型時可將金鑰欄留白。

四個角色會依序各呼叫一次模型，讓後面的角色能讀到前面的回覆。模型服務會依其方案計費。

## Google 搜尋

網站提供繁體中文頁面描述、搜尋摘要資料和 sitemap。Google 是否收錄及顯示排名由 Google 決定，可能需要一些時間。要追蹤收錄狀態並提交 sitemap，可在 Google Search Console 加入上述公開網址。
