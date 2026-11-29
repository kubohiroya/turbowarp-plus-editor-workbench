# URL指定が必要なEditor統合検証

追跡: [Workbench #211](https://github.com/kubohiroya/turbowarp-plus-editor-workbench/issues/211)。通常CIでURL未指定のためskipする公開2件・レイアウト／ステージ9件を、固定したEditorでヘッドレス実行する。

## 準備

Node 26でWorkbenchとEditorをそれぞれlockfileから `npm ci` する。Editorのremote mainと `site/source.json` のGUI固定を確認し、GUIの専用checkoutをそのコミットにする。GUIもlockfileからインストールし、`node scripts/prepublish.mjs` を実行する。Git依存の開発用旧ブラウザーを取得しない場合はGUIのインストールに `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` を指定する。検証にはWorkbench側のPlaywright Chromiumを使う。

専用プレビューは公開済みパッケージを固定したEditor自身の `site/project-tools/index.ts` に、Webpackのテスト用loaderで公開bindingの参照だけを追加する。EditorとGUIのソースは編集しない。通常のPagesビルド・配布にはこのfixtureを使わない。

GUIディレクトリから実行する（以下の絶対パスは各checkoutへ置き換える）。

```sh
E2E_GUI_ROOT=/absolute/gui \
TW_PLUS_ASSET_PUBLICATION_EDITOR_ROOT=/absolute/editor \
ROOT=/turbowarp-plus-editor/ NODE_ENV=development CI=1 \
node --openssl-legacy-provider node_modules/webpack/bin/webpack.js \
  --config /absolute/workbench/test/fixtures/editor-publication.webpack.cts --bail
```

出力はGUIの `build-publication/`。build-infoにEditorの `siteRevision`、固定GUIの `revision`、fixtureの `fixtureRevision` と `localAssetPublicationPreview: true` を記録する。GUIがEditorの固定と異なる場合はビルド前に拒否する。

`build-publication/` を `/turbowarp-plus-editor/` のパスでlocalhostへ配信する。例えば専用ディレクトリにsymlinkを作る。

```sh
mkdir -p /absolute/preview
ln -s /absolute/gui/build-publication /absolute/preview/turbowarp-plus-editor
python3 -m http.server 8871 --bind 127.0.0.1 --directory /absolute/preview
```

## 11件の実行

起動対象のbuild-infoを確認し、Editorの完全SHAを期待revisionへ指定する。Workbenchディレクトリで実行する。

```sh
TW_PLUS_LAYOUT_EDITOR_URL='http://127.0.0.1:8871/turbowarp-plus-editor/editor.html?twPlusStandardLayout=1' \
TW_PLUS_ASSET_PUBLICATION_EDITOR_URL=http://127.0.0.1:8871/turbowarp-plus-editor/editor.html \
TW_PLUS_ASSET_PUBLICATION_EDITOR_REVISION=EDITOR_FULL_SHA \
node --test --test-concurrency=1 \
  test/editor-integration.browser.ts test/layout-preference-editor.browser.ts \
  test/stage-drawer.browser.ts test/editor-asset-publication.browser.ts
```

全ケースは新規ヘッドレスプロファイルを使う。レイアウト切替のテストはURLのPlus指定を外し、未保存時の旧配置から両方向の切替と保存を確認する。edge drawerの4件は `twPlusStageLauncher=0` で既存drawerを明示し、起動時既定のメニューバーlauncherとは区別する。選択中の画像は `img`、改名はDockviewのメニューへ限定する。Fileメニューは現在の「作品の設定→機能拡張→追加」の操作と、各所有先の装飾を確認する。

別窓はヘッドレスブラウザー内のページで、OSウィンドウは表示しない。現在の別窓はタブヘッダーを隠すため、パネルを確認し、メニューの「エディターに戻る」とページを閉じる操作で同じキャンバスが戻ることを確かめる。

公開テストはEditorと同じモジュールのbindingへ模擬Git hostを渡す。公開送信・公開先GET・保存先はfixtureで、実在GitHubへのアセット送信やOSのファイル選択は行わない。404の公開待ちから検証成功後の明示適用、両リモート形式の保存再読込を確認する。一般の配布URLにはfixture bindingがないため、この2件には専用プレビューが必要。

失敗時は対象テスト・プレビューrevision・ログをIssueへ残し、条件の相違と所有パッケージの不具合を区別する。テスト／fixtureだけの修正では製品版を更新しない。切り戻しは対象のテスト差分を戻し、生成した専用プレビューを停止する。製品修正が必要なときは所有先とEditorの対応固定を組で戻す。
