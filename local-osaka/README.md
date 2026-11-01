# TREK 大阪獨立站

此目錄以官方 TREK 5.0.1 Docker 映像為後端基底，加入本機前端修正，執行獨立新站。上層目錄保留對應版本的完整原始碼，原網站仍位於旁邊的 `travel` 目錄。

雙擊工作區的「啟動TREK新站.command」，開啟 http://localhost:4180 。帳號為 `eva@osaka.local`。首次密碼放在同目錄的 `LOGIN.txt`，完成首次登入後，請使用自己設定的新密碼；初始密碼將失效。密碼檔、加密金鑰和資料庫均已排除 Git，設定檔權限設為僅擁有者可讀寫。停止時可雙擊「停止TREK新站.command」。

容器只綁定 `127.0.0.1:4180`。從其他裝置或網際網路使用，需要另行部署；本機 HTTP 設定不可直接作為公開站設定。

## 已匯入內容

- 2027/5/25 至 5/29 的五天行程，共 21 個原始站點。
- 93 個地點，包含每日行程和備用地點。未定位或未確認分店者維持空座標。
- 15 項購物商品整併於「清單 → 待辦事項 → 大阪購物清單」，各商品的說明與來源保存在說明欄，可開啟編輯；不建立每日行程筆記。實際商店仍保留在地點及行程。
- 兩段住宿依各日最後一間飯店整理，涵蓋四晚；未自行填入入住或退房時間。
- 原站的標題、副標題、每日重點、參考連結、逐站筆記、固定時間和已明確選定的交通模式。
- 代表圖片保留外部網址及來源說明；本機參考圖複製至新站的 uploads/places/osaka-reference。
- 原站完整旅遊指南與參考頁保留於同一路徑的 guide.html、reference.html，包含飯店轉乘和步行插圖。

資料來源是 `travel/.local-state/plan.json` 的 revision 1，並合併 `travel/web/data.json` 的備用名單及代表圖片清單。這是本機最新儲存版，尚未與線上 R2 儲存版核對。原始匯入快照存於 `snapshots`，完整核對結果位於 `import-report.json`。

## 景點搜尋、網路照片與 Google 評分

已接上原網站使用的 Google Places 後端金鑰，僅存於被 Git 忽略的 `.env.local`，由容器的 `PLACES_API_KEY` 讀取。

在「地點」按「新增」，輸入店名或景點名稱並搜尋，再選取正確分店。地點詳細資料會顯示可取得的 Google 評分，以及 Wikipedia／Wikimedia Commons 的圖片。圖片保留作者、來源與授權連結；可自行選擇要使用的圖片，再儲存地點。

管理後臺 → 設定 → API 金鑰 → 該金鑰的用途：

- 地點照片：關閉，避免使用 Google Photo API。
- 地點詳情、地點自動補全、地點資訊補充：開啟。
- 僅使用 Google 搜尋：開啟，讓新搜尋結果帶有明確的 Google 地點識別。

以上開關存於 TREK 資料庫，重啟容器後會保留。照片使用公開網路來源；小店不一定有可用照片，找不到時仍可上傳自己的圖片。Google 搜尋、評分及詳細資料查詢仍依 Google Maps Platform 帳戶的用量計費。

已用大阪城驗證 Google 搜尋、評分、網路照片及來源／授權顯示。既有收藏尚未逐一重新配對 Google 分店，需編輯時搜尋並確認正確結果，避免同名分店誤配。

### 儲存後的詳情

手機與桌面詳情均使用儲存的 Google／OSM 地點識別，重新載入搜尋時使用的外部資料。即使新增時沒有選擇封面，詳情仍會列出可用網路照片、評分與介紹；來源、作者與授權連結保留。這些查詢結果不會取代使用者自行輸入的描述或筆記。

前端修正位於 `SavedPlaceDetails.tsx`、`PlaceDetailsColumn.tsx`，由 `local-osaka/Dockerfile.client` 建置為 `trek-osaka:5.0.1-details`。建置只複製前端產物到官方後端，保留既有資料庫與上傳目錄。修改前端後執行 `docker compose -f local-osaka/compose.yaml up -d --build`。

本機修正版標示為 `5.0.1+osaka.details.1`，前後端版本一致，讓 PWA 能辨認更新。建置包含 62 項相關回歸測試與 `client/tsconfig.production.json` 定義的正式程式型別檢查；Docker 約 4 GB 記憶體環境的 Node 上限設為 2560 MB。包含全站所有測試原始碼的型別檢查未完成，不列入通過項目。

驗收需完整走過「搜尋 → 新增／儲存 → 關閉 → 開啟詳情 → 重新整理 → 再開啟」，並核對無封面、資料缺少及不同景點之間的狀態切換。只看到搜尋預覽，不足以確認儲存後的閱讀體驗。

## 尚待處理

