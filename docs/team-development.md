# TREK 協作開發

這是 evavesun/trek 的協作流程。上游 liketrek/TREK 有自己的開發分支與貢獻規範。

## 第一次用 Codex 開發

請站主將你的 GitHub 帳號加為 Collaborator。讀取公開程式碼無須邀請，直接推送到這個倉庫需要寫入權限。請在自己的電腦登入 GitHub 與 Codex，使用 Node.js 24.15 以上的 24.x 版，並在全新的目錄執行以下指令。

```sh
git clone https://github.com/evavesun/trek.git
cd trek
git switch -c feature/my-change
npm ci --ignore-scripts
npm run dev:team
```

用 Codex 開啟 trek 目錄。瀏覽器前往 http://localhost:5173 ，選擇試用示範。開發用 SQLite 檔為 server/data/team-demo.db。請勿匯入正式資料、API 金鑰或私人行程。使用 Codespaces 時，建立環境後執行 npm run dev:team，開啟 5173 的私人轉送網址。使用者自行管理其 Codespaces 配額。

可交給 Codex 的指令範例：

> 請讀取 AGENTS.md，從最新 main 建立個人分支，完成我的修改與相關測試，將分支推至 origin，對 evavesun/trek 的 main 開 PR。確認 TREK delivery 的測試站部署結果，回報測試網址、版本與待驗證項目。請將 PR 留給站主合併，站主合併會啟動正式發布。

## 測試與發布

1. 推送至本倉庫的分支後，打開 [TREK delivery](https://github.com/evavesun/trek/actions/workflows/trek-delivery.yml)。檢查建置、測試及 Deploy staging。外部 fork 提出的 PR 僅執行檢查。
2. 成功後打開該次 staging 的 View deployment。入口帳密請私下向站主取得，進入後選用示範帳號。不要輸入正式站的密碼。測試站採用共用範例資料，每次重新部署會重設，示範模式也會定時清空資料。
3. 測試站共用一個網址。請在 Actions 確認最新成功的提交，避免把別人的更新當作自己的測試結果。需要重新測試某個分支時，從 Run workflow 選擇分支，手動執行只會更新測試站。
4. 在 PR 寫明功能、測試方式與風險。合併到 `main` 後，GitHub 會為合併後的提交重新建置和部署測試站。
5. **由 @evavesun 按合併**時，無論誰提出 PR，首次流程都會在確認合併紀錄、測試站健康、該提交的測試及安全掃描成功後自動發布正式站。若不想立即發布，請先保留 PR，等準備好再合併。
6. 其他人合併、直接推送、重新執行或無法確認合併者時，仍須 @evavesun 在 Actions 選擇 Review deployments，核對 `production` 和提交後手動核准。過期版本無法發布。需要重試時選擇 Re-run all jobs。手動 Run workflow 仍只更新測試站。

## 支援的更新

目前發布前端、後端及 shared 的編譯結果。主機固定使用已驗證的執行映像。若變更相依套件、基底映像、server/assets、wiki、資料庫遷移或部署程式，請先和站主確認相容性。更動 package-lock.json 會阻擋測試部署，需先更新執行映像與主機驗證值。測試容器無對外網路，無法驗證需要外部 API 或正式金鑰的功能。
