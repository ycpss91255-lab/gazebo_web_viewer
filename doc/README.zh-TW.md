# Gazebo Web Viewer

[English](../README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Gazebo Harmonic 的瀏覽器檢視器。開啟網頁後會自動連線。容器提供靜態檔案，gzweb 在瀏覽器裝置上透過 WebGL 繪製場景。

## 運作方式

```mermaid
flowchart LR
    B[瀏覽器] -->|HTTP :5173| A[靜態 scene-only 應用程式]
    B <-->|ws://host:9002| W[Gazebo WebsocketServer]
    W <-->|Gazebo Transport| S[Gazebo Harmonic]
```

瀏覽器直接接收場景、資源及姿態更新。頁面顯示連線狀態，並以最長 16 秒的指數退避重試。檢視器容器無需 GPU。

## 快速開始

1. 在 ROS 2 Jazzy 環境下安裝 `ros-jazzy-gz-launch-vendor`，載入 ROS 環境後，在兩個終端機分別執行 `gz sim -s -r shapes.sdf` 和 `gz launch viewer.gzlaunch`。啟動檔見[英文版](../README.md#quick-start)。模擬器放在容器中時，使用 host 網路並讓兩個程序使用相同的 `GZ_PARTITION`。
2. 在此儲存庫中建置並啟動檢視器。

```bash
docker build --target runtime -t gazebo-web-viewer:local .
docker run --rm --init --network host gazebo-web-viewer:local
```

3. 開啟 `http://127.0.0.1:5173`。從遠端開啟時，請使用檢視器主機的 HTTP 位址，並設定瀏覽器可連線的 WebSocket 主機名稱。

若 URDF 網格來自套件，請將套件的上層目錄加入兩個 Gazebo 程序的 `GZ_SIM_RESOURCE_PATH`，讓 WebsocketServer 能提供 `model://` 資源。

## 設定

| 環境變數 | 預設值 | 可用值 |
| --- | --- | --- |
| `GZ_WS_HOST` | `127.0.0.1` | WebSocket 主機名稱或 IPv4，字元 `A-Za-z0-9.-` |
| `GZ_WS_PORT` | `9002` | 1–65535 的整數，無前導零 |
| `GZ_WS_AUTH_KEY` | 空字串 | 選用的伺服器金鑰，字元 `A-Za-z0-9._~-` |
| `SERVE_PORT` | `5173` | 同上列連接埠格式，或 `tcp://<host>:<port>` |

將[範例](../config/host.yaml.example)複製到 `config/host.yaml` 後，可唯讀掛載至容器的 `/etc/host.yaml`。非空白的 `network.public_ip` 優先於 `GZ_WS_HOST`。連接埠由環境變數設定。無效設定會以狀態碼 1 結束。

每次啟動皆由原始範本產生公開的 JS。能讀取網頁的人也能讀取設定的金鑰。正式版忽略網址的查詢參數，避免連結變更連線目標。Vite 開發伺服器支援 `host`、`port` 及 `authKey`。

## 多實例

每個檢視器使用不同的 `SERVE_PORT`。各 Gazebo 實例使用不同的 WebSocket 連接埠及 `GZ_PARTITION`，並將檢視器指向對應實例。若使用 base 管理的 Compose，請在各自的 `setup.local.toml` 設定不同的 `[project].name`。

## 相容性

| 模擬器 | 網頁用戶端 | 狀態 |
| --- | --- | --- |
| ROS 2 Jazzy / Gazebo Harmonic（gz-sim 8、gz-launch 7） | gzweb 3.0.2、支援 WebGL 的 Chromium | 已驗證 |
| 其他 Gazebo 版本 | gzweb 3.0.2 | 尚未測試 |

## CI 與發行

每個 PR 和 merge queue 都會用 headless Chromium 的軟體 WebGL 繪製 Harmonic 的 `shapes.sdf` 場景。

送出 PR 前，請先在本機執行 `bash script/ci/record_demo.sh`，在 `.demo-artifacts/` 產生並驗證 MP4 和 GIF。使用 `gh pr create --attach .demo-artifacts/demo.mp4` 或 `gh pr edit <number> --attach .demo-artifacts/demo.mp4` 附上 MP4。

像 `v1.2.3` 的發行標籤會執行相同的 CI、建立 GitHub Release，並發布 `ghcr.io/ycpss91255-lab/gazebo_web_viewer:1.2.3` 映像。

## 開發與測試

使用 Node.js 24 和 npm 11。執行 `npm ci`、`npm run dev` 或 `npm run build`。另見[測試](test/TEST.md)、[變更記錄](changelog/CHANGELOG.md)及[組織設定](ORG_SETUP.md)。
