# 站主操作說明

開發者請看 [協作流程](../../docs/team-development.md)。正式站使用主機現有的執行映像與持久資料。測試站使用同一映像及不同的程式掛載，暫存資料在記憶體裡。

## 日常審核

1. 在 [Actions](https://github.com/evavesun/trek/actions/workflows/trek-delivery.yml) 選擇 main 上對應的 commit。檢查 PR 差異、其他 CI 警告與 Deploy staging 的結果。網站為共用預覽，請核對最後成功部署的版本。不要在預覽環境輸入任何私人資料。
2. 若要發布，點選 Review deployments，勾選 production 並核准。只有站主可以核准。這個動作會讓工作流程自動切換正式版本，期間正式程式有短暫停機。若不要上線，請拒絕，讓後續 main 執行紀錄繼續。
3. 上線前會比對目前的 main、執行編號、嘗試次數和完整 SHA，並確認該批產物已通過 staging 健康檢查。已過期的 main 或缺少產物時拒絕執行。需要更新產物時，請在最新 main 的 push 工作流程使用 Re-run all jobs，並且重新審核。
4. 部署後確認 production 步驟與網站健康，再開無痕視窗確認版本及主要功能。不要以測試資料覆蓋正式站。

## 安全邊界

- 主機不接受 CI 提供的 shell 指令、Dockerfile、Compose 設定或任意檔案路徑。只接受本倉庫指定流程的短效 GitHub OIDC 身分，服務端以固定發行者、簽章、受眾、環境和分支驗證。
- 測試站執行的是協作者提交的程式，只有可信任的人員應有寫入權限。外部 fork 僅測試。測試環境限制 CPU、記憶體與網路，仍與正式站共用作業系統與實體資源。若懷疑有異常，先停用 staging。
- 安裝程式只供管理者在指定主機操作。主機程式不會隨 Git 推送自行更新。密碼、驗證檔、資料庫、備份、日誌與環境檔請保留在版本控制以外。更換測試入口密碼時應另行產生 bcrypt 驗證檔。
- GitHub production 保護規則與主機驗證必須同時保留。不可刪除環境或解除審核，刪除後同名環境可能重建且失去規則。若需維護，請先停止主機接收服務。

## 更新執行套件

主機會拒絕未核准的 `package-lock.json`。本次修補沿用既有映像，由主機唯讀掛載已驗證的伺服器與共用套件。過期的測試收據無法用來發布舊套件。

1. 站主先審查套件差異，核對 `prepare-runtime.sh` 的四個檔案摘要、`receiver.py` 的鎖定值和前一版的摘要。執行 `python3 -m unittest discover -s gcp-osaka/delivery` 驗證部署限制。
2. 在主機確認剩餘容量，核對腳本和接收程式的 SHA-256。以 `sudo bash prepare-runtime.sh <完整提交雜湊>` 建立獨立目錄。安裝使用 npm 鎖定檔並停用套件安裝腳本。
3. 確認新套件成功載入後，備份主機上的接收程式，再更新 `/usr/local/lib/trek-delivery/receiver.py` 並重啟 `trek-delivery`。重新執行測試分支的部署，驗證版本、登入與健康狀態。保留舊掛載供回復使用。
4. 只有通過正式審核的同一批產物才會在正式站切換套件。主機維護不會自動核准正式發布。

## 主機維護

以下指令須在站主自己的主機管理工作階段執行，協作者無須登入主機。

```sh
sudo systemctl status trek-delivery --no-pager
sudo journalctl -u trek-delivery -n 40 --no-pager
sudo docker stats --no-stream
sudo docker exec trek-preview cat /app/server/VERSION
sudo docker exec trek-osaka-gcp-app-1 cat /app/server/VERSION
df -h /opt
```

暫停接收部署時執行 `sudo systemctl stop trek-delivery`。若主機資源吃緊可執行 `sudo docker stop trek-preview`。兩者都不會主動關閉正式站。維護後用 `sudo systemctl start trek-delivery` 恢復，確認代理仍連到獨立測試網路，再重新推送測試分支或手動執行 staging。

## 回復與資料

- 測試站啟動失敗會嘗試啟動上一個成功的預覽。測試資料每次重建。
- 正式站會先檢查磁碟、停止應用程式，再備份程式掛載設定、資料庫目錄與上傳目錄。健康檢查失敗時，程式會嘗試還原原本設定與資料並留存失敗版本資料。若有異常，先檢查上述狀態與備份，不要重複啟動遷移。
- 若健康檢查已成功但事後發現功能錯誤，優先從 GitHub 建立 revert PR 重新測試與審核。資料庫已遷移時，須先確認向下相容和最新寫入的保存方式。正式備份由站主管理，需定期檢查可用磁碟。
- 重新建立 Caddy 容器或變更 Docker 網路前，管理者需重新核對代理與內部網路、閘道位址及 TLS。請勿在部署期間變更。
