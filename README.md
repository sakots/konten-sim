# 魂天シミュレーター

Node.js 24以上とpnpmが必要です。`pnpm simulate` で基準条件を実行し、結果をJSONで出力します。小規模実行: `pnpm simulate '{"players":12,"k":8,"repetitions":2}'`。

環境ファイルから実行するには `cp .env.example .env` で設定を作り、値を編集して `pnpm dev` を実行します。

中断・再開: `pnpm dev --checkpoint ./simulation-state.json` で開始し、Ctrl+Cで保存します。続きは `pnpm dev --resume ./simulation-state.json` で実行できます。

## 資料

- [雀魂の段位戦仕様](docs/ranked-match-rules.md)
- [魂天割合シミュレーション仕様](docs/simulation-spec.md)

## 更新履歴

### [2026/11/28] v0.0.0

- 雀魂の段位戦仕様の調査資料を追加。
- 魂天割合シミュレーションのモデルと判定基準を追加。
- 段位戦の順位点の基準資料を雀魂.infoに統一。
- TypeScriptで段位戦シミュレーターを追加。
- `.env` の条件でシミュレーションする `pnpm dev` を追加。
- シミュレーションを中断し、保存した状態から再開する機能を追加。

詳細は[変更履歴](changelog.md)を参照。
