// ローカルテスト: XMLパーサとRPCハンドラ（キー未設定時の構造化エラー）を確認する。
// 実APIへの接続はしない（認証情報の発行待ちのため）。
import assert from "node:assert";
import { parseHoujinXml } from "../lib/apis.js";

const FIXTURE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<corporations>
  <lastUpdateDate>2026-11-18</lastUpdateDate><count>1</count>
  <divideNumber>1</divideNumber><divideSize>1</divideSize>
  <corporation>
    <sequenceNumber>1</sequenceNumber>
    <corporateNumber>8011001150296</corporateNumber>
    <process>01</process><correct>0</correct>
    <updateDate>2026-01-07</updateDate>
    <changeDate>2026-01-07</changeDate>
    <name>株式会社サンプル</name>
    <addressInside>東京都渋谷区</addressInside>
    <status>登記記録の閉鎖等</status>
  </corporation>
</corporations>`;

const parsed = parseHoujinXml(FIXTURE_XML);
assert.equal(parsed.count, 1);
assert.equal(parsed.corporations[0].corporateNumber, "8011001150296");
assert.equal(parsed.corporations[0].name, "株式会社サンプル");
assert.equal(parsed.corporations[0].addressInside, "東京都渋谷区");
console.log("parseHoujinXml: OK");

// RPCハンドラ: モック req/res で initialize / tools/list / tools/call を確認
process.env.HOJIN_BANGOU_APP_ID = "";
process.env.INVOICE_KOHYO_APP_ID = "";
process.env.GBIZINFO_TOKEN = "";
const handler = (await import("../api/mcp.js")).default;

function mockRes() {
  return {
    statusCode: null,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.payload = obj; return this; },
    end() { return this; },
  };
}

let res = mockRes();
await handler({ method: "POST", body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } }, res);
assert.equal(res.payload.result.serverInfo.name, "houjin-fact-mcp");
console.log("initialize: OK");

res = mockRes();
await handler({ method: "POST", body: { jsonrpc: "2.0", id: 2, method: "tools/list" } }, res);
assert.deepEqual(
  res.payload.result.tools.map((t) => t.name),
  ["search_company_by_name", "lookup_company", "check_invoice_registration"],
);
console.log("tools/list: OK");

res = mockRes();
await handler(
  { method: "POST", body: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_company_by_name", arguments: { name: "株式会社Larco" } } } },
  res,
);
const callText = res.payload.result.content[0].text;
assert.match(callText, /api_key_not_configured/);
assert.equal(res.payload.result.isError, true);
console.log("tools/call (key missing -> structured error): OK");

res = mockRes();
await handler(
  { method: "POST", body: { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "check_invoice_registration", arguments: { registration_number: "123" } } } },
  res,
);
assert.match(res.payload.result.content[0].text, /invalid_argument/);
console.log("tools/call (invalid argument): OK");

console.log("ALL TESTS PASSED");
