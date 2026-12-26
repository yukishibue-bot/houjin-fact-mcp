// 法人ファクト照合MCP（最小版）
// 国税庁 法人番号公表データ / インボイス登録公表データ / METI gBizINFO を
// 1つのMCPサーバーから引けるようにする。MCP Streamable HTTP（ステートレス）。
//
// ツール:
//  - search_company_by_name      商号（会社名）から法人を検索する
//  - lookup_company              法人番号で正式商号・所在地＋公的実績＋インボイス登録をまとめて返す
//  - check_invoice_registration  T番号のインボイス登録有無（日付指定の有効性も可）
//
// 認証情報は環境変数（HOJIN_BANGOU_APP_ID / INVOICE_KOHYO_APP_ID / GBIZINFO_TOKEN）。
// 未設定の間、ツールは api_key_not_configured を構造化エラーで返す。

import {
  ApiKeyMissingError,
  houjinByName,
  houjinByNumber,
  invoiceByNumber,
  invoiceValidOn,
  gbizByNumber,
} from "../lib/apis.js";
import { wrapToolCall, requestContext } from "../lib/gateway.js";

const SERVER_INFO = { name: "houjin-fact-mcp", version: "0.1.0" };
const PROTOCOL_VERSION = "2025-03-26";
const SOURCE_NOTE =
  "出典: 国税庁 法人番号公表サイト・インボイス公表サイト、経済産業省 gBizINFO。提供: Studio Nova";

const TOOLS = [
  {
    name: "search_company_by_name",
    description:
      "会社名（商号）の一部から、日本の法人を検索します。使うとき: 取引先の正式な商号や法人番号を調べるとき、同名の会社を区別するとき。使わないとき: 個人事業主の検索（法人番号公表の対象外）。入力例: {\"name\": \"株式会社Larco\"}。返す項目: 正式商号・法人番号・所在地・登記状態。出典: 国税庁 法人番号公表サイト。",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "会社名（商号）の全部または一部。例: 株式会社Larco" },
      },
      required: ["name"],
    },
  },
  {
    name: "lookup_company",
    description:
      "法人番号（13桁）で会社を照合し、正式商号・所在地・登記状態、公的な活動実績の有無と件数（補助金・調達・表彰）、インボイス登録の有無を1回でまとめて返します。使うとき: 取引先の実在確認や与信の下調べをするとき。使わないとき: 与信の最終判断（公表データの範囲を超える情報は含みません）。入力例: {\"corporate_number\": \"3010001261843\"}。返す項目: 法人の基本情報、公的実績の有無と件数、インボイス登録の状態。出典: 国税庁 法人番号公表サイト・インボイス公表サイト、経済産業省 gBizINFO。",
    inputSchema: {
      type: "object",
      properties: {
        corporate_number: {
          type: "string",
          description: "法人番号13桁。例: 8011001150296",
          pattern: "^[0-9]{13}$",
        },
      },
      required: ["corporate_number"],
    },
  },
  {
    name: "check_invoice_registration",
    description:
      "登録番号（T＋13桁）が国税庁のインボイス制度の適格請求書発行事業者として登録されているかを照合します。使うとき: 受け取った請求書の登録番号をチェックするとき、過去の日付時点で有効だったかを確かめるとき（dayに日付を渡す）。使わないとき: 法人番号だけの照合（lookup_companyを使ってください）。入力例: {\"registration_number\": \"T3010001261843\"}。返す項目: 登録名・所在地・登録日・取消や失効の有無。出典: 国税庁 インボイス公表サイト。",
    inputSchema: {
      type: "object",
      properties: {
        registration_number: {
          type: "string",
          description: "登録番号。T＋13桁。例: T8011001150296",
          pattern: "^T[0-9]{13}$",
        },
        day: {
          type: "string",
          description: "任意。その日時点で有効だったかを確かめる日付（YYYY-MM-DD）",
          pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$",
        },
      },
      required: ["registration_number"],
    },
  },
];

