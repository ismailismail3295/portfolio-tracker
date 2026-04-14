import type { Express, Request, Response } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { insertStockSchema } from "@shared/schema";

// ── Finnhub API key ────────────────────────────────────────────────────────────
const FINNHUB_KEY = process.env.FINNHUB_API_KEY ?? "";

function finnhubHeaders() {
  return { "X-Finnhub-Token": FINNHUB_KEY };
}

// ── Finnhub: real-time quote ───────────────────────────────────────────────────
async function fetchFinnhubQuote(ticker: string) {
  const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ticker)}`;
  const res = await fetch(url, { headers: finnhubHeaders() });
  if (!res.ok) throw new Error(`Finnhub quote ${res.status} for ${ticker}`);
  return res.json();
}

// ── Finnhub: company profile (name, currency) ─────────────────────────────────
async function fetchFinnhubProfile(ticker: string) {
  const url = `https://finnhub.io/api/v1/stock/profile2?symbol=${encodeURIComponent(ticker)}`;
  const res = await fetch(url, { headers: finnhubHeaders() });
  if (!res.ok) throw new Error(`Finnhub profile ${res.status} for ${ticker}`);
  return res.json();
}

// ── Finnhub: basic financials (PE, ROE, revenue growth, 52W H/L, etc.) ────────
async function fetchFinnhubMetrics(ticker: string) {
  const url = `https://finnhub.io/api/v1/stock/metric?symbol=${encodeURIComponent(ticker)}&metric=all`;
  const res = await fetch(url, { headers: finnhubHeaders() });
  if (!res.ok) throw new Error(`Finnhub metrics ${res.status} for ${ticker}`);
  return res.json();
}

// ── Finnhub: analyst price targets ────────────────────────────────────────────
async function fetchFinnhubTarget(ticker: string) {
  const url = `https://finnhub.io/api/v1/stock/price-target?symbol=${encodeURIComponent(ticker)}`;
  const res = await fetch(url, { headers: finnhubHeaders() });
  if (!res.ok) throw new Error(`Finnhub target ${res.status} for ${ticker}`);
  return res.json();
}

// ── Finnhub: 1-year daily candles (for technical fallback) ────────────────────
async function fetchFinnhubCandles(ticker: string) {
  const to = Math.floor(Date.now() / 1000);
  const from = to - 365 * 24 * 60 * 60;
  const url = `https://finnhub.io/api/v1/stock/candle?symbol=${encodeURIComponent(ticker)}&resolution=D&from=${from}&to=${to}`;
  const res = await fetch(url, { headers: finnhubHeaders() });
  if (!res.ok) throw new Error(`Finnhub candles ${res.status} for ${ticker}`);
  return res.json();
}

// ── Score computation ─────────────────────────────────────────────────────────
interface ScoreBreakdown {
  value: number | null;
  label: string;
  score: number;
  weight: number;
}

function computeScoreFromFundamentals(
  metrics: any,
  targetData: any,
  currentPrice: number
): {
  score: number;
  signal: "BUY" | "HOLD" | "SELL";
  breakdown: Record<string, ScoreBreakdown>;
} {
  const m = metrics?.metric ?? {};
  const breakdown: Record<string, ScoreBreakdown> = {};

  // 1. Forward P/E (25%)
  const forwardPE: number | null = m["peNormalizedAnnual"] ?? m["peTTM"] ?? null;
  let peBucketScore = 0;
  if (forwardPE !== null && forwardPE > 0) {
    if (forwardPE < 15) peBucketScore = 2;
    else if (forwardPE < 25) peBucketScore = 1;
    else if (forwardPE < 35) peBucketScore = 0;
    else peBucketScore = -1;
  }
  breakdown.forwardPE = { value: forwardPE, label: "Forward P/E", score: peBucketScore, weight: 25 };

  // 2. Revenue Growth YoY (20%) — Finnhub returns as percentage (e.g. 10.07 = 10.07%)
  const revGrowthPct: number | null = m["revenueGrowthTTMYoy"] ?? null;
  let growthScore = 0;
  if (revGrowthPct !== null) {
    if (revGrowthPct > 20) growthScore = 2;
    else if (revGrowthPct > 5) growthScore = 1;
    else if (revGrowthPct < 0) growthScore = -1;
  }
  breakdown.revenueGrowth = {
    value: revGrowthPct,
    label: "Revenue Growth YoY (%)",
    score: growthScore,
    weight: 20,
  };

  // 3. Analyst Target Upside (20%) — may be null on free Finnhub tier
  const targetMean: number | null = targetData?.targetMean ?? null;
  let upside: number | null = null;
  let upsideScore = 0;
  if (currentPrice > 0 && targetMean && targetMean > 0) {
    upside = ((targetMean - currentPrice) / currentPrice) * 100;
    if (upside > 20) upsideScore = 2;
    else if (upside > 5) upsideScore = 1;
    else if (upside < 0) upsideScore = -1;
  }
  breakdown.analystUpside = {
    value: upside !== null ? parseFloat(upside.toFixed(1)) : null,
    label: "Analyst Target Upside (%)",
    score: upsideScore,
    weight: upside !== null ? 20 : 0, // drop weight if data unavailable
  };

  // 4. Return on Equity (20%) — Finnhub: roeTTM as percentage (e.g. 159.94 = 159.94%)
  const roe: number | null = m["roeTTM"] ?? null;
  let roeScore = 0;
  if (roe !== null) {
    if (roe > 20) roeScore = 2;
    else if (roe > 10) roeScore = 1;
    else if (roe < 0) roeScore = -1;
  }
  breakdown.roe = { value: roe, label: "Return on Equity (%)", score: roeScore, weight: 20 };

  // 5. 52W Range Position (15%) — where in the yearly range is current price?
  const high52: number | null = m["52WeekHigh"] ?? null;
  const low52: number | null = m["52WeekLow"] ?? null;
  let pos52: number | null = null;
  let pos52Score = 0;
  if (high52 && low52 && high52 > low52 && currentPrice > 0) {
    pos52 = ((currentPrice - low52) / (high52 - low52)) * 100;
    if (pos52 < 30) pos52Score = 2;
    else if (pos52 < 60) pos52Score = 1;
    else if (pos52 < 80) pos52Score = 0;
    else pos52Score = -1;
  }
  breakdown.pos52 = {
    value: pos52 !== null ? parseFloat(pos52.toFixed(1)) : null,
    label: "52W Range Position (%)",
    score: pos52Score,
    weight: 15,
  };

  return finaliseScore(breakdown);
}

