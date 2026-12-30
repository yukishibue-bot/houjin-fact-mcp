# houjin-fact-mcp（法人ファクト照合（日本））

Glama掲載: [https://glama.ai/mcp/connectors/io.github.yukishibue-bot/houjin-fact-mcp](https://glama.ai/mcp/connectors/io.github.yukishibue-bot/houjin-fact-mcp)（ブラウザ上のInspectorでそのまま試せます）

取引先が実在するか、公的な実績があるかを1社ずつ調べるのは手間がかかります。houjin-fact-mcp は、日本の法人を名称や法人番号で照会し、gBizINFOの公的な実績と合わせて返します（インボイス登録の照会は準備中）。キーなしで1日10回まで、GitHubログインで無料キーを取ると月100回まで使えます。

提供: Studio Nova

## ツール

| ツール | 内容 |
|---|---|
| `search_company_by_name` | 会社名の一部から法人を検索し、正式商号・法人番号・所在地・登記状態を返す |
| `lookup_company` | 法人番号13桁で、正式商号・所在地＋公的実績（補助金・調達・表彰の件数と最新）＋インボイス登録を1回で返す |
| `check_invoice_registration` | T＋13桁の登録番号のインボイス登録有無。日付を指定するとその時点で有効だったかも返す |

照合する公式データは次の3つです。

- 国税庁 法人番号公表データ: 正式商号・所在地・登記状態（アプリケーションIDの発行待ち）
- 国税庁 インボイス公表データ: 適格請求書発行事業者の登録有無・登録日・取消/失効（同上、準備中）
- METI gBizINFO: 補助金・政府調達・表彰などの公的な活動実績（利用できます）

## 接続方法

MCPエンドポイント: `https://houjin-fact-mcp.vercel.app/mcp`（Streamable HTTP）

Claude Desktop / Cursor / Cline などのMCPクライアントの設定に、次の形で登録してください。

```json
{
  "mcpServers": {
    "houjin-fact-mcp": {
      "url": "https://houjin-fact-mcp.vercel.app/mcp"
    }
  }
}
```

無料キーを使う場合は、リクエストヘッダーに `Authorization: Bearer <キー>` を付けてください。キーの発行はこちら（3サーバー共通）: https://payroll-mcp.vercel.app/keys

## 使い方の例

プロンプト例: 「法人番号3010001261843の会社が実在するか、公的な実績があるか確かめて」

`lookup_company` が、gBizINFOの公的実績（補助金・調達・表彰の件数と最新）などを出典つきで返します。法人番号公表データとインボイス登録の照合は、国税庁のアプリケーションIDが発行され次第使えるようになります。

## 出典

- 国税庁 法人番号公表サイト、インボイス公表サイト（準備中）、経済産業省 gBizINFO

## 使わないほうがよい場面

- 信用調査や与信の最終判断（専門の調査会社の範囲です）

## 関連ツール

- [payroll-mcp](https://payroll-mcp.vercel.app/)（給与・社会保険の確定計算）: 源泉所得税と社会保険料を確定計算します
- [subsidy-mcp](https://subsidy-mcp.vercel.app/)（補助金の締切）: 補助金・助成金の公募を検索し、締切が近いものを返します

## 開発

```bash
npm test   # ローカルテスト（実APIには接続しません）
```

認証情報は環境変数でのみ渡します（`HOJIN_BANGOU_APP_ID` / `INVOICE_KOHYO_APP_ID` / `GBIZINFO_TOKEN`）。コードやこの文書に認証情報を書くことはありません。

## ライセンス

MIT License（[LICENSE](LICENSE) 参照）