function toolResult(obj, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(obj, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

function summarizeGbiz(body) {
  const infos = body?.["hojin-infos"] || [];
  if (!infos.length) return { found: false };
  const h = infos[0];
  const count = (k) => (Array.isArray(h[k]) ? h[k].length : 0);
  const latest = (k) => {
    const arr = Array.isArray(h[k]) ? h[k] : [];
    return arr.slice(0, 3).map((x) => ({ title: x.title || x.name || "", date: x.date_of_approval || x.date || "" }));
  };
  return {
    found: true,
    status: h.status || "",
    subsidy_count: count("subsidy"),
    procurement_count: count("procurement"),
    commendation_count: count("commendation"),
    latest_subsidies: latest("subsidy"),
    latest_procurements: latest("procurement"),
    latest_commendations: latest("commendation"),
  };
}

function summarizeInvoice(body) {
  const ann = body?.announcement || [];
  if (!ann.length) return { registered: false };
  const a = ann[0];
  return {
    registered: a.invalidFlag !== "1",
    name: a.name || "",
    address: a.address || "",
    registrationDate: a.registrationDate || "",
    disposalDate: a.disposalDate || "",
    expireDate: a.expireDate || "",
    invalidFlag: a.invalidFlag || "",
  };
}

async function callTool(name, args) {
  try {
    if (name === "search_company_by_name") {
      const name = String(args?.name || "").trim();
      if (!name) return toolResult({ error: "invalid_argument", detail: "name is required" }, true);
      const { status, body } = await houjinByName(name);
      if (status !== 200) return toolResult({ error: "upstream_error", api: "houjin-bangou", status }, true);
      return toolResult({
        source: "国税庁 法人番号公表データ",
        lastUpdateDate: body.lastUpdateDate,
        count: body.count,
        corporations: body.corporations.slice(0, 20).map((c) => ({
          corporateNumber: c.corporateNumber,
          name: c.name,
          address: c.addressInside,
          postCode: c.postCode,
          status: c.status,
          closeDate: c.closeDate,
        })),
      });
    }
    if (name === "lookup_company") {
      const num = String(args?.corporate_number || "").trim();
      if (!/^[0-9]{13}$/.test(num)) {
        return toolResult({ error: "invalid_argument", detail: "corporate_number must be 13 digits" }, true);
      }
      const out = { corporate_number: num };
      try {
        const h = await houjinByNumber(num);
        out.identity =
          h.status === 200 && h.body.corporations.length
            ? { source: "国税庁 法人番号公表データ", ...h.body.corporations[0] }
            : { source: "国税庁 法人番号公表データ", found: false, status: h.status };
      } catch (e) {
        if (!(e instanceof ApiKeyMissingError)) throw e;
        out.identity = { source: "国税庁 法人番号公表データ", error: "api_key_not_configured" };
      }
      try {
        const g = await gbizByNumber(num);
        out.activity = { source: "METI gBizINFO", ...(g.status === 200 ? summarizeGbiz(g.body) : { found: false, status: g.status }) };
      } catch (e) {
        if (!(e instanceof ApiKeyMissingError)) throw e;
        out.activity = { source: "METI gBizINFO", error: "api_key_not_configured" };
      }
      try {
        const inv = await invoiceByNumber("T" + num);
        out.invoice = { source: "国税庁 インボイス公表データ", ...(inv.status === 200 ? summarizeInvoice(inv.body) : { registered: false, status: inv.status }) };
      } catch (e) {
        if (!(e instanceof ApiKeyMissingError)) throw e;
        out.invoice = { source: "国税庁 インボイス公表データ", error: "api_key_not_configured" };
      }
      return toolResult(out);
    }
    if (name === "check_invoice_registration") {
      const t = String(args?.registration_number || "").trim();
      if (!/^T[0-9]{13}$/.test(t)) {
        return toolResult({ error: "invalid_argument", detail: "registration_number must be T + 13 digits" }, true);
      }
      const { status, body } = await invoiceByNumber(t);
      if (status !== 200) return toolResult({ error: "upstream_error", api: "invoice-kohyo", status }, true);
      const out = { source: "国税庁 インボイス公表データ", ...summarizeInvoice(body) };
      if (args?.day) {
        const v = await invoiceValidOn(t, String(args.day));
        out.validOn = { day: args.day, status: v.status, body: v.body };
      }
      return toolResult(out);
    }
    return toolResult({ error: "unknown_tool", detail: name }, true);
  } catch (e) {
    if (e instanceof ApiKeyMissingError) {
      return toolResult(
        { error: "api_key_not_configured", api: e.api, detail: "公式APIのアプリケーションID/トークンが未設定です（発行待ち）。" },
        true,
      );
    }
    return toolResult({ error: "internal_error", detail: String(e?.message || e) }, true);
  }
}

async function handleRpc(msg, ctx) {
  const { id, method, params } = msg || {};
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const replyError = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call":
      return reply(await wrapToolCall(ctx, SERVER_INFO.name, SOURCE_NOTE, params?.name, () => callTool(params?.name, params?.arguments || {}), toolResult));
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;
    default:
      return id === undefined ? null : replyError(-32601, `method not found: ${method}`);
  }
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    res.status(200).json({
      name: SERVER_INFO.name,
      version: SERVER_INFO.version,
      description: "日本の法人の実在・インボイス登録・公的実績を公式データで照合するMCPサーバー",
      mcp_endpoint: "/mcp",
      tools: TOOLS.map((t) => t.name),
    });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
      return;
    }
  }
  const messages = Array.isArray(body) ? body : [body];
  const replies = [];
  for (const m of messages) {
    const r = await handleRpc(m, requestContext(req));
    if (r) replies.push(r);
  }
  if (!replies.length) {
    res.status(202).end();
    return;
  }
  res.status(200).json(Array.isArray(body) ? replies : replies[0]);
}
