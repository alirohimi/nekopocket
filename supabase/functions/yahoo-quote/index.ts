// yahoo-quote — stateless CORS-open Yahoo Finance v8 chart proxy.
//
// PROBLEM: query1.finance.yahoo.com does not return CORS headers to browsers,
// so GitHub Pages / PWA fetches for ETFs, stocks, and gold (CSPX.L, GLDM,
// ^GSPC, GC=F, 1155.KL) fail in the browser and fall back to flat refPrices.
//
// FIX: server-side fetch from Supabase Edge Function with ACAO:* and 60s
// edge caching. No credentials or user data ever transit this endpoint.

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
} as const;

const SYMBOL_RE = /^[A-Za-z0-9.^=-]{1,24}$/;
// A fixed, reviewed basket only. Existing quote traffic keeps its old range.
const STATEMENT_SYMBOLS = new Set(["CSPX.L", "GLDM", "GLD", "BB3M.L"]);
const MARKET_HISTORY_SYMBOLS = new Set(["CSPX.L","VWRA.L","VUAA.L","VUSA.L","SWDA.L","IWDA.L","GLD","GLDM","SPY","VOO","VTI","QQQ","AAPL","MSFT","NVDA","TSLA","AMZN","GOOGL","META","MSTR","BND","AGG","VT","BB3M.L","GC=F","^GSPC"]);

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (req.method !== "GET") {
    return jsonError(405, "GET only");
  }

  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "").trim();
  if (!symbol || !SYMBOL_RE.test(symbol)) {
    return jsonError(400, "Invalid or missing ?symbol=");
  }

  const statementRange = url.searchParams.get("range") === "5d";
  if (statementRange && !STATEMENT_SYMBOLS.has(symbol)) {
    return jsonError(400, "Historical statement data is not available for this symbol");
  }
  const marketRange = url.searchParams.get("range") === "1mo";
  if (marketRange && !MARKET_HISTORY_SYMBOLS.has(symbol)) return jsonError(400, "Market history not available for this symbol");
  const range = statementRange ? "5d" : marketRange ? "1mo" : "1d";
  const upstream = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;
  let up: Response;
  try {
    up = await fetch(upstream, {
      signal: AbortSignal.timeout(8000), redirect: "error",
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; OmniFlow/1.0)",
      },
    });
  } catch (e) {
    return jsonError(
      502,
      `Yahoo fetch failed: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  const text = await up.text();
  return new Response(text, {
    status: up.status,
    headers: {
      ...CORS,
      "content-type": up.headers.get("content-type") ?? "application/json",
      "cache-control": up.ok ? (statementRange || marketRange ? "public, max-age=300" : "public, max-age=60") : "no-store",
    },
  });
});
