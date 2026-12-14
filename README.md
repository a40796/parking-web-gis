# ParkGIS 停車場 Web GIS

Quasar + MapLibre GL JS 前端，Express + PostgreSQL/PostGIS 後端。車位資料來自交通部 TDX 運輸資料流通服務。

## 需求

- Node.js 20+
- PostgreSQL 14+ 並安裝 PostGIS

## 快速開始

```bash
npm install
npm --prefix backend install
npm --prefix frontend install

cp backend/.env.example backend/.env   # 填入資料庫與 TDX 金鑰
npm run db:init
npm run dev                            # API :3001，網頁 :9000
```

## 接上 TDX 真實車位資料

1. 到 <https://tdx.transportdata.tw> 註冊會員並登入。
2. 會員中心 → 資料服務 → API 金鑰，新增一組金鑰，取得 **Client Id** 與 **Client Secret**。
3. 填進 `backend/.env`：

   ```env
   TDX_CLIENT_ID=你的 Client Id
   TDX_CLIENT_SECRET=你的 Client Secret
   TDX_CITIES=Taipei,NewTaipei
   ```

4. 重新啟動後端。啟動後會：
   - 先抓一次各城市的停車場清單與即時剩餘車位；
   - 之後每 `TDX_SYNC_INTERVAL_SECONDS` 秒（預設 120）更新剩餘車位；
   - 每 `TDX_FULL_SYNC_HOURS` 小時（預設 24）重新抓停車場基本資料；
   - 該城市拿到真實資料後，移除同城市的示範資料（`KEEP_MOCK_DATA=true` 可保留）。

前端會在同樣的頻率自動重新查詢地圖。`GET /api/health` 可看到 TDX 資料筆數與最後一次同步結果。

沒有設定金鑰時，系統會載入約 40 筆示範停車場，「模擬更新」按鈕只會隨機變動剩餘車位。

可用城市代碼：`Taipei`、`NewTaipei`、`Taoyuan`、`Taichung`、`Tainan`、`Kaohsiung`、`Keelung`、`Hsinchu`、`HsinchuCounty`、`HualienCounty`。

## 測試

```bash
npm test   # 後端測試需要可連線的 PostGIS 資料庫
```
