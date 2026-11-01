# GCP 旅遊站部署與還原

狀態：2026-10-31 已上線。使用者已登入，行程、照片、Google 評分、儲存及重新整理驗證通過。官方 Wrangler 部署工具已回覆 Successfully logged out。

正式網址：[開啟旅遊站](https://trek-osaka.evavesun.workers.dev)

## 5.1.0 本機升級

本機升級目標為 `5.1.0+osaka.1`，官方程式來源為 `v5.1.0`（`dc36c21c08f681fd2806764fad8e17b270f6f175`），升級前程式為 `71ab278`。使用 `codex/upgrade-trek-5.1.0` 分支，以 5.0.1 官方基底三方套用更新，保留原有的地點詳情、地圖標記、Google Maps 新分頁與手動交通紀錄。

已知：升級前已備份 SQLite、金鑰、上傳檔案、前端與 Compose。獨立資料副本已用官方 5.1.0 ARM64 映像完成資料庫遷移，完整性正常；2 名使用者、1 趟旅行、94 個含座標地點、5 天及 3 筆預訂均保留。新增 3 個社群地點來源／發送表，發送佇列為空，未同意社群分享，Google 照片開關 `places_photos_enabled=false` 也原樣保留。已知：23 份檔案、1,237 項前端相關測試及 Vite 正式建置通過，遷移副本的 10 類既有資料逐筆核對完全一致。已知：完整 production TypeScript 檢查通過，主要本機站已切換官方 5.1.0 後端與 `5.1.0+osaka.1` 客製前端。切換前再做冷備份，切換後 10 類既有資料逐筆雜湊完全一致，原加密與登入金鑰未變。手機已確認更新安裝說明、原 22 分鐘交通連線、Google Maps 新分頁屬性，以及景點詳情的 Google 評分、營業時間與附授權來源的網路照片。已知：桌面已從白鬚神社地圖圖標開啟詳情，新增地點搜尋「大阪城」成功回傳結果後取消，沒有新增測試地點；手機／桌面相關主控台無錯誤。暫時的編譯記憶體調整已復原，隔離測試站已停止。待驗證：其他瀏覽器及更多輸入組合。風險：5.1.0 同時更新後端 API 與前端，不能只替換前端檔案。

一般建置設定已對齊 5.1.0；雲端尚未部署。`update_frontend.sh` 與 `update_frontend_delta.sh` 是舊 5.0.1 的一次性更新腳本，版本檢查刻意保留，不能用於這次 5.1.0 升級。未來雲端更新須先另建與驗證 AMD64 5.1.0 映像，再更新執行環境與前端。

## 目前部署限制與本機預覽

使用者要求將後續修改累積在本機，全部完成後再一起上雲端。在使用者明確要求整批上線前，不執行雲端程式更新。雲端仍為 `5.0.1+osaka.map.2`；本機目前為 `5.1.0+osaka.1`；先前 `5.0.1+osaka.manual.3` 的客製功能均已帶入，升級狀態見上方紀錄。

本機預覽已啟動於 `http://localhost:4181`，另提供 `http://localhost:4183` 的乾淨前端入口；兩個埠連到同一個容器與同一份資料庫，避免舊 PWA 快取造成版本誤認。Compose 與獨立資料位於 `private/local-preview/`，不覆寫舊 `local-osaka/state/`。資料源為雲端原生備份 `backup-2026-10-31T13-58-40.zip`，解包後 SQLite 完整性與 94 / 94 筆座標已核對，搭配原金鑰副本。本機測試不回寫雲端；之後只部署程式，不把本機測試資料庫反向覆蓋到正式站。備份後的雲端資料更動不會自動同步至本機。

已知：本機健康檢查正常。手動交通連線相關 348 項測試經分批驗證通過；手機版已實測儲存、修改分鐘與距離、清空距離、重新載入、取消／重新啟用行程連線，桌面版已核對摘要及點擊開啟原紀錄。測試使用獨立資料庫，測試容器與分頁已停止／關閉，未把測試紀錄複製到主要本機站。主要本機站既有的 22 分鐘電車紀錄已在實際行程摘要顯示，保留使用者新增資料。手動交通連線版的 production TypeScript 檢查通過。Google Maps 按鈕追加版另有 211 項相關測試與 Vite 正式建置通過；已用 IAB 驗證 654 × 779 手機版及 1440 × 900 桌面版的編輯按鈕、手機詳情按鈕與安全新分頁屬性，實際點擊後原頁保留，Google Maps 新頁的座標及大眾運輸模式正確。Browser plugin 未提供，改用 CUA 的內建瀏覽器。新版前端 index-CIAZhQIs.js、頁面非空、無框架錯誤遮罩及相關主控台錯誤均已核對。已知：追加版 production TypeScript 檢查通過。待驗證：其他瀏覽器與更多地點組合。風險：Google Maps 會將座標顯示為附近的地點名稱，查詢前仍須核對目的地。

此次交通流程採零 API 費方案：在自動介面選起訖地點後開啟 Google Maps 的公開 directions URL，再將使用者自己填入的交通安排存為一般可編輯預訂。Google Maps URL 不帶非官方日期參數；出發日期及時間由使用者在 Google Maps 內選擇。日本地點選單使用已儲存地點，不呼叫交通搜尋或站點定位 API。未申請或接入 NAVITIME。

本機新增手動大眾運輸連線：使用既有預訂的 `metadata.manual_transit` 保存分鐘、可選距離及相鄰 assignment ID，不需更動伺服器資料表。行程與路線計算排除這筆額外預訂列，改在同日、同方向、相符座標的景點連線呈現；單一可辨識配對會綁定 assignment ID，重複配對不猜測。手動連線不呼叫道路路由器，地圖只保留兩點直線，不聲稱是實際鐵道或公車路徑。點擊連線可修改原紀錄；取消「在兩個地點之間顯示」後恢復一般路線估算，紀錄仍保留在交通頁。

新增查詢按鈕使用 Google Maps 公開網址與新分頁，保留來源備註。編輯時依目前起訖地點計算網址，已儲存紀錄依 endpoints 重建，避免變更地點後仍開啟備註中的舊網址；不將任意備註內容當作按鈕目的地。

### 可遷移原則：客製站的版本升級

**洞見：** 客製站升級須同時對齊官方程式、執行映像、資料遷移與客製行為；版本字串改變不能代替功能與資料驗證。先從 Git 檔案清單定位實際變更，再執行指令，避免用猜測的路徑展開 shell glob。
**適用情境：** 由上游專案衍生、同時保存本機資料及私有設定的網站。
**反例：** 無狀態、沒有客製且可直接重新建立的範例環境，可依官方既有自動部署流程更新。
**來源：** 採用三方整合、不可變版本與資料副本演練的通用升級做法；驗收覆蓋資料完整性、偏好設定及各讀取畫面。

### 可遷移原則：驗證資料的使用畫面

**洞見：** 表單成功保存只是中間結果；必須追蹤「輸入 → 保存 → 畫面取用 → 更新 → 重新讀取」，確認使用者實際依賴的摘要讀取同一份資料。單一資料來源可避免獨立表單與行程摘要各自顯示不同數字。
**適用情境：** 同一筆資料出現在清單、詳情、時間軸、地圖或其他摘要時。
**反例：** 使用者明確需要互不覆蓋的獨立預估方案時，應保留各自來源與標示。
**來源：** 多個衍生畫面的資料缺漏反覆出現，顯示驗證容易停在寫入端。機制修正是將各讀取端加入驗收路徑，使用共用資料來源、邊界配對測試與重新整理驗證。此原則符合單一資料來源與端到端使用情境驗證；只需獨立保存草稿時不強制聯動。

NAVITIME 的 [RapidAPI 條款第 4、5 條](https://api-sdk.navitime.co.jp/api/specs/description/rapid_tou.html) 限制起終點來源並禁止保存提供的資料，不適合此專案的「查詢後保存、手動更新」需求。資料供應商選型應先核對地區涵蓋、回傳內容、保存／重用權利及費用，再提出替換建議；先以實際使用流程比對，不能將消費者 App 功能視為 API 授權。

## 現有資源

| 項目 | 設定 |
| --- | --- |
| 專案 | TAROT / `tarot-501513` |
| VM | `trek-osaka` / `us-west1-b` / `e2-micro` |
| 系統 | Debian 12、AMD64，30 GB `pd-standard`，2 GB swap |
| 固定 IP | `35.212.151.32`，保留位址 `trek-osaka-ip`，Standard Tier |
| 網路 | 獨立 VPC `trek-osaka-network`，子網路 `trek-osaka-us-west1` |
| 管理入口 | IAP SSH、OS Login；SSH 僅接受 IAP 來源 |
| 應用程式 | `/opt/trek-osaka`，只監聽 `127.0.0.1:4180` |
| HTTPS 入口 | Worker → `https://trek.35.212.151.32.sslip.io` → Caddy → TREK |
| Worker | `trek-osaka`，版本 `cda7f2c5-e93f-4237-af95-518969a384c1` |
| 資料 | SQLite 與 uploads；保留原有帳號、密碼及金鑰 |
| 保護 | VM 刪除保護、磁碟不隨 VM 自動刪除、無服務帳戶權限 |

Caddy 公開 80/443，但缺少 Worker 轉接密鑰的來源請求回覆 403。密鑰只放在 Worker Secret 和 VM 私人環境檔，不寫入 Git、URL 或日誌。公開入口使用 Secure Cookie、HTTPS、固定來源及登入驗證；Worker 不接受任意代理目標。

舊的 4180 本機容器已停止，原始資料和舊網站資料仍保留。目前 4181／4183 為同一份本機測試副本；正式資料仍以雲端站為準，本機功能調整依使用者指示累積，等待整批部署。

## 已完成的驗證

- 公開健康端點 HTTP 200、TLS 驗證通過；未登入讀取行程 HTTP 401；HTTP 入口轉向 HTTPS。
- 來源端未帶轉接密鑰 HTTP 403、TLS 驗證通過。
- 資料庫完整性檢查通過，保留 94 個地點、5 天、21 筆安排、15 項行李清單及 2 段住宿。
- 使用者親自使用原密碼登入。實際勾選一個行李項目，另一分頁同步更新，重新整理後仍保留；驗證完成已還原原勾選狀態。
- 原有行程照片、匯入的說明與參考連結可讀取。大阪城詳情顯示 Google 評分及評論數，五張 Wikimedia 照片全部載入，保留作者與授權來源，未使用 Google Photo API。
- 初次免費照片來源曾暫時回傳空資料，已僅使該筆空的衍生快取失效並重新抓取；未刪除地點或行程。
- Linux bind mount 權限已依官方 node 帳號設為 UID/GID 1000。應用程式穩定回覆健康、沒有持續重啟；當下約 263 MiB，這不代表高峰容量保證。
- 本機搬移測試 3 項、Worker 轉送測試 5 項通過；Caddy 設定語法驗證通過。AMD64 映像與快照的傳輸雜湊一致。

## 備份與還原

管理頁已啟用每日 02:00 Asia/Tokyo（台灣 01:00）備份，保留 7 天。已手動建立並下載第一份備份，ZIP 與 SQLite 完整性檢查通過。尚未等到第一次排程執行；每日備份保存在同一 VM，沒有自動異地備份。

本機私人資料在本目錄 `private/`，已被 Git 忽略，目錄權限 0700、敏感封存權限 0600：

| 檔案 | 用途 |
| --- | --- |
| `cloud-backup-2026-10-31.zip` | 上線後建立的初次備份，尚未補齊位置 |
| `cloud-backup-geocoded-2026-10-31.zip` | 補齊位置後的原生備份；ZIP 與 SQLite 完整性通過，94 / 94 筆有座標 |
| `cloud-restore-keys.tar.gz` | 與搬移資料一致的 `.env.runtime`、`.encryption_key`、`.jwt_secret`；已逐檔核對 |
| `trek-final-state.tar.gz`、`final-state/` | 停止本機寫入後的原始搬移快照，含原金鑰與檔案雜湊清單 |
| `trek-osaka-amd64.tar.gz` | 已測試的 AMD64 程式映像，不包含行程與執行階段金鑰 |

**這版 TREK 5.0.1 實際產出的原生 ZIP 沒有包含加密金鑰或環境設定，必須與金鑰封存一起保存。** 不可只拿 ZIP 就視為完整還原套件。此處已檢查 ZIP 的實際內容，而非依賴其他版本的註解。

Cloud Shell 的 `/home/evavesun/trek-runtime-keys.tar.gz` 另保留完整的 VM 環境檔、金鑰、Compose 及 Caddy 設定，權限 0600。Cloud Shell 顯示下載成功，但尚未確認該完整封存落到本機；本機上述三個原始金鑰檔已另外封存，不依賴該下載。

還原至新主機時：

1. 先保留目前資料及金鑰，不覆寫唯一副本。載入同版本 AMD64 程式映像。
2. 在尚未啟動應用程式時，使用雲端 ZIP 還原資料庫與上傳檔案，再放回相符的三個金鑰／環境檔；不要重新產生加密金鑰或重置帳號。
3. 使用本目錄 Compose、Caddy 與 Worker 設定。若無完整 VM 設定封存，重建公開主機名與 HTTPS 設定，並產生新的隨機轉接密鑰，同步更新 Worker Secret 和 VM `.env.edge`。
4. 專用 state 目錄設為 UID/GID 1000，私人環境檔權限 0600。先檢查 SQLite 完整性及資料筆數，再啟動服務。
5. 如果 IP 或來源主機改變，更新 Caddy 憑證、Worker 固定來源及防火牆，維持憑證驗證。驗證登入、照片與實際儲存後才切換使用。

日後可從管理頁定期下載新的備份至 VM 以外的私人位置。金鑰更動時也必須更新配套封存。未執行破壞性的整機災難還原演練。

## 維護與重新部署

目前已部署，不要再執行 `provision.sh --apply` 建立第二套資源。不帶 `--apply` 為唯讀檢查；腳本不自動變更 IAM。

- 程式更新先在本機建置 AMD64 映像並驗證，不在微型 VM 建置。`export_image.py` 直接串流壓縮並檢查空間，避免大型未壓縮中間檔。
- 搬移快照用 `package_state.py` 的 SQLite 備份 API，不直接複製使用中的 WAL；最後搬移前停止寫入。
- `install_runtime.sh` 為首次安裝，拒絕覆寫既有 state；不要用它當作目前主機的更新指令。
- VM 的 `/opt/trek-osaka` 為 root 私人目錄，登入帳號不直接 `cd`。管理服務用 `sudo docker compose -f /opt/trek-osaka/compose.yaml -f /opt/trek-osaka/compose.edge.yaml -f /opt/trek-osaka/compose.frontend.yaml …`。
- Worker 的 `wrangler.jsonc` 已填入正式固定來源，密鑰必須透過 Secret 配置；本地設定不含密鑰。
- 目前未設定自動程式升級。變更映像前先保留可回復的資料備份及舊映像。

## 成本與證據邊界

- **已知：** 實際 AMD64 VM、HTTPS、登入、資料讀寫、圖片、Google 評分及手動備份已驗證。Wrangler 已登出。沒有建立 Cloud SQL、Cloud NAT、負載平衡器或付費憑證。
- **推論：** 少量私人使用可先使用目前 e2-micro；啟動後的記憶體觀測不能代表匯入、備份或多人使用高峰。
- **待驗證：** 第一個每日排程備份、完整災難還原演練、長期負載與實際帳單。查核時未發現其他專案使用 Compute 免費額度，但帳務帳戶未來用量會變化。
- **風險：** 金鑰遺失會讓已加密設定無法解讀；1 GiB VM 高峰可能使用 swap；同機備份無法抵禦整台 VM 或磁碟遺失；免費 Worker、sslip.io DNS 及憑證服務各有限制。

依部署時官方費率，符合 GCP 免費額度時，VM 與 30 GB 標準磁碟可在額度內，IPv4 每小時 US$0.005，730 小時約 US$3.65／月。這是估算，非帳單上限；流量、Google API、超額用量及稅另計。免費額度按帳務帳戶合併。停止 VM 仍可能產生保留 IP、磁碟等費用。

## 地圖位置補齊與前端更新

2026-10-31 已使用現有 Google Places 搜尋 81 筆缺少位置的地點，逐項核對候選名稱、地址與原清單區域，補齊後為 94 / 94 個地點有座標。原有 13 筆座標保留，資料表筆數不變，完整性檢查通過。使用者選擇由原區域挑選未指定分店的連鎖店；41 筆名稱已標註分店，原收藏名稱與來源保留在備註。

補定位前的資料庫、搜尋結果、選擇計畫與套用稽核，保存在 VM 的 `/opt/trek-osaka/geocode/` 私人目錄。更新腳本只寫入仍缺座標且名稱未變的對應地點，保留原筆記及圖片。已補入 Google Place ID，使再次開啟詳情時可沿用原有評分與免費網路照片查詢流程。

前端第一版已通過 344 項相關回歸測試及正式程式型別檢查。修正收合日期時的全部地點標記、以實測詳情卡高度預留地圖空間，以及未定位提示。第二版 `5.0.1+osaka.map.2` 再將選取標記獨立於群組，保留真實座標，避免密集群組展開後把標記推到工具列下；收藏標記亦優先顯示於網路景點之上。第二版 267 項地圖測試、正式建置與正式型別檢查已通過，包含真實 Leaflet 的 60 個密集位置回歸案例。雲端目前使用第二版；健康檢查與資料庫完整性通過，仍為 94 / 94 筆有座標。實際以使用者回報的 869 × 984 畫面驗證 LOFT、白鬚神社、全部日期收合及上方景點／餐廳搜尋：選取圖標在詳情卡上方、位於畫面內，且通過游標命中檢查。驗證期間未發現新的前端警告或錯誤，已恢復一般視窗尺寸。

前端套件為 `private/trek-map-frontend.tar.gz`，SHA256 `5dbba6f8371e5021455bf81089b24e9a37f3e2765a7a981d7939d5606dc8e0ce`。它只含靜態程式，沒有執行階段金鑰。請搭配目前原始碼中的 `update_frontend.sh` 使用該套件。它先備份資料庫，再建立 `compose.frontend.yaml`，將已建置的 public 與 VERSION 唯讀掛載到既有 AMD64 容器。健康檢查失敗時回復前端設定。原始 `compose.yaml` 繼續使用 `trek-osaka:5.0.1-gcp`；維護正式服務時須同時帶上 `compose.edge.yaml` 與 `compose.frontend.yaml`。VM 不執行 npm 建置。

補齊位置後另建立並下載 `backup-2026-10-31T13-35-10.zip`，私人副本為 `private/cloud-backup-geocoded-2026-10-31.zip`；實際解開後的 SQLite 完整性通過，94 筆地點均有經緯度。仍須搭配既有金鑰封存還原。

第二版差異套件為 `private/trek-map-delta.tar.gz`，SHA256 `9928e794a70eeeb22640ca467917c51cc298f16dca1e18695f4f3b563e1d32e4`，搭配 `update_frontend_delta.sh`，只適用於已驗證的第一版。腳本核對套件及 204 個差異檔案雜湊，保留第一版及舊頁面需要的靜態檔案，再切換唯讀掛載；不變更行程資料或金鑰。還原新主機時須同時保留原映像、第一版完整前端、第二版差異套件及 Compose 掛載設定。

核對分店位置時，另參考 [La Collina 官方交通資訊](https://taneya.jp/la_collina/info/access/)、[琵琶湖 Terrace 官方交通資訊](https://www.biwako-valley.com/tips/biwako_terrace/index.html)、[天山官方店址](https://tempura-tenzan.com/)、[利久阿倍野店官方資訊](https://corp.rikyu-gyutan.co.jp/shop/rikyu/158/)、[PEANUTS Cafe 大阪官方資訊](https://www.peanutscafe.jp/shoplist/osaka/) 及 [梅田 LOFT 官方資訊](https://www.loft.co.jp/shop_list/detail.php?shop_id=143)。LOFT 使用搬遷後的阪神梅田本店 6 樓地址。

## 日本大眾運輸查詢限制

Google 官方 [FAQ 的 Transit coverage](https://developers.google.com/maps/faq) 明確排除日本的 Transit partners。Google Maps 網站／App 可用的日本乘車查詢，不代表 Routes API 有同樣資料。使用中的 Google provider 對日本路段可能成功回應 HTTP 200，但 routes 為空；不可把這種空結果當成沒有實際班次，或靠重試、改日期就能修好。

另有獨立限制：[Transit 時間範圍](https://developers.google.com/maps/documentation/routes/transit-route) 為目前時間前 7 天至後 100 天，實際時刻仍依資料來源；TREK 的 Google provider 亦會排除純步行結果。日本的乘車規劃須使用 Google Maps 網站／App 或另接有日本授權資料的供應商。沒有更換現有 provider，也未宣稱恢復自動乘車搜尋。

## 可重用的驗證原則

搬移有狀態容器須同時確認架構、SQLite 一致性、原金鑰、持久化檔案、原生 UID/GID 與 HTTPS 來源，並在實際目標系統驗證一次寫入及重載。Docker Desktop 的掛載行為無法取代原生 Linux 權限驗證。

備份驗證應檢查實際封存內容、資料庫完整性及必要金鑰，而非只看工作成功或 ZIP 可開啟。這符合還原導向的備份驗證：檔案完整性是必要條件，完整還原演練才證明復原能力；本次沒有聲稱完成該演練。

地圖資料匯入須分別驗證座標完整性、篩選狀態、群組行為與標記是否真的可點選。清單有資料、標記存在於 DOM，都無法證明使用者看得到或點得到。以資料不變量、真實地圖回歸測試及實際畫面命中測試交叉驗證；縮小地圖時正常的群組數字不等同漏掉地點。

外部路線服務須分開確認產品介面與 API 的地區授權、時刻資料範圍，以及本機篩選語意。以近期且確實需要搭車的路段作對照，交叉核對上游 HTTP 狀態、原始 routes 與顯示結果；HTTP 200 或地點評分成功，不能代替乘車資料可用性的驗證。

## 官方參考

- [GCP 免費額度](https://docs.cloud.google.com/free/docs/free-cloud-features#compute-engine)
- [GCP IPv4 費率](https://cloud.google.com/vpc/network-pricing#ipaddress)
- [Docker Debian 安裝](https://docs.docker.com/engine/install/debian/)
- [Cloudflare workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [Cloud Shell 指定檔案下載](https://docs.cloud.google.com/shell/docs/using-cloudshell-command)