- 原站客製的交通參考日期與時程最佳化功能尚未移植。TREK 有自己的路線功能，不能據此視為相同功能。
- 外部代表圖片可能失效，亦未保證是目前選定分店的照片。
- 未確認的行程資訊繼續保留在筆記中，須依正式訂房、行程與交通資訊核對。

## 維護

### 舊購物資料搬移（5.1.0）

`move_shopping_to_lists.py` 預設只預檢。停下目標 TREK 容器後，對該實例的資料庫執行：

```sh
python3 local-osaka/move_shopping_to_lists.py /path/to/travel.db --trip-id 1
python3 local-osaka/move_shopping_to_lists.py /path/to/travel.db --trip-id 1 --apply --backup-dir /path/to/private/backups
```

腳本先製作 SQLite 備份，再於單一交易將「購物商品｜」筆記與一對一同名的「大阪購物清單」行李項目整併為待辦事項。名稱、說明、來源、順序與勾選狀態保留；非商品筆記、自行新增的清單、商店與行程不受影響。重跑不重複新增；名稱歧義、已有同名待辦、行李分配／數量／隱私等無法完整轉換的設定會停止，不丟棄額外資料。完成後重啟容器並重新載入頁面，於「清單 → 待辦事項」查看。回退時先停站，再由備份還原資料庫；還原會回到備份時間點，須先另存後續修改。

新的匯入直接建立含說明的購物待辦，不再寫入第三天。舊匯入 journal 僅供歷史核對，不可重播；搬移後的實例應用上述預檢與實際清單頁核對，不套用舊行李 ID 驗證。此搬移目前只套用主要本機站，雲端需另行安排。

### 行程筆記分類

主要本機站其餘 18 則匯入筆記亦已整理：14 則併入 7 個既有地點的備註（機場、兩間飯店、USJ、Alpen、下午茶店、集合地點），保留日期、原標題與完整內容。4 則沒有明確地點的餐食安排、回程提醒與旅遊指南移至「清單 → 待辦事項 → 行程參考與提醒」。地點原備註、商品清單、行程站點、時間、交通與座標均保留；計畫頁不再含這 18 則獨立筆記。

`move_day_notes.py` 接收人工核對的私人 JSON 對照表（`trip_id`、`notes`，每筆含 `note_id`、原值 `source`、帶日期的 `title`、完整 `body`，以及 `place_id` 或 `category`）。同樣先停站、預檢、備份與單一交易搬移：

```sh
python3 local-osaka/move_day_notes.py /path/to/travel.db /path/to/private/notes-plan.json
python3 local-osaka/move_day_notes.py /path/to/travel.db /path/to/private/notes-plan.json --apply --backup-dir /path/to/private/backups
python3 -m unittest discover -s local-osaka -p test_move_day_notes.py
```

來源筆記若已被使用者修改、目的地屬於其他旅行、目的清單衝突或地點備註超過 API 的 2000 字限制，交易會中止。重跑需能驗證目的內容已存在，否則不把來源缺漏當作成功。6 項測試涵蓋完整內容與連結、重跑、跨旅行、內容截短、長度限制與中途失敗整筆回退。新的原始資料匯入仍需重新核對筆記的語意歸屬，不能直接沿用此實例的 ID 對照表。

### 可遷移原則：按資料用途選擇容器

**洞見：** 匯入時先區分地理位置、行程事件與商品清單，再確認目的欄位能完整保存內容；不能為保留說明而把商品變成每日行程。搬移採「先驗證目的內容，再移除來源」的交易，保留備份與重跑安全性。
**適用情境：** 異質資料匯入與欄位能力不同的系統搬移。
**反例：** 實際商店或有固定時間的購物活動仍屬地點／行程；獨立商品不因此成為景點。
**來源：** 商品說明曾因行李欄位不足而另存行程筆記。缺少的檢查是「目的頁面是否符合內容用途且可完整閱讀」。此修正對照領域分類、單一資料來源及交易式資料搬移：核對清單與計畫兩個閱讀端，並以資料副本確認內容、無關資料及重跑結果。

在 `trek-osaka` 目錄執行：

```sh
docker compose -f local-osaka/compose.yaml up -d
docker compose -f local-osaka/compose.yaml stop
python3 local-osaka/import_itinerary.py --verify-local
```

`--verify-local` 以唯讀資料庫快照對照原始匯入內容，不需要密碼。若之後在 TREK 編輯行程，出現差異屬正常。也可使用 `--verify` 經 HTTP API 核對，初始密碼失效後會在互動終端要求輸入目前密碼，且不會儲存。匯入程式的記錄可續跑，不會因重跑而重複新增相同項目；來源內容改變時會停止，避免覆蓋新站的編輯。

備份前先停止容器，再將 `state`、`.env.local`、`LOGIN.txt` 及 `snapshots` 一起複製至私人備份位置。保留 `.env.local` 的加密金鑰，才能還原加密設定。不要將上述檔案加入 Git 或分享給他人。

TREK 採 AGPL-3.0；授權全文位於上層的 LICENSE。公開部署或分發修改版本前，需依授權提供對應原始碼與聲明。
