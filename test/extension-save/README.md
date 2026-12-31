# 機能拡張の保存設定の回帰テスト

[Plus Editor #1426](https://github.com/kubohiroya/turbowarp-plus-editor/issues/1426) の設定画面、SB3 の内容、許可後のパレットを一緒に確認する。Workbench がシナリオとテスト作品を管理し、Plus Editor がビルド済みのサイト、Playwright、配信版の照合、ファイルメニューの共通操作を提供する。Workbench の単体テストや npm 配布物には含めない。

動作確認は Plus Editor の作業ツリーで行う。テスト用に空の `.host/extension-save-workbench/test/` を用意し、そこにこの `extension-save` ディレクトリをコピーする。Plus Editor の README に従い、検証するビルドの `E2E_GUI_ROOT` と `E2E_EXPECT_SITE_REVISION` を設定して `npm run test:e2e:extension-save` を実行する。

更新時は Workbench のテストを先にマージし、そのコミットを Plus Editor の `.github/actions/extension-save/action.yml` で固定する。切り戻す場合は固定先を直前のテスト版に戻す。
