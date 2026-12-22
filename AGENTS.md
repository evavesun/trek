# TREK 協作開發

此倉庫是 evavesun/trek。先讀取 [協作說明](docs/team-development.md) 及相關子目錄的開發說明。

- 從最新的 origin/main 建立個人功能分支，每次只處理一項需求。保留其他人的未提交修改。
- 在根目錄使用 Node.js 24.15 以上的 24.x 版，執行 npm ci --ignore-scripts、npm run dev:team。前端 5173 會代理後端 3001。只使用本機測試資料。
- 修改後先跑受影響的測試和 git diff --check。UI 文字請同步所有語系。提交前檢查暫存區是否含私人資料或秘密。
- 使用者授權推送時，推送自己的分支並向 evavesun/trek 的 main 建立 PR。提供變更、測試結果、測試站連結和對應的 commit SHA。
- 分支推送會更新共用測試站。外部 fork PR 僅執行測試。不要拿正式帳號登入測試站。
- 不要代替站主核准 production、改動 GCP 權限、重設正式資料或繞過保護。涉及相依套件、資料庫遷移或部署設定的變動，請在 PR 說明相容性與回復方式。
