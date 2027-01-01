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

瀏覽器直接接收場景、資源及姿態更新。連線失敗後，每隔 2 秒重試一次，最多重試 5 次。檢視器容器無需 GPU。
映像階段與模擬器整合方式請參閱[檢視器架構決策](adr/0001-viewer-sidecar.md)。


## 先決條件

- 可支援主機網路模式的 Docker 主機，用於執行下方的容器指令。
- 執行中的 Gazebo Harmonic 模擬和 gz-launch WebsocketServer。下方的 ROS 2 Jazzy 設定使用 `ros-jazzy-gz-launch-vendor`。
- 支援 WebGL 的瀏覽器，且可連線至檢視器的 HTTP 端點及 Gazebo 的 WebSocket 端點。
- 若使用 base 封裝指令，請安裝 `just` 並備妥 Docker Compose。

## 快速開始

1. 在 ROS 2 Jazzy 環境下安裝 `ros-jazzy-gz-launch-vendor`，在儲存庫根目錄執行 `python3 test/e2e/render_world.py > /tmp/viewer-pendulum.sdf` 產生棋盤地板世界。載入 ROS 環境後，在兩個終端機分別執行 `gz sim -s -r /tmp/viewer-pendulum.sdf` 和 `gz launch viewer.gzlaunch`。啟動檔見[英文版](../README.md#quick-start)。模擬器放在容器中時，使用 host 網路並讓兩個程序使用相同的 `GZ_PARTITION`。
2. 在此儲存庫中建置並啟動檢視器。

```bash
docker build --target runtime -t gazebo-web-viewer:local .
docker run --rm --init --network host gazebo-web-viewer:local
```

3. 開啟 `http://127.0.0.1:5173`。從遠端開啟時，請使用檢視器主機的 HTTP 位址，並設定瀏覽器可連線的 WebSocket 主機名稱。

若 URDF 網格來自套件，請將套件的上層目錄加入兩個 Gazebo 程序的 `GZ_SIM_RESOURCE_PATH`，讓 WebsocketServer 能提供 `model://` 資源。

使用 base 工具時，先套用設定，再建置並啟動 runtime。

```sh
just docker setup apply
just docker build
just docker run -t runtime -d
```

## 發布映像

維護者發布版本後，使用瀏覽器可連線的 Gazebo 主機啟動固定版本映像。

```sh
docker run --rm -d --init --network host -e GZ_WS_HOST=192.0.2.10 ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0
```

| 來源標籤 | 容器標籤 |
| --- | --- |
| `v0.1.0` | `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` |

Gazebo 的 stream 啟動掛鉤會以背景模式、主機網路及專案專用容器名稱啟動固定版本。可用 `GZ_VIEWER_IMAGE` 指定本機映像。若有 `config/host.yaml`，會以唯讀方式掛載，停止時會移除 viewer 容器。`GZ_SKIP_STREAM_POST_RUN=1` 可略過啟動，`POST_RUN_DRYRUN=1` 可列印啟動命令。

## 設定

| 環境變數 | 預設值 | 可用值 |
| --- | --- | --- |
| `GZ_WS_HOST` | `127.0.0.1` | WebSocket 主機名稱或 IPv4，字元 `A-Za-z0-9.-`。留空時使用預設值 |
| `GZ_WS_PORT` | `9002` | 1–65535 的整數，無前導零。留空時使用預設值 |
| `GZ_WS_AUTH_KEY` | 空字串 | 選用的伺服器金鑰，字元 `A-Za-z0-9._~-`。最多 256 個字元 |
| `SERVE_PORT` | `5173` | 僅用於執行階段。同上列連接埠格式，或 `tcp://<host>:<port>` |
| `EXAMPLE_PORT` | `8080` | 僅用於嵌入式範例的 HTTP 埠，執行階段會忽略此設定 |
| `VIEWER_EXAMPLE` | `0` | 內部旗標，範例映像將其設為 `1` 以使用 `EXAMPLE_PORT` |
| `VIEWER_HOST_CONFIG` | `/etc/host.yaml` | 主機設定檔路徑 |
| `VIEWER_APP_DIR` | `/app` | 冒煙測試覆寫應用程式目錄 |
| `HOME` | `/home/user` | 基礎映像階段設定的容器使用者家目錄 |
| `PLAYWRIGHT_BROWSERS_PATH` | `/ms-playwright` | 瀏覽器測試映像的瀏覽器安裝路徑 |
| `NO_UPDATE_CHECK` | `1` | 關閉靜態伺服器的版本檢查 |
| `GZ_VIEWER_IMAGE` | `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` | Gazebo stream 掛鉤的映像覆寫 |

將[範例](../config/host.yaml.example)複製到 `config/host.yaml` 後，可唯讀掛載至容器的 `/etc/host.yaml`。非空白的 `network.public_ip` 優先於 `GZ_WS_HOST`。連接埠由環境變數設定。無效設定會以狀態碼 1 結束。

每次啟動皆由原始範本產生公開的 JS。能讀取網頁的人也能讀取設定的金鑰。正式版忽略網址的查詢參數，避免連結變更連線目標。Vite 開發伺服器支援 `host`、`port` 及 `authKey`。

## 多實例

每個檢視器使用不同的 `SERVE_PORT`。各 Gazebo 實例使用不同的 WebSocket 連接埠及 `GZ_PARTITION`，並將檢視器指向對應實例。若使用 base 管理的 Compose，請在各自的 `setup.local.toml` 設定不同的 `[project].name`。

## 相容性

| 模擬器 | 網頁用戶端 | 狀態 |
| --- | --- | --- |
| ROS 2 Jazzy / Gazebo Harmonic（gz-sim 8、gz-launch 7） | gzweb 3.0.2、支援 WebGL 的 Chromium | 已驗證 |
| 其他 Gazebo 版本 | gzweb 3.0.2 | 尚未測試 |
GHCR 發布 Linux AMD64 執行映像。在 Linux ARM64 上可使用 `docker build --platform linux/arm64 --target runtime .` 在本機建置。CI 在原生 ARM64 執行 `runtime-test` 階段。


## 已知限制

已驗證 Gazebo Harmonic。瀏覽器需要 WebGL。設定的驗證金鑰可從 JS 套件讀取。模擬器與 WebsocketServer 必須使用相同的 `GZ_PARTITION`。

## 疑難排解

連線遭拒或逾時時，檢查瀏覽器能否連上 WebSocket。遠端瀏覽器需要可達的 `network.public_ip`。環境變數或 host YAML 無效時，容器會以狀態碼 1 結束。按 F12 開啟瀏覽器主控台，篩選 `[gazebo]` 查看連線狀態變化與錯誤。用 `docker logs` 查看啟動錯誤。場景或姿態更新中斷 5 秒後會顯示等待訊息。場景出現或更新恢復時，警告消失，重試次數歸零。驗證遭拒後立即停止重試，請修正金鑰並重新載入頁面。

首次嘗試連線後 120 秒內未顯示場景時，狀態為 `never-started`。若曾顯示場景，斷線或進入等待狀態後 120 秒內未恢復，狀態為 `ended`。重試不會延長期限。若第 5 次重新連線在期限前失敗，檢視器會立即顯示對應的訊息。兩種情況都會停止重試，訊息會保留到重新載入頁面為止。

## 冒煙測試

測試涵蓋 HTTP 套件、模擬握手、更新中斷、驗證錯誤與實際 Harmonic 畫面。從儲存庫根目錄執行。

```sh
docker build --target runtime-test .
docker build --target e2e-test .
bash script/ci/runtime_boot_smoke.sh
bash script/ci/example_boot.sh
bash script/ci/e2e.sh
```

## 範例

嵌入式網站範例將場景呈現在網頁面板內，預設使用 8080 埠。 [↗](../examples/embedded-site-demo/README.zh-TW.md)

## CI 與發行

每個 PR 和 merge queue 都會用 headless Chromium 的軟體 WebGL 繪製 Harmonic 的 `pendulum.sdf` 場景。

若 PR 改變使用者可見的行為，請在本機執行 `bash script/ci/record_demo.sh`，在 `.demo-artifacts/` 產生並驗證 MP4 和 GIF。使用 `gh pr create --attach .demo-artifacts/demo.mp4` 或 `gh pr edit <number> --attach .demo-artifacts/demo.mp4` 附上 MP4。

像 `v1.2.3` 的發行標籤會執行相同的 CI、建立 GitHub Release，並發布 `ghcr.io/ycpss91255-lab/gazebo_web_viewer:1.2.3` 映像。

## 開發與測試

使用 Node.js 24 和 npm 11。執行 `npm ci`、`npm run dev` 或 `npm run build`。另見[測試](test/TEST.md)、[變更記錄](changelog/CHANGELOG.md)及[組織設定](ORG_SETUP.md)。