function computeScoreFromCandles(candleData: any): {
  score: number;
  signal: "BUY" | "HOLD" | "SELL";
  breakdown: Record<string, ScoreBreakdown>;
} {
  const closes: number[] = (candleData?.c ?? []).filter((v: any) => v !== null && v > 0);
  const volumes: number[] = (candleData?.v ?? []).filter((v: any) => v !== null && v > 0);
  const breakdown: Record<string, ScoreBreakdown> = {};

  if (closes.length < 2) {
    return { score: 33, signal: "HOLD", breakdown: {} };
  }

  const currentPrice = closes[closes.length - 1];
  const high52 = Math.max(...closes);
  const low52 = Math.min(...closes);

  // 1. 52-Week Position (25%)
  const range52 = high52 - low52;
  const pos52 = range52 > 0 ? ((currentPrice - low52) / range52) * 100 : 50;
  let pos52Score = 0;
  if (pos52 < 30) pos52Score = 2;
  else if (pos52 < 60) pos52Score = 1;
  else if (pos52 < 80) pos52Score = 0;
  else pos52Score = -1;
  breakdown.pos52 = { value: parseFloat(pos52.toFixed(1)), label: "52W Range Position (%)", score: pos52Score, weight: 25 };

  // 2. 3-Month Momentum (20%)
  const idx3m = Math.max(0, closes.length - 63);
  const ret3m = closes.length > 10 ? ((currentPrice - closes[idx3m]) / closes[idx3m]) * 100 : null;
  let momentumScore = 0;
  if (ret3m !== null) {
    if (ret3m > 20) momentumScore = 2;
    else if (ret3m > 5) momentumScore = 1;
    else if (ret3m < -10) momentumScore = -1;
  }
  breakdown.momentum = { value: ret3m !== null ? parseFloat(ret3m.toFixed(1)) : null, label: "3-Month Return (%)", score: momentumScore, weight: 20 };

  // 3. Price vs MA200 (20%)
  const ma200period = Math.min(200, closes.length);
  const ma200 = closes.slice(closes.length - ma200period).reduce((a, b) => a + b, 0) / ma200period;
  const ma50period = Math.min(50, closes.length);
  const ma50 = closes.slice(closes.length - ma50period).reduce((a, b) => a + b, 0) / ma50period;
  const maGap = ((currentPrice - ma200) / ma200) * 100;
  let maScore = 0;
  if (maGap > 5) maScore = 2;
  else if (maGap > 0) maScore = 1;
  else if (maGap > -10) maScore = 0;
  else maScore = -1;
  breakdown.movingAvg = { value: parseFloat(maGap.toFixed(1)), label: "Price vs MA200 (%)", score: maScore, weight: 20 };

  // 4. Volume Trend (20%)
  const vol20 = volumes.length >= 20 ? volumes.slice(volumes.length - 20).reduce((a, b) => a + b, 0) / 20 : null;
  const vol60 = volumes.length >= 60 ? volumes.slice(volumes.length - 60).reduce((a, b) => a + b, 0) / 60 : null;
  let volScore = 0;
  let volRatio: number | null = null;
  if (vol20 && vol60 && vol60 > 0) {
    volRatio = (vol20 / vol60) * 100;
    if (volRatio > 130) volScore = 2;
    else if (volRatio > 100) volScore = 1;
    else if (volRatio > 70) volScore = 0;
    else volScore = -1;
  }
  breakdown.volumeTrend = { value: volRatio !== null ? parseFloat(volRatio.toFixed(0)) : null, label: "Volume Trend (20d/60d %)", score: volScore, weight: 20 };

  // 5. MA50 vs MA200 (15%)
  const crossGap = ((ma50 - ma200) / ma200) * 100;
  let crossScore = 0;
  if (crossGap > 5) crossScore = 2;
  else if (crossGap > 0) crossScore = 1;
  else crossScore = -1;
  breakdown.maCross = { value: parseFloat(crossGap.toFixed(1)), label: "MA50 vs MA200 (%)", score: crossScore, weight: 15 };

  return finaliseScore(breakdown);
}

