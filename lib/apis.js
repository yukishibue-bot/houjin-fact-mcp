// 公式APIクライアント（法人番号 / インボイス公表 / gBizINFO）
// 認証情報は環境変数からのみ読む。キーが無い場合は構造化エラーを返す。
// - HOJIN_BANGOU_APP_ID : 法人番号Web-API アプリケーションID（クエリ id）
// - INVOICE_KOHYO_APP_ID: インボイス公表Web-API アプリケーションID（クエリ id）
// - GBIZINFO_TOKEN      : gBizINFO トークン（ヘッダ X-hojinInfo-api-token）

const HOJIN_BASE = "https://api.houjin-bangou.nta.go.jp/4";
const INVOICE_BASE = "https://web-api.invoice-kohyo.nta.go.jp/1";
// gBizINFOは現行REST API v2（https://api.info.gbiz.go.jp/hojin）が正本。
// 接続済みコネクタのクライアントはv1前提のため、トークン取得時に実仕様で
// 疎通確認し、必要なら GBIZ_BASE_URL で差し替える。
const GBIZ_BASE = process.env.GBIZ_BASE_URL || "https://api.info.gbiz.go.jp/hojin/v2/hojin";

export class ApiKeyMissingError extends Error {
  constructor(api) {
    super(`api_key_not_configured: ${api}`);
    this.api = api;
  }
}

function requireEnv(name, api) {
  const v = process.env[name];
  if (!v) throw new ApiKeyMissingError(api);
  return v;
}

async function getText(url, headers = {}) {
  const res = await fetch(url, { headers, redirect: "manual" });
  const text = await res.text();
  return { status: res.status, text };
}

async function getJson(url, headers = {}) {
  const { status, text } = await getText(url, headers);
  try {
    return { status, body: JSON.parse(text) };
  } catch {
    return { status, body: { raw: text.slice(0, 1000) } };
  }
}

// 法人番号APIはXMLのみ。corporation要素は子要素がすべて平文という既知の形なので、
// その形に限って軽く読む（任意XMLのパーサではない）。
export function parseHoujinXml(xml) {
  const grab = (tag, src) => {
    const m = src.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
    return m ? m[1].trim() : "";
  };
  const out = {
    lastUpdateDate: grab("lastUpdateDate", xml),
    count: Number(grab("count", xml) || 0),
    corporations: [],
  };
  const blocks = xml.match(/<corporation>[\s\S]*?<\/corporation>/g) || [];
  for (const b of blocks) {
    const inner = b.replace(/^<corporation>/, "").replace(/<\/corporation>$/, "");
    const corp = {};
    for (const m of inner.matchAll(/<([a-zA-Z]+)>([\s\S]*?)<\/\1>/g)) {
      corp[m[1]] = m[2].trim();
    }
    out.corporations.push({
      corporateNumber: corp.corporateNumber || "",
      name: corp.name || "",
      nameImageId: corp.nameImageId || "",
      furigana: corp.furigana || "",
      kind: corp.kind || "",
      prefectureName: corp.prefectureName || "",
      cityName: corp.cityName || "",
      streetNumber: corp.streetNumber || "",
      addressInside: corp.addressInside || "",
      postCode: corp.postCode || "",
      status: corp.status || "",
      closeDate: corp.closeDate || "",
      updateDate: corp.updateDate || "",
      changeDate: corp.changeDate || "",
    });
  }
  return out;
}

export async function houjinByNumber(number) {
  const id = requireEnv("HOJIN_BANGOU_APP_ID", "houjin-bangou");
  const url = `${HOJIN_BASE}/num?id=${encodeURIComponent(id)}&number=${encodeURIComponent(number)}&type=02&history=0`;
  const { status, text } = await getText(url);
  if (status !== 200) return { status, body: { raw: text.slice(0, 1000) } };
  return { status, body: parseHoujinXml(text) };
}

export async function houjinByName(name, mode = 1) {
  const id = requireEnv("HOJIN_BANGOU_APP_ID", "houjin-bangou");
  const q = new URLSearchParams({ id, name, type: "02", mode: String(mode), kind: "01", divide: "1" });
  const { status, text } = await getText(`${HOJIN_BASE}/name?${q}`);
  if (status !== 200) return { status, body: { raw: text.slice(0, 1000) } };
  return { status, body: parseHoujinXml(text) };
}

export async function invoiceByNumber(tNumber) {
  const id = requireEnv("INVOICE_KOHYO_APP_ID", "invoice-kohyo");
  const q = new URLSearchParams({ id, number: tNumber, type: "21", history: "0" });
  return getJson(`${INVOICE_BASE}/num?${q}`);
}

export async function invoiceValidOn(tNumber, day) {
  const id = requireEnv("INVOICE_KOHYO_APP_ID", "invoice-kohyo");
  const q = new URLSearchParams({ id, number: tNumber, type: "21", day });
  return getJson(`${INVOICE_BASE}/valid?${q}`);
}

export async function gbizByNumber(number) {
  const token = requireEnv("GBIZINFO_TOKEN", "gbizinfo");
  return getJson(`${GBIZ_BASE}/${encodeURIComponent(number)}`, {
    "X-hojinInfo-api-token": token,
  });
}
