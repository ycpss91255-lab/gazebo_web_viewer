# Gazebo Web Viewer

[English](../README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Gazebo Harmonic 用のブラウザービューアーです。ページを開くと自動で接続します。コンテナーが静的ファイルを配信し、ブラウザー上で gzweb が WebGL を使ってシーンを描画します。

## 仕組み

```mermaid
flowchart LR
    B[ブラウザー] -->|HTTP :5173| A[静的 scene-only アプリ]
    B <-->|ws://host:9002| W[Gazebo WebsocketServer]
    W <-->|Gazebo Transport| S[Gazebo Harmonic]
```

ブラウザーがシーン、アセット、姿勢の更新を直接受信します。接続に失敗すると、2 秒間隔で最大 5 回再接続を試みます。ビューアーコンテナーに GPU は不要です。
イメージのステージとシミュレーターとの連携は、[ビューアーのアーキテクチャ決定記録](adr/0001-viewer-sidecar.md)を参照してください。


## 前提条件

- 以下のコンテナコマンドを実行するには、ホストネットワークに対応した Docker ホストが必要です。
- Gazebo Harmonic のシミュレーションと gz-launch WebsocketServer を起動します。以下の ROS 2 Jazzy の手順では `ros-jazzy-gz-launch-vendor` を使用します。
- ビューアの HTTP エンドポイントと Gazebo の WebSocket エンドポイントの両方にアクセスできる、WebGL 対応ブラウザーが必要です。
- base のラッパーを使う場合は、`just` と Docker Compose を用意します。

## クイックスタート

1. ROS 2 Jazzy 環境に `ros-jazzy-gz-launch-vendor` をインストールします。リポジトリのルートで `python3 test/e2e/render_world.py > /tmp/viewer-pendulum.sdf` を実行して市松模様のワールドを生成します。ROS 環境を読み込んだ別々の端末で `gz sim -s -r /tmp/viewer-pendulum.sdf` と `gz launch viewer.gzlaunch` を実行します。起動ファイルは[英語版](../README.md#quick-start)にあります。コンテナーで Gazebo を動かす場合は host ネットワークを使い、両方のプロセスに同じ `GZ_PARTITION` を指定します。
2. このリポジトリでビューアーをビルドして起動します。

```bash
docker build --target runtime -t gazebo-web-viewer:local .
docker run --rm --init --network host gazebo-web-viewer:local
```

3. `http://127.0.0.1:5173` を開きます。別の端末からはビューアーホストの HTTP アドレスを使い、ブラウザーから到達できる WebSocket ホストを設定します。

URDF のメッシュがパッケージにある場合は、パッケージの親ディレクトリーを両方の Gazebo プロセスの `GZ_SIM_RESOURCE_PATH` に追加します。これにより WebsocketServer が `model://` アセットを配信できます。

base のラッパーを使う場合は、設定を適用して runtime をビルド・起動します。

```sh
just docker setup apply
just docker build
just docker run -t runtime -d
```

## リリースイメージ

メンテナーによる公開後、ブラウザーから到達できる Gazebo ホストを指定して、固定バージョンのイメージを起動します。

```sh
docker run --rm -d --init --network host -e GZ_WS_HOST=192.0.2.10 ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0
```

| ソースタグ | コンテナタグ |
| --- | --- |
| `v0.1.0` | `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` |

Gazebo の stream フックは、ホストネットワークとプロジェクト別のコンテナ名を使い、固定版をバックグラウンドで起動します。`GZ_VIEWER_IMAGE` でローカルイメージを指定できます。`config/host.yaml` があれば読み取り専用でマウントし、停止時にビューアーを削除します。`GZ_SKIP_STREAM_POST_RUN=1` は起動を省略し、`POST_RUN_DRYRUN=1` は起動コマンドを表示します。

## 設定

| 環境変数 | デフォルト | 設定できる値 |
| --- | --- | --- |
| `GZ_WS_HOST` | `127.0.0.1` | WebSocket のホスト名または IPv4 アドレス。文字は `A-Za-z0-9.-`。空の場合は既定値を使用 |
| `GZ_WS_PORT` | `9002` | 先頭にゼロが付かない 1–65535 の整数。空の場合は既定値を使用 |
| `GZ_WS_AUTH_KEY` | 空文字列 | 任意のサーバー認証キー。文字は `A-Za-z0-9._~-`。最大 256 文字 |
| `SERVE_PORT` | `5173` | ランタイム専用。上記と同じポート番号、または `tcp://<host>:<port>` |
| `EXAMPLE_PORT` | `8080` | 埋め込み例専用の HTTP ポート。ランタイムでは無視 |
| `VIEWER_EXAMPLE` | `0` | 埋め込み例のイメージが `EXAMPLE_PORT` を使うために `1` に設定する内部フラグ |
| `VIEWER_HOST_CONFIG` | `/etc/host.yaml` | ホスト設定ファイルのパス |
| `VIEWER_APP_DIR` | `/app` | スモークテスト用のアプリディレクトリ |
| `HOME` | `/home/user` | ベースイメージのステージで設定するユーザーのホームディレクトリ |
| `PLAYWRIGHT_BROWSERS_PATH` | `/ms-playwright` | ブラウザーテストイメージ内のブラウザーのインストール先 |
| `NO_UPDATE_CHECK` | `1` | 静的サーバーの更新確認を無効化 |
| `GZ_VIEWER_IMAGE` | `ghcr.io/ycpss91255-lab/gazebo_web_viewer:0.1.0` | Gazebo の stream フック用イメージを上書き |

[設定例](../config/host.yaml.example)を `config/host.yaml` にコピーすると、コンテナー内の `/etc/host.yaml` に読み取り専用でマウントできます。空でない `network.public_ip` が `GZ_WS_HOST` より優先されます。ポートは環境変数で設定します。無効な値の場合は終了コード 1 で終了します。

起動時に毎回、元のテンプレートから公開用 JS を生成します。ページを取得できる利用者は設定したキーも読み取れます。本番ビルドは、リンクによる接続先変更を防ぐため、URL クエリーを無視します。Vite 開発サーバーでは `host`、`port`、`authKey` を指定できます。

## 複数インスタンス

ビューアーごとに異なる `SERVE_PORT` を設定します。Gazebo インスタンスごとに WebSocket ポートと `GZ_PARTITION` を分け、それぞれのビューアーに対応する接続先を設定します。base の Compose を使う場合は、各 `setup.local.toml` の `[project].name` も分けます。

## 互換性

| シミュレーター | Web クライアント | 状態 |
| --- | --- | --- |
| ROS 2 Jazzy / Gazebo Harmonic（gz-sim 8、gz-launch 7） | gzweb 3.0.2、WebGL 対応 Chromium | 確認済み |
| 他の Gazebo リリース | gzweb 3.0.2 | 未検証 |
GHCR では Linux AMD64 用のランタイムイメージを公開します。Linux ARM64 では `docker build --platform linux/arm64 --target runtime .` でローカルビルドできます。CI はネイティブ ARM64 で `runtime-test` ステージを実行します。


## 既知の制限

検証済みのプロデューサーは Gazebo Harmonic です。ブラウザーには WebGL が必要です。設定した認証キーは JS バンドルから読み取れます。シミュレーターと WebsocketServer の `GZ_PARTITION` は同じ値にします。

## トラブルシューティング

接続拒否やタイムアウトが発生した場合は、ブラウザーから WebSocket に到達できるか確認してください。リモートブラウザーには到達可能な `network.public_ip` が必要です。環境変数や host YAML が無効な場合は終了コード 1 で停止します。F12 でブラウザーのコンソールを開き、`[gazebo]` で絞り込むと接続状態の変化とエラーを確認できます。起動時のエラーは `docker logs` で調べます。シーンや姿勢の更新が 5 秒間途絶えると、待機メッセージが表示されます。シーンが表示されるか更新が再開すると、警告が消え、再試行回数がリセットされます。認証が拒否されると直ちに停止します。キーを修正して再読み込みしてください。

最初の接続試行から 120 秒以内にシーンが表示されない場合は `never-started`、表示後に切断または待機状態になり 120 秒以内に復旧しない場合は `ended` と判定します。再試行で期限は延長されません。期限前に 5 回目の再接続が失敗すると、その時点で該当するメッセージが表示されます。どちらの場合も再接続を停止し、再読み込みするまでメッセージが残ります。

## スモークテスト

HTTP 配信、モックでの接続、更新の途絶、認証拒否、実際の Harmonic の描画を検証します。リポジトリルートから実行します。

```sh
docker build --target runtime-test .
docker build --target e2e-test .
bash script/ci/runtime_boot_smoke.sh
bash script/ci/example_boot.sh
bash script/ci/e2e.sh
```

## 使用例

埋め込みサイトの例ではシーンをページ内のパネルに表示します。既定のポートは 8080 です。 [↗](../examples/embedded-site-demo/README.ja.md)

## CI とリリース

各 PR とマージキューでは、ヘッドレス Chromium のソフトウェア WebGL で Harmonic の `pendulum.sdf` を描画します。

ユーザーから見える動作を変更する PR では、ローカルで `bash script/ci/record_demo.sh` を実行し、`.demo-artifacts/` に MP4 と GIF を生成して検証します。`gh pr create --attach .demo-artifacts/demo.mp4` または `gh pr edit <number> --attach .demo-artifacts/demo.mp4` で MP4 を添付します。

`v1.2.3` などのリリースタグでは同じ CI を実行し、GitHub Release を作成して、`ghcr.io/ycpss91255-lab/gazebo_web_viewer:1.2.3` を公開します。

## 開発とテスト

Node.js 24 と npm 11 を使います。`npm ci`、`npm run dev`、`npm run build` を実行できます。[テスト](test/TEST.md)、[変更履歴](changelog/CHANGELOG.md)、[組織設定](ORG_SETUP.md)も参照してください。
