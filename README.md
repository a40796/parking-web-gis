<div align="center">

# 🅿️ ParkGIS · 即時停車地圖

**打開地圖，就知道哪裡還有車位。**

串接交通部 TDX 即時資料，在一張互動地圖上查看停車場剩餘車位、費率與路線，
並用 GIS 空間分析找出離目的地最近、最划算的停車選擇。

### 👉 [立即體驗 parking.kansoapp.org](https://parking.kansoapp.org) 👈

![Live](https://img.shields.io/badge/demo-online-16a34a?style=flat-square)
![TDX](https://img.shields.io/badge/data-TDX%20即時車位-0ea5e9?style=flat-square)
![Vue](https://img.shields.io/badge/Vue%203-Quasar-42b883?style=flat-square&logo=vuedotjs&logoColor=white)
![MapLibre](https://img.shields.io/badge/MapLibre%20GL-Turf.js-396cb2?style=flat-square)
![PostGIS](https://img.shields.io/badge/PostgreSQL-PostGIS-336791?style=flat-square&logo=postgresql&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-全端-3178c6?style=flat-square&logo=typescript&logoColor=white)

<img src="docs/screenshot.jpg" alt="ParkGIS 台北市即時停車地圖" width="100%">

</div>

---

## ✨ 為什麼用 ParkGIS

繞了三圈還找不到車位？ParkGIS 把全台北 **1,700+ 座停車場** 的即時剩餘車位放在同一張地圖上，每 2 分鐘自動更新。出門前看一眼，直接開到有位子的地方。

## 🚀 主要功能

| | 功能 | 說明 |
|---|---|---|
| 🟢 | **即時剩餘車位** | 串接交通部 TDX 運輸資料流通服務，背景每 2 分鐘同步，綠／橘／紅一眼看出空位、將滿、已滿 |
| 🗺️ | **互動式地圖** | MapLibre GL 向量地圖，大量場站自動聚合，街道圖與衛星影像一鍵切換 |
| 📍 | **空間查詢** | 全域、目前視窗、以任意點為中心的環域搜尋（半徑可調），或直接在地圖上畫多邊形框選 |
| 💰 | **停車費試算** | 輸入預計停車時數，每座停車場直接算出預估費用，可依「推薦／距離／最省／空位」排序 |
| 🔎 | **進階篩選** | 費率上限、車輛限高、充電樁、身障車位、24 小時營業、停車場類型 |
| 🧭 | **雙段路線規劃** | 開車到停車場 ＋ 步行到目的地，一次算出總時間與路線 |
| 🔍 | **地點搜尋** | 搜尋地標、商圈或地址，地圖立即飛到該處並列出附近停車場 |
| 🌐 | **OSM 探索** | 從 OpenStreetMap 即時補充目前畫面內的停車場 |
| 🧩 | **GIS 圖層管理** | 匯入自訂 GeoJSON 圖層（行政區、商圈範圍等），調整顏色與透明度；查詢結果可匯出 GeoJSON |
| 📱 | **手機友善 / PWA** | 響應式介面，手機上以底部抽屜操作，可安裝到主畫面 |

## 🏗️ 技術架構

```
┌────────────────────────────┐        ┌──────────────────────────────┐
│  前端  Quasar (Vue 3)       │  /api  │  後端  Express (TypeScript)    │
│  MapLibre GL · Turf.js      │ ─────▶ │  空間查詢 · 路線 · 圖層 API     │
│  Pinia · PWA               │        │  TDX 同步排程器                │
└────────────────────────────┘        └───────┬───────────────┬──────┘
                                              │               │
                                  ┌───────────▼───┐   ┌───────▼────────────┐
                                  │ PostgreSQL +  │   │ 外部資料            │
                                  │ PostGIS       │   │ TDX · OSRM ·        │
                                  │ GIST 空間索引  │   │ Nominatim · Overpass│
                                  └───────────────┘   └────────────────────┘
```

- **前端**：Quasar 2 / Vue 3、Pinia、MapLibre GL JS、Turf.js、TypeScript
- **後端**：Node.js、Express、Zod 驗證、`pg`
- **資料庫**：PostgreSQL + PostGIS（`ST_DWithin`、`ST_Within` 等空間查詢與 GIST 索引）
- **資料來源**：交通部 TDX（停車場與即時車位）、OSRM（路線）、Nominatim（地理編碼）、OpenStreetMap / Overpass
- **部署**：Cloudflare Tunnel ＋ pm2，單一 port 同時提供網站與 API

## 🔄 即時資料怎麼來

1. 後端啟動時，從 TDX 下載指定城市的**完整停車場清單**（名稱、位置、費率）與當下剩餘車位，寫入 PostGIS。
2. 之後每 `TDX_SYNC_INTERVAL_SECONDS` 秒（預設 120）只更新**剩餘車位**，每 24 小時重新整理一次基本資料。
3. 前端以相同頻率自動重新查詢，地圖上的數字永遠是最新的。
4. TDX 若暫時無法連線，會明確回報錯誤並保留上一次的資料，不會用假資料混充。

目前支援：台北市、新北市、桃園市、台中市、台南市、高雄市、基隆市、新竹市、新竹縣、花蓮縣。

## 🛠️ 本機開發

**需求**：Node.js 20+、PostgreSQL 14+（含 PostGIS）

```bash
git clone https://github.com/a40796/parking-web-gis.git
cd parking-web-gis
npm install
npm --prefix backend install
npm --prefix frontend install

cp backend/.env.example backend/.env   # 填入資料庫連線與 TDX 金鑰
npm run db:init
npm run dev                            # 網頁 http://localhost:9000 · API http://localhost:3001
```

### 取得 TDX 金鑰（免費）

1. 到 [tdx.transportdata.tw](https://tdx.transportdata.tw) 註冊並登入。
2. 會員中心 → 資料服務 → API 金鑰 → 新增，取得 **Client Id** 與 **Client Secret**。
3. 填入 `backend/.env`：

```env
TDX_CLIENT_ID=你的 Client Id
TDX_CLIENT_SECRET=你的 Client Secret
TDX_CITIES=Taipei,NewTaipei
```

沒有設定金鑰時，系統會自動載入示範資料，方便直接體驗介面。

### 主要環境變數

| 變數 | 預設 | 說明 |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres@localhost:5432/parking_gis` | PostGIS 連線字串 |
| `TDX_CLIENT_ID` / `TDX_CLIENT_SECRET` | — | TDX API 金鑰 |
| `TDX_CITIES` | `Taipei` | 要同步的城市代碼，逗號分隔 |
| `TDX_SYNC_INTERVAL_SECONDS` | `120` | 即時車位更新間隔（最少 60） |
| `TDX_FULL_SYNC_HOURS` | `24` | 停車場基本資料更新間隔 |
| `STATIC_DIR` | — | 正式環境由後端提供打包後的前端，例如 `../frontend/dist/spa` |
| `CORS_ORIGIN` | `http://localhost:9000` | 允許的前端網域 |

## 🌍 正式部署

```bash
npm --prefix frontend run build          # 產出 frontend/dist/spa
npm --prefix backend run build
# backend/.env 加上 STATIC_DIR=../frontend/dist/spa
pm2 start npm --name parking --cwd backend -- start
cloudflared tunnel run <tunnel-name>     # 將網域指向 http://localhost:3001
```

`GET /api/health` 可查看資料庫狀態、TDX 場站數與最後一次同步結果。

## 📡 API 一覽

| Method | Path | 說明 |
|---|---|---|
| `GET` | `/api/health` | 系統狀態與同步資訊 |
| `POST` | `/api/parks/query` | 空間查詢（全部／視窗／環域／多邊形）＋ 篩選 |
| `POST` | `/api/parks/export` | 匯出查詢結果為 GeoJSON |
| `GET` | `/api/parks/geocode?q=` | 地點搜尋 |
| `POST` | `/api/parks/discover` | 從 OSM 探索目前範圍停車場 |
| `POST` | `/api/routes/plan` | 開車 ＋ 步行雙段路線 |
| `GET/POST/PATCH/DELETE` | `/api/layers` | 自訂 GIS 圖層 |
| `POST` | `/api/sync` | 手動觸發 TDX 同步 |

## 🙏 資料來源與致謝

- 停車場與即時車位：[交通部 TDX 運輸資料流通服務](https://tdx.transportdata.tw)
- 地圖底圖：© [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors、Esri World Imagery
- 路線規劃：[OSRM](https://project-osrm.org)；地理編碼：[Nominatim](https://nominatim.org)

---

<div align="center">

**🅿️ [parking.kansoapp.org](https://parking.kansoapp.org)** — 找車位，不再繞圈。

Made by [@a40796](https://github.com/a40796)

</div>