function finaliseScore(breakdown: Record<string, ScoreBreakdown>): {
  score: number;
  signal: "BUY" | "HOLD" | "SELL";
  breakdown: Record<string, ScoreBreakdown>;
} {
  const items = Object.values(breakdown);
  let weightedSum = 0;
  let totalWeight = 0;
  for (const { score: s, weight: w } of items) {
    weightedSum += s * w;
    totalWeight += w;
  }
  const rawAvg = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const score = Math.round(((rawAvg + 1) / 3) * 100);
  const clampedScore = Math.max(0, Math.min(100, score));

  let signal: "BUY" | "HOLD" | "SELL";
  if (clampedScore >= 60) signal = "BUY";
  else if (clampedScore >= 35) signal = "HOLD";
  else signal = "SELL";

  return { score: clampedScore, signal, breakdown };
}

export async function registerRoutes(httpServer: Server, app: Express) {
  // ── Stock CRUD ─────────────────────────────────────────────────────────────
  app.get("/api/stocks", (_req, res) => {
    res.json(storage.getAllStocks());
  });

  app.post("/api/stocks", (req, res) => {
    try {
      const data = insertStockSchema.parse(req.body);
      res.status(201).json(storage.createStock(data));
    } catch (err) {
      res.status(400).json({ error: String(err) });
    }
  });

  app.patch("/api/stocks/:id", (req, res) => {
    const id = parseInt(req.params.id);
    try {
      const partial = insertStockSchema.partial().parse(req.body);
      const updated = storage.updateStock(id, partial);
      if (!updated) return res.status(404).json({ error: "Not found" });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: String(err) });
    }
  });

  app.delete("/api/stocks/:id", (req, res) => {
    const id = parseInt(req.params.id);
    const ok = storage.deleteStock(id);
    if (!ok) return res.status(404).json({ error: "Not found" });
    res.json({ success: true });
  });

  // ── Finnhub quote proxy ────────────────────────────────────────────────────
  app.get("/api/quote/:ticker", async (req, res) => {
    try {
      const ticker = req.params.ticker.toUpperCase();

      if (!FINNHUB_KEY) {
        return res.status(503).json({ error: "FINNHUB_API_KEY not configured" });
      }

      const [quoteData, profileData, metricsData] = await Promise.allSettled([
        fetchFinnhubQuote(ticker),
        fetchFinnhubProfile(ticker),
        fetchFinnhubMetrics(ticker),
      ]);

      const q = quoteData.status === "fulfilled" ? quoteData.value : null;
      const p = profileData.status === "fulfilled" ? profileData.value : null;
      const m = metricsData.status === "fulfilled" ? metricsData.value : null;

      if (!q || q.c === 0) return res.status(404).json({ error: "Ticker not found or no data" });

      const currentPrice: number = q.c;
      const prevClose: number = q.pc;
      const change = currentPrice - prevClose;
      const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

      const high52: number | null = m?.metric?.["52WeekHigh"] ?? null;
      const low52: number | null = m?.metric?.["52WeekLow"] ?? null;

      res.json({
        ticker,
        name: (p?.name && p.name.trim()) ? p.name.trim() : ticker,
        price: currentPrice,
        currency: p?.currency ?? "USD",
        change,
        changePercent,
        high52,
        low52,
        volume: q.v ?? null,
        marketCap: p?.marketCapitalization ? p.marketCapitalization * 1e6 : null,
      });
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  // ── Indicator score ────────────────────────────────────────────────────────
  // Uses only /quote + /stock/metric (both free-tier Finnhub endpoints).
  // Analyst targets + candles require paid plans, so we skip them.
  app.get("/api/score/:ticker", async (req, res) => {
    try {
      const ticker = req.params.ticker.toUpperCase();

      if (!FINNHUB_KEY) {
        return res.status(503).json({ error: "FINNHUB_API_KEY not configured" });
      }

      const [quoteRes, metricsRes, targetRes] = await Promise.allSettled([
        fetchFinnhubQuote(ticker),
        fetchFinnhubMetrics(ticker),
        fetchFinnhubTarget(ticker),
      ]);

      const q = quoteRes.status === "fulfilled" ? quoteRes.value : null;
      const metricsData = metricsRes.status === "fulfilled" ? metricsRes.value : null;
      const targetData = targetRes.status === "fulfilled" ? targetRes.value : null;
      const currentPrice = q?.c ?? 0;

      if (!metricsData?.metric) {
        return res.status(500).json({ error: "Could not fetch metrics" });
      }

      const result = computeScoreFromFundamentals(metricsData, targetData, currentPrice);
      return res.json({ ...result, scoreType: "fundamental" });
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });
}
