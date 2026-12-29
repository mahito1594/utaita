# ロードマップ

ゴール、現在地、これから実装するストーリー、Icebox をまとめる。完了したストーリーはここに残さない。完了した機能の仕様はコードとテストが、経緯は git の履歴が持つ。バグと、ストーリーを伴わない負債 (リファクタ、ガードの欠落) は GitHub issue に置く。

## ゴール

Akkoma のモダンな Web frontend を作る。静的ファイルとして配布し、インスタンス自身が `$instance_static/frontends/<name>/<ref>` から配信する。API は常に同一オリジンを前提とし、インスタンス選択 UI は持たない。開発と dogfooding はリファレンスインスタンスで行うが、インスタンス固有の値はハードコードしない。

Akkoma 固有の拡張 (絵文字リアクション、bubble タイムライン、公開範囲 `local`) は自由に使う。Mastodon サーバとの互換性は目標にしない。インスタンスを選んで接続するスタンドアロン配信も、現在のスコープには入れない。

## 技術スタック

- SolidJS 2 と @solidjs/router 2、Vite、Panda CSS、Biome、pnpm を使う。
- API 型はコミット済みの `src/api/schema.d.ts` を openapi-fetch から使う。この型を再生成する手段は現在ない ([#120](https://github.com/mahito1594/utaita/issues/120))。インスタンスが配信する spec の写しは `openapi.json` にある。
- データ取得は @solidjs/router のデータプリミティブ (`query`、async `createMemo`、route の `preload`) で行う。タイムラインの無限スクロールは、カーソルページを蓄積するストアを自作している ([architecture/data-fetching.md](./architecture/data-fetching.md))。

## 現在地

Phase 2 (書き込み) の途中にいる。

- Phase 0 (基盤) は 2026-07-06 に、Phase 1 (閲覧 MVP) は 2026-09-21 に完了した。
- Phase 3 の最小スライス (`pnpm build`、`frontends/utaita/<ref>` レイアウトの zip、リファレンスインスタンスへの手動インストール、自分の `preferred_frontend` の切替) は Phase 1 の締めに前倒しで済ませた。CI とリリースの自動化は Phase 3 に残っている。
- Phase 2 では、トークン scope の変更が完了している。通知は実装済みで、実機での確認が残っている。

## Phase 2 — 書き込み

**Done 条件**: 「Done 条件に入るストーリー」がすべて完了し、書き込みについても pleroma-fe を開かずに 1 日過ごせる。毎日行う書き込みは通知の確認・投稿・リアクションの 3 つなので、この 3 つで判定する。添付とフォローは頻度が低いので、そのために pleroma-fe を開くのは判定に数えない。

ストーリーは着手順に並べる。受け入れ条件は書けるものから書き、残りは着手するセッションの冒頭で書く。

学びの目標は、nodeinfo、および連合バックエンドに対する冪等性と楽観的更新である。

### Done 条件に入るストーリー

- [ ] 通知を読め、どこまで読んだかが分かる。メンション・ブースト・フォロー・絵文字リアクションが一目で区別でき、`pleroma:emoji_reaction` や `move` など未知の type で落ちない。未読が見分けられ、閲覧で既読になる。
  - 受け入れ条件: 種別ごとにアイコンか文言で区別でき、未知の type は汎用行で出て一覧が壊れない / 未読と既読の境界が一覧上で見え、一覧を開くと既読になる / 新着と取りこぼしの gap がタイムラインと同じく先頭に伸びる / 通知の行から投稿 (スレッド) とアカウント (プロフィール) に遷移し、Back で一覧の位置に戻る
  - 実装はマージ済みである。残りは実機での確認 ([#174](https://github.com/mahito1594/utaita/issues/174)) で、次の compose に着手する前に [#176](https://github.com/mahito1594/utaita/issues/176) の手順でまとめて行う。
  - 既知の限界: 未読が 200 件を超えると、それより古い通知は読み込んだ時点で既読として表示される ([#157](https://github.com/mahito1594/utaita/issues/157))。
- [ ] CW・公開範囲 (`local` 含む) 付きで投稿でき、カスタム絵文字の補完が効く。
  - compose は session に加えて `src/entities/status` の Emoji 型・`EmojiText`・公開範囲のアイコンを使う。置き場所は entity 間 import の禁止 (`no-entity-sideways`) と合わせて決める。
  - 投稿の文字数上限と添付上限を取るために `/api/v1/instance` の query を足す。ヘッダのワードマーク "utaita" をインスタンス名にするかは、同じ query で名前が取れるこのときに判断する。
  - compose の入口は画面右下に置く想定で、その隅を空けてある ([design.md](./design.md))。
- [ ] タイムライン上からファボ・ブースト・ブックマーク・絵文字リアクションができる。
  - 着手前に決めること: 同じ status が 6 か所 (timeline の segment、cursor list、pinned の query、thread の query、通知の segment、retention の snapshot) に別オブジェクトで保持されていて、1 件だけ更新する経路が無い。canonical store にするか閲覧者フラグの overlay にするかを [#193](https://github.com/mahito1594/utaita/issues/193) で決める。
  - 同時に決めること: スレッド起点の統計行 (N boosts · N favourites · N reactions) とリアクション数の表示を残すか。数を出すと「バズっている投稿」が見えて疲れる、という使い手の観察がある。現在は、起点カードだけが統計行を持ち、その ActionBar はアイコンだけを出す。アイコン横の数字をリンクにしなかったのは、アイコンのアフォーダンスが「実行する」であって「誰がしたか見る」ではなく、アイコンが操作になると同居できないためである。
  - リアクションのチップはリンクを持たせていない。タップをリアクションの操作に充てるためである。
  - `ActionBar` (`src/entities/status`) からは session を読めない (`no-entity-sideways`)。書き込み可否は prop で通すか、session の事実 (トークンの有無) を `src/api/token-store.ts` の素の関数として下ろす。同じページの中では session は変わらない (login は `location.assign`、logout は reload) ので、entities からはリアクティブでない読み出しで足りる。
  - カードに操作メニューができたら、スレッド起点カードの外部リンク "View on <host>" をそこへ移す。

### Done 条件に入らないストーリー

スロットが空いたら着手する。Phase 2 の締めで未着手なら、Icebox か次の phase へ移す。

- [ ] alt text 付きで画像を添付でき、アップロードの進捗が見える。
  - アップロードの進捗は fetch では取れず、XHR が要る。認証ヘッダの付与は openapi-fetch の middleware にしか無い (`src/api/client.ts`) ので、ヘッダ値を返す関数を切り出して middleware と XHR の両方から呼ぶ。XHR の結果は `src/api/oauth.ts` の form POST と同じ畳み方で Result にする。
- [ ] プロフィールからフォロー / 解除でき、承認制アカウントには申請中の状態が表示される。
  - 受け入れ条件: 既にフォロー関係があるリモートアカウントをフォロー解除し、再フォローする。両方向がプロフィールのボタン表示に反映される。相手が承認制なら、再フォローで「申請中」が出ることも同じ手順で確認する。インスタンスに既知のアカウントが相手なので、リモートアカウントの解決 (WebFinger) はこのストーリーの範囲に入らない。
  - 本人判定 (`verify_credentials` の id) をここで入れる。現在のフォロー一覧は本人判定をしないため、一覧や数を非公開にした本人にも "hidden" と表示され、自分の一覧への入口リンクも出ない (URL を直接開けば Akkoma は本人に実一覧を返す)。
- [ ] お気に入り / ブックマークした投稿の一覧を閲覧できる (`/api/v1/favourites`, `/api/v1/bookmarks`)。
  - 置き場所の案は、自分のプロフィール画面のタブである (どちらも「自分の」API リソースのため)。着手時に決める。

## Phase 3 — 本番デプロイ

- [ ] `frontends/<name>/<ref>` 向けのビルド成果物レイアウトとリリース zip を自動で作る。
- [ ] `preferred_frontend` による段階的ロールアウトのあと、`primary` を切り替える ([architecture/deployment.md](./architecture/deployment.md))。
- [ ] CI でリリース成果物を作る。

学びの目標は、Akkoma の運用と、インスタンスが複数の frontend をどう配信するかである。

## Phase 4 — その先

- Streaming API (WebSocket `/api/v1/streaming`、再接続とバックオフの設計)
- 下書き (IndexedDB)、リスト、フィルタ、必要になったらリストの仮想化
- 差別化 UX (Phanpy 風のキャッチアップビューなど)、i18n、a11y の強化、PWA

学びの目標は、Phoenix ベースの WebSocket によるリアルタイム処理と、オフラインファーストの永続化である。

## Icebox

- **アカウント・ハッシュタグ・投稿の検索 (v2)**: 利用頻度が低いため Phase 2 から外した。`@user@host` を手入力で解決する唯一の動線なので、戻すときは WebFinger の学びも一緒に戻る。
- **見逃した投稿のキャッチアップダイジェスト (Phanpy 風)**
- **タブを閉じても消えない下書き**
- **Streaming によるタイムラインのリアルタイム更新**: 自動更新と手動更新をトグルで切り替えられる形にする (昔の Twitter クライアント風)。トグルは、リスト上端のバーにある現在の更新ボタンの位置に置く。新着の合流処理 (`since_id` の前方取得と gap の埋め直し) は `src/entities/segments/` にあり、UI から切り離してあるので、そのまま再利用する。
- **複数アカウント**
- **タイムライン間の切替でのスクロール位置の保持**: home に常駐する利用実態では益が薄いので、dogfooding で必要になったら検討する。切替は push でありスクロール復元が効かないため、保持すると「古い内容・先頭・フェッチなし」という、再取得より悪い状態になる。詳細ルート (スレッド / プロフィール) へ出て戻る間の保持は実装済みである。
- **スワイプ送り・ピンチズーム付きのメディアライトボックス**
- **ハッシュタグタイムライン (`/api/v1/timelines/tag/{tag}`)**
- **リストタイムライン (`/api/v1/timelines/list/{list_id}`)**
- **DM の閲覧**: spec のタイムライン一覧に direct が無いので、Akkoma の chats 機構の調査から始める。
- **リモートにしか存在しない返信の補完**: 発言元インスタンスの公開 API をマージする差別化機能だが、同一オリジン前提と衝突するため設計が要る。
- **カード時刻表示の再設計**: 相対時刻 ("5m") が良いデザインかは、dogfooding で不満が出るかを観察してから議論する。タイムラインのカードには不満が出ていない。現在の絶対時刻は、カレンダー表示 ("Jul 5") がブラウザのローカルタイムゾーン、ツールチップ (`title`) が API の生の ISO 文字列である。理想は利用者が設定でタイムゾーンを選べることである。`src/entities/status/time.ts` はロケールも "en" をハードコードしており同じ箇所を触るので、実装は Phase 4 の i18n と同時に行う。
- **About 画面と `/THIRD_PARTY_LICENSES.md` へのリンク**: このファイルは Vite の `build.license` が自動生成する。同時に、バグ報告リンクなどを `package.json` の `bugs.url` から import する形にする。blurhash のように upstream に LICENSE が無い依存は、現在 attribution ファイルに空の本文で並ぶ。補うかは実装時に判断し、必要なら `rollup-plugin-license` で SPDX テキストを合成する。実装は i18n か設定画面ができるとき (Phase 4 の想定) に行う。
- **closed な poll の最終結果の再取得**: リモート発の poll は、連合で届いた時点の票数しか持たない。`GET /api/v1/polls/:id` が再取得を誘発する唯一の API で、リモートオブジェクトかつ前回の更新から 60 秒を超えていれば、発言元へ HTTP GET して票数と closed を取り込む (Akkoma のソースで確認済み、`openapi.json` に定義あり)。実装案は、スレッド表示時にこの API を 1 回叩いて poll を差し替えることである。表示ごとに 1 リクエスト増える価値と、リモート先が落ちている場合の遅延・失敗の扱いが論点になる。
- **翻訳ボタン (akkoma-fe と同等の機能)**: API は `openapi.json` に一式ある: Akkoma 式の `GET /statuses/{id}/translations/{language}`、Mastodon 式の `POST /statuses/{id}/translate`、対応言語一覧の `/api/v1/instance/translation_languages`。エンドポイントの選択と UI は実装時に設計する。インスタンス側に翻訳バックエンドの設定が要る (リファレンスインスタンスは DeepL を設定済みで検証できる)。派生タスクとして、インスタンス設定に依存する機能とその前提を README に運用者向けに明記し、未設定インスタンスでの UI の振る舞いも決める。
- **長文投稿の「もっと見る」折りたたみ**: akkoma-fe は max-height を超えると "Show more" を出す。CW の開閉機構に高さ超過の折りたたみを乗せられるかは実装時に検討する。CW で守れている「開閉してもスクロール位置がずれない」を、折りたたみの解除でも守る。
- **タイムラインと通知の older 取得の per-anchor 並列化**: 現在は複数の GapMarker / Sentinel の要求を単一キューで直列に消化しており、他のアンカーの完了を待つ体感がある。並列化すると、`appendOlder` の merge 経路 (先行応答で anchor 対象のセグメントが吸収される可能性) と `exhausted` の帰属条件を再設計する必要がある。dogfooding で「他の gap の待ちが実害になる頻度」を観察してから判断する。
- **リアクションの「誰が」一覧の絞り込み**: 絵文字の種類が多いと、グループの帯が縦に増えすぎる。絵文字タブで絞る Misskey 型は状態と URL が増えるので、現在は採っていない。
