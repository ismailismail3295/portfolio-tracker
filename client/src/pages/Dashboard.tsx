import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Plus, RefreshCw, Trash2, Edit2, TrendingUp, TrendingDown, Minus, Info, X, ChevronUp, ChevronDown
} from "lucide-react";
import type { Stock } from "@shared/schema";

// ─── Types ──────────────────────────────────────────────────────────────────
interface QuoteData {
  ticker: string;
  name: string;
  price: number;
  currency: string;
  change: number;
  changePercent: number;
  high52: number;
  low52: number;
  volume: number;
  marketCap: number | null;
}

interface ScoreData {
  score: number;
  signal: "BUY" | "HOLD" | "SELL";
  scoreType?: "fundamental" | "technical";
  breakdown: Record<string, { value: number | null; label: string; score: number; weight: number }>;
}

type SortKey = "ticker" | "price" | "change" | "score" | "savings" | "pl" | "recsavings";
type SortDir = "asc" | "desc";

// ─── Helpers ─────────────────────────────────────────────────────────────────
function fmt(v: number | null | undefined, decimals = 2, prefix = "") {
  if (v === null || v === undefined || isNaN(v)) return "–";
  return `${prefix}${v.toLocaleString("de-DE", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}
function fmtEur(v: number | null | undefined) {
  if (v === null || v === undefined || isNaN(v)) return "–";
  return `€ ${v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtPct(v: number | null | undefined) {
  if (v === null || v === undefined || isNaN(v)) return "–";
  return `${v >= 0 ? "+" : ""}${v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
}
function fmtLarge(v: number | null | undefined) {
  if (!v) return "–";
  if (v >= 1e12) return `${(v / 1e12).toFixed(2)} T`;
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)} B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)} M`;
  return String(v);
}

const signalClass: Record<string, string> = {
  BUY: "signal-buy",
  HOLD: "signal-hold",
  SELL: "signal-sell",
};
const signalBarClass: Record<string, string> = {
  BUY: "score-bar-fill-buy",
  HOLD: "score-bar-fill-hold",
  SELL: "score-bar-fill-sell",
};

// ─── Logo SVG ─────────────────────────────────────────────────────────────────
function LogoSVG() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-label="Portfolio Tracker" xmlns="http://www.w3.org/2000/svg">
      <rect width="28" height="28" rx="6" fill="#0c4a6e" />
      <polyline
        points="3,20 8,13 13,16 19,9 25,13"
        fill="none"
        stroke="#38bdf8"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="25" cy="13" r="1.8" fill="#38bdf8" />
    </svg>
  );
}

// ─── Score Cell ───────────────────────────────────────────────────────────────
function ScoreCell({ ticker, onDataLoaded }: { ticker: string; onDataLoaded?: (d: ScoreData) => void }) {
  const { data, isLoading } = useQuery<ScoreData>({
    queryKey: ["/api/score", ticker],
    queryFn: () => apiRequest("GET", `/api/score/${ticker}`).then((r) => r.json()),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  useEffect(() => {
    if (data && onDataLoaded) onDataLoaded(data);
  }, [data]);

  if (isLoading)
    return (
      <div className="flex items-center gap-2">
        <div className="skeleton h-3 w-20 rounded" />
        <div className="skeleton h-5 w-10 rounded" />
      </div>
    );

  if (!data)
    return <span className="text-muted-foreground text-sm">N/A</span>;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center gap-2 cursor-default" data-testid={`score-${ticker}`}>
            <div className="flex flex-col gap-0.5 w-20">
              <div className="flex justify-between items-center">
                <span className="text-xs text-muted-foreground mono">{data.score}</span>
              </div>
              <div className="h-1.5 w-full bg-secondary rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${signalBarClass[data.signal]}`}
                  style={{ width: `${data.score}%` }}
                />
              </div>
            </div>
            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded-full ${signalClass[data.signal]}`}
              data-testid={`signal-${ticker}`}
            >
              {data.signal} &middot; €{SAVINGS_REC[data.signal]?.amount ?? 0}
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="left" className="w-72 p-3 text-xs bg-card border border-border">
          <div className="font-semibold mb-2 text-sm">Score Breakdown</div>
          <div className="space-y-1.5">
            {Object.entries(data.breakdown).map(([key, b]) => (
              <div key={key} className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground truncate">{b.label}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="mono text-foreground">
                    {b.value !== null ? fmt(b.value, 1) : "–"}
                  </span>
                  <span
                    className={`w-5 text-center font-bold ${
                      b.score > 0 ? "text-green-400" : b.score < 0 ? "text-red-400" : "text-muted-foreground"
                    }`}
                  >
                    {b.score > 0 ? `+${b.score}` : b.score}
                  </span>
                  <span className="text-muted-foreground w-8 text-right">{b.weight}%</span>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 pt-2 border-t border-border text-muted-foreground leading-relaxed">
            Score 60–100 = BUY · 35–59 = HOLD · 0–34 = SELL
            {data.scoreType && (
              <span className="ml-2 text-xs opacity-70">[{data.scoreType}]</span>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// ─── Savings Recommendation Cell ────────────────────────────────────────────
// BUY → €40/mo (strong case) · HOLD → €20/mo (standard) · SELL → €0/mo (skip)
const SAVINGS_REC: Record<string, { amount: number; label: string; cls: string }> = {
  BUY:  { amount: 40, label: "€ 40", cls: "text-green-400" },
  HOLD: { amount: 20, label: "€ 20", cls: "text-yellow-400" },
  SELL: { amount: 0,  label: "€ 0",  cls: "text-red-400" },
};

function SavingsRecCell({ ticker, refreshKey }: { ticker: string; refreshKey: number }) {
  const { data, isLoading } = useQuery<ScoreData>({
    queryKey: ["/api/score", ticker],
    queryFn: () => apiRequest("GET", `/api/score/${ticker}`).then((r) => r.json()),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  if (isLoading)
    return <div className="skeleton h-4 w-10 rounded inline-block" />;

  if (!data)
    return <span className="text-muted-foreground text-sm">–</span>;

  const rec = SAVINGS_REC[data.signal];
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={`mono text-sm font-semibold cursor-default ${rec.cls}`}>
            {rec.label}<span className="text-muted-foreground text-xs font-normal">/mo</span>
          </span>
        </TooltipTrigger>
        <TooltipContent side="left" className="text-xs bg-card border border-border">
          <p className="font-semibold mb-1">Savings Recommendation</p>
          <p className="text-muted-foreground">
            {data.signal === "BUY"  && "Strong case — invest €40/month"}
            {data.signal === "HOLD" && "Standard case — invest €20/month"}
            {data.signal === "SELL" && "Weak case — hold off (€0/month)"}
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// ─── Quote Cell ───────────────────────────────────────────────────────────────
function QuoteCell({ ticker, onDataLoaded }: { ticker: string; onDataLoaded?: (d: QuoteData) => void }) {
  const { data, isLoading } = useQuery<QuoteData>({
    queryKey: ["/api/quote", ticker],
    queryFn: () =>
      apiRequest("GET", `/api/quote/${ticker}`).then((r) => r.json()),
    staleTime: 2 * 60 * 1000,
    retry: 1,
  });

  useEffect(() => {
    if (data && onDataLoaded) onDataLoaded(data);
  }, [data]);

  if (isLoading)
    return (
      <div className="flex flex-col gap-1">
        <div className="skeleton h-4 w-24 rounded" />
        <div className="skeleton h-3 w-16 rounded" />
      </div>
    );
  if (!data)
    return <span className="text-muted-foreground text-sm">Error</span>;

  const positive = (data.changePercent ?? 0) >= 0;
  return (
    <div className="flex flex-col">
      <span className="mono font-semibold text-sm" data-testid={`price-${ticker}`}>
        {fmtEur(data.price)}
      </span>
      <span className={`mono text-xs ${positive ? "positive" : "negative"}`}>
        {positive ? "▲" : "▼"} {fmtPct(data.changePercent)}
      </span>
    </div>
  );
}

// ─── Inline Savings Cell (auto-save on blur / Enter) ────────────────────────
function InlineSavingsCell({
  stockId,
  initialValue,
  onSaved,
}: {
  stockId: number;
  initialValue: number | null | undefined;
  onSaved: (newValue: number | null) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const saveMutation = useMutation({
    mutationFn: (value: number | null) =>
      apiRequest("PATCH", `/api/stocks/${stockId}`, { monthlySavings: value }).then((r) => r.json()),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["/api/stocks"] });
      onSaved(updated.monthlySavings ?? null);
    },
    onError: () => {
      toast({ title: "Save failed", description: "Could not update savings.", variant: "destructive" });
    },
  });

  const startEdit = useCallback(() => {
    setDraft(initialValue != null ? String(initialValue) : "");
    setEditing(true);
    // focus after render
    setTimeout(() => inputRef.current?.select(), 0);
  }, [initialValue]);

  const commit = useCallback(() => {
    setEditing(false);
    const trimmed = draft.trim().replace(",", ".");
    const parsed = trimmed === "" ? null : parseFloat(trimmed);
    const prev = initialValue ?? null;
    const next = isNaN(parsed as number) ? null : parsed;
    if (next === prev) return; // no change
    saveMutation.mutate(next);
  }, [draft, initialValue, saveMutation]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); commit(); }
    if (e.key === "Escape") { setEditing(false); }
  };

  if (editing) {
    return (
      <div className="flex items-center justify-end gap-1">
        <span className="text-muted-foreground text-xs">€</span>
        <input
          ref={inputRef}
          type="number"
          min="0"
          step="10"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={handleKeyDown}
          autoFocus
          className="w-20 text-right mono text-sm bg-secondary border border-border rounded px-2 py-0.5 focus:outline-none focus:ring-1 focus:ring-ring"
          data-testid={`savings-input-${stockId}`}
        />
        <span className="text-muted-foreground text-xs">/mo</span>
      </div>
    );
  }

  return (
    <button
      onClick={startEdit}
      title="Click to edit"
      className="group flex items-center justify-end gap-0.5 cursor-pointer rounded px-1 hover:bg-secondary transition-colors w-full"
      data-testid={`savings-btn-${stockId}`}
    >
      {initialValue != null && initialValue > 0 ? (
        <span className="mono text-sm text-foreground" data-testid={`savings-${stockId}`}>
          {fmtEur(initialValue)}<span className="text-muted-foreground text-xs">/mo</span>
        </span>
      ) : (
        <span className="text-muted-foreground text-sm group-hover:text-foreground transition-colors">+ add</span>
      )}
    </button>
  );
}

function PLCell({
  ticker,
  avgBuyPrice,
  shares,
}: {
  ticker: string;
  avgBuyPrice: number | null | undefined;
  shares: number | null | undefined;
}) {
  const { data } = useQuery<QuoteData>({
    queryKey: ["/api/quote", ticker],
    staleTime: 2 * 60 * 1000,
    retry: 1,
  });

  if (!avgBuyPrice || !shares || !data?.price)
    return <span className="text-muted-foreground text-sm">–</span>;

  const costBasis = avgBuyPrice * shares;
  const currentValue = data.price * shares;
  const plAbs = currentValue - costBasis;
  const plPct = (plAbs / costBasis) * 100;
  const positive = plAbs >= 0;

  return (
    <div className="flex flex-col">
      <span className={`mono text-sm font-medium ${positive ? "positive" : "negative"}`}>
        {positive ? "+" : ""}
        {fmtEur(plAbs)}
      </span>
      <span className={`mono text-xs ${positive ? "positive" : "negative"}`}>
        {fmtPct(plPct)}
      </span>
    </div>
  );
}

// ─── Add / Edit Modal ─────────────────────────────────────────────────────────
interface StockFormData {
  ticker: string;
  name: string;
  avgBuyPrice: string;
  shares: string;
  monthlySavings: string;
  notes: string;
}

const emptyForm: StockFormData = {
  ticker: "",
  name: "",
  avgBuyPrice: "",
  shares: "",
  monthlySavings: "",
  notes: "",
};

function StockModal({
  open,
  onClose,
  editStock,
}: {
  open: boolean;
  onClose: () => void;
  editStock?: Stock | null;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState<StockFormData>(emptyForm);
  const [tickerLookupName, setTickerLookupName] = useState<string>("");
  const [lookingUp, setLookingUp] = useState(false);

  useEffect(() => {
    if (editStock) {
      setForm({
        ticker: editStock.ticker,
        name: editStock.name,
        avgBuyPrice: editStock.avgBuyPrice?.toString() ?? "",
        shares: editStock.shares?.toString() ?? "",
        monthlySavings: editStock.monthlySavings?.toString() ?? "",
        notes: editStock.notes ?? "",
      });
    } else {
      setForm(emptyForm);
      setTickerLookupName("");
    }
  }, [editStock, open]);

  async function lookupTicker() {
    if (!form.ticker) return;
    setLookingUp(true);
    try {
      const res = await fetch(`/api/quote/${form.ticker.toUpperCase().trim()}`);
      if (res.ok) {
        const d: QuoteData = await res.json();
        const displayName = d.name || d.ticker;
        const priceStr = d.price ? ` · €${d.price.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "";
        setTickerLookupName(`${displayName}${priceStr}`);
        setForm((f) => ({ ...f, name: displayName, ticker: d.ticker }));
      } else {
        setTickerLookupName("⚠️ Ticker not found");
      }
    } catch {
      setTickerLookupName("⚠️ Lookup failed — server unreachable");
    }
    setLookingUp(false);
  }

  const createMutation = useMutation({
    mutationFn: (data: any) => apiRequest("POST", "/api/stocks", data).then((r) => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/stocks"] });
      toast({ title: "Stock added", description: `${form.ticker} added to portfolio` });
      onClose();
    },
    onError: (e) => toast({ title: "Error", description: String(e), variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) =>
      apiRequest("PATCH", `/api/stocks/${id}`, data).then((r) => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/stocks"] });
      toast({ title: "Stock updated" });
      onClose();
    },
    onError: (e) => toast({ title: "Error", description: String(e), variant: "destructive" }),
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      ticker: form.ticker.toUpperCase().trim(),
      name: form.name.trim() || form.ticker.toUpperCase().trim(),
      avgBuyPrice: form.avgBuyPrice ? parseFloat(form.avgBuyPrice.replace(",", ".")) : null,
      shares: form.shares ? parseFloat(form.shares.replace(",", ".")) : null,
      monthlySavings: form.monthlySavings ? parseFloat(form.monthlySavings.replace(",", ".")) : null,
      notes: form.notes || null,
    };
    if (editStock) {
      updateMutation.mutate({ id: editStock.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-card border border-border text-foreground max-w-md">
        <DialogHeader>
          <DialogTitle>{editStock ? "Edit Stock" : "Add Stock"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="space-y-1.5">
            <Label htmlFor="ticker">Ticker Symbol *</Label>
            <div className="flex gap-2">
              <Input
                id="ticker"
                data-testid="input-ticker"
                value={form.ticker}
                onChange={(e) => setForm((f) => ({ ...f, ticker: e.target.value.toUpperCase() }))}
                placeholder="e.g. AAPL or AAPL.DE"
                required
                className="font-mono uppercase"
                disabled={!!editStock}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={lookupTicker}
                disabled={lookingUp || !form.ticker}
                data-testid="button-lookup"
              >
                {lookingUp ? "…" : "Lookup"}
              </Button>
            </div>
            {tickerLookupName && (
              <p className={`text-xs ${tickerLookupName.startsWith("⚠️") ? "text-red-400" : "text-sky-400"}`}>
                {tickerLookupName}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="name">Company Name</Label>
            <Input
              id="name"
              data-testid="input-name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Auto-filled by Lookup"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="avgBuyPrice">Avg. Buy Price (€)</Label>
              <Input
                id="avgBuyPrice"
                data-testid="input-avg-buy-price"
                value={form.avgBuyPrice}
                onChange={(e) => setForm((f) => ({ ...f, avgBuyPrice: e.target.value }))}
                placeholder="0.00"
                type="text"
                inputMode="decimal"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shares">Shares Owned</Label>
              <Input
                id="shares"
                data-testid="input-shares"
                value={form.shares}
                onChange={(e) => setForm((f) => ({ ...f, shares: e.target.value }))}
                placeholder="0"
                type="text"
                inputMode="decimal"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="monthlySavings">
              Monthly Savings Rate (€/month)
            </Label>
            <Input
              id="monthlySavings"
              data-testid="input-monthly-savings"
              value={form.monthlySavings}
              onChange={(e) => setForm((f) => ({ ...f, monthlySavings: e.target.value }))}
              placeholder="e.g. 100"
              type="text"
              inputMode="decimal"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="notes">Notes (optional)</Label>
            <Input
              id="notes"
              data-testid="input-notes"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. Long-term hold"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} data-testid="button-submit">
              {isPending ? "Saving…" : editStock ? "Save Changes" : "Add Stock"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Score Method Info Modal ──────────────────────────────────────────────────
function ScoreInfoModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-card border border-border text-foreground max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Score Indicator — Methodology</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 text-sm leading-relaxed mt-2">
          <p className="text-muted-foreground">
            The score (0–100) is a weighted composite of five fundamental indicators pulled live from Yahoo Finance. It is inspired by Seeking Alpha's Quant Rating system but simplified for personal use.
          </p>

          <div className="space-y-3">
            {[
              {
                name: "Forward P/E Ratio",
                weight: "25%",
                desc: "Measures how expensive the stock is relative to next year's expected earnings.",
                scoring: [
                  ["< 15", "+2 (cheap — strong value signal)"],
                  ["15–25", "+1 (fair)"],
                  ["25–35", "0 (moderately expensive)"],
                  ["> 35", "−1 (very expensive)"],
                ],
              },
              {
                name: "PEG Ratio",
                weight: "20%",
                desc: "Adjusts P/E for earnings growth. A PEG < 1 means you're paying less than the growth rate justifies.",
                scoring: [
                  ["< 1", "+2 (undervalued relative to growth)"],
                  ["1–2", "+1 (fair)"],
                  ["> 2", "0 (overvalued)"],
                ],
              },
              {
                name: "Revenue Growth YoY",
                weight: "20%",
                desc: "Year-over-year top-line growth. High-growth companies deserve premium multiples.",
                scoring: [
                  ["> 20%", "+2 (strong growth)"],
                  ["5–20%", "+1 (healthy)"],
                  ["0–5%", "0 (stagnant)"],
                  ["< 0%", "−1 (shrinking)"],
                ],
              },
              {
                name: "Analyst Upside",
                weight: "20%",
                desc: "Gap between current price and analyst consensus 12-month price target.",
                scoring: [
                  ["> 20%", "+2 (significant upside)"],
                  ["5–20%", "+1 (moderate upside)"],
                  ["0–5%", "0 (fairly priced)"],
                  ["< 0%", "−1 (overpriced vs target)"],
                ],
              },
              {
                name: "Return on Equity (ROE)",
                weight: "15%",
                desc: "How efficiently management generates profit from shareholder capital.",
                scoring: [
                  ["> 20%", "+2 (excellent)"],
                  ["10–20%", "+1 (good)"],
                  ["0–10%", "0 (mediocre)"],
                  ["< 0%", "−1 (destroying value)"],
                ],
              },
            ].map((item) => (
              <div key={item.name} className="border border-border rounded-lg p-3 space-y-2">
                <div className="flex items-start justify-between">
                  <span className="font-semibold text-foreground">{item.name}</span>
                  <span className="text-xs bg-sky-500/10 text-sky-400 border border-sky-500/20 px-2 py-0.5 rounded-full">
                    {item.weight}
                  </span>
                </div>
                <p className="text-muted-foreground text-xs">{item.desc}</p>
                <div className="grid grid-cols-1 gap-0.5 text-xs">
                  {item.scoring.map(([range, label]) => (
                    <div key={range} className="flex gap-2">
                      <span className="mono text-sky-400 w-16 shrink-0">{range}</span>
                      <span className="text-muted-foreground">{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-secondary/50 rounded-lg p-3 space-y-1.5 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">Final Score Calculation</p>
            <p>Each metric score (−1 to +2) is weighted. The combined score is normalized to 0–100.</p>
            <div className="flex gap-4 mt-1">
              <span className="signal-buy px-2 py-0.5 rounded-full font-semibold">BUY ≥ 60</span>
              <span className="signal-hold px-2 py-0.5 rounded-full font-semibold">HOLD 35–59</span>
              <span className="signal-sell px-2 py-0.5 rounded-full font-semibold">SELL &lt; 35</span>
            </div>
            <p className="mt-1">Data is sourced from Finnhub (live). Scores update every 5 minutes.</p>
            <p className="mt-1 font-semibold text-foreground">Savings Recommendation</p>
            <div className="flex gap-4 mt-1">
              <span className="text-green-400 font-semibold">BUY → €40/mo</span>
              <span className="text-yellow-400 font-semibold">HOLD → €20/mo</span>
              <span className="text-red-400 font-semibold">SELL → €0/mo</span>
            </div>
            <p className="mt-1">This is not financial advice.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────
function KPICard({ label, value, sub, positive }: { label: string; value: string; sub?: string; positive?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4 flex flex-col gap-1">
      <span className="text-xs text-muted-foreground uppercase tracking-wide">{label}</span>
      <span
        className={`text-xl font-bold mono ${
          positive === true ? "positive" : positive === false ? "negative" : "text-foreground"
        }`}
      >
        {value}
      </span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────
export default function Dashboard() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [editStock, setEditStock] = useState<Stock | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [quoteCache, setQuoteCache] = useState<Record<string, QuoteData>>({});
  const [scoreCache, setScoreCache] = useState<Record<string, ScoreData>>({});
  const [sortKey, setSortKey] = useState<SortKey>("ticker");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [refreshKey, setRefreshKey] = useState(0);

  const { data: stockList = [], isLoading } = useQuery<Stock[]>({
    queryKey: ["/api/stocks"],
    queryFn: () => apiRequest("GET", "/api/stocks").then((r) => r.json()),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/stocks/${id}`).then((r) => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/stocks"] });
      toast({ title: "Stock removed" });
    },
    onError: (e) => toast({ title: "Error", description: String(e), variant: "destructive" }),
  });

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function refreshAll() {
    qc.invalidateQueries({ queryKey: ["/api/quote"] });
    qc.invalidateQueries({ queryKey: ["/api/score"] });
    setRefreshKey((k) => k + 1);
    toast({ title: "Refreshing market data…" });
  }

  // KPI aggregations
  const totalPortfolioValue = stockList.reduce((sum, s) => {
    const q = quoteCache[s.ticker];
    if (!q || !s.shares) return sum;
    return sum + q.price * s.shares;
  }, 0);

  const totalCost = stockList.reduce((sum, s) => {
    if (!s.avgBuyPrice || !s.shares) return sum;
    return sum + s.avgBuyPrice * s.shares;
  }, 0);

  const totalPL = totalPortfolioValue - totalCost;
  const totalPLPct = totalCost > 0 ? (totalPL / totalCost) * 100 : 0;

  const totalMonthlySavings = stockList.reduce((sum, s) => {
    return sum + (s.monthlySavings ?? 0);
  }, 0);

  const totalRecSavings = stockList.reduce((sum, s) => {
    const signal = scoreCache[s.ticker]?.signal;
    return sum + (SAVINGS_REC[signal ?? ""]?.amount ?? 0);
  }, 0);

  // Sort
  const sorted = [...stockList].sort((a, b) => {
    let av: any, bv: any;
    if (sortKey === "ticker") { av = a.ticker; bv = b.ticker; }
    else if (sortKey === "price") { av = quoteCache[a.ticker]?.price ?? 0; bv = quoteCache[b.ticker]?.price ?? 0; }
    else if (sortKey === "change") { av = quoteCache[a.ticker]?.changePercent ?? 0; bv = quoteCache[b.ticker]?.changePercent ?? 0; }
    else if (sortKey === "savings") { av = a.monthlySavings ?? 0; bv = b.monthlySavings ?? 0; }
    else if (sortKey === "recsavings") {
      av = SAVINGS_REC[scoreCache[a.ticker]?.signal ?? ""]?.amount ?? 0;
      bv = SAVINGS_REC[scoreCache[b.ticker]?.signal ?? ""]?.amount ?? 0;
    }
    else if (sortKey === "pl") {
      const qa = quoteCache[a.ticker]; const qb = quoteCache[b.ticker];
      av = qa && a.avgBuyPrice && a.shares ? (qa.price - a.avgBuyPrice) * a.shares : 0;
      bv = qb && b.avgBuyPrice && b.shares ? (qb.price - b.avgBuyPrice) * b.shares : 0;
    }
    else { av = 0; bv = 0; }
    if (av < bv) return sortDir === "asc" ? -1 : 1;
    if (av > bv) return sortDir === "asc" ? 1 : -1;
    return 0;
  });

  function SortIcon({ k }: { k: SortKey }) {
    if (sortKey !== k) return <span className="text-muted-foreground/40 text-xs">↕</span>;
    return sortDir === "asc" ? (
      <ChevronUp className="w-3 h-3 inline text-sky-400" />
    ) : (
      <ChevronDown className="w-3 h-3 inline text-sky-400" />
    );
  }

  function ThBtn({ label, k }: { label: string; k: SortKey }) {
    return (
      <button
        onClick={() => handleSort(k)}
        className="flex items-center gap-1 hover:text-sky-400 transition-colors whitespace-nowrap"
        data-testid={`sort-${k}`}
      >
        {label} <SortIcon k={k} />
      </button>
    );
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      {/* ── Header ── */}
      <header className="flex items-center justify-between px-6 py-3 border-b border-border bg-card shrink-0">
        <div className="flex items-center gap-3">
          <LogoSVG />
          <div>
            <h1 className="text-sm font-bold text-foreground tracking-tight">Portfolio Tracker</h1>
            <p className="text-xs text-muted-foreground">Finnhub · EUR · Live</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setInfoOpen(true)}
            data-testid="button-info"
            className="text-muted-foreground hover:text-foreground gap-1.5"
          >
            <Info className="w-4 h-4" />
            Score Methodology
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={refreshAll}
            data-testid="button-refresh"
            className="text-muted-foreground hover:text-foreground gap-1.5"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => setAddOpen(true)}
            data-testid="button-add-stock"
            className="gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Add Stock
          </Button>
        </div>
      </header>

      {/* ── KPI Row ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 px-6 py-3 shrink-0">
        <KPICard
          label="Portfolio Value"
          value={totalCost > 0 || totalPortfolioValue > 0 ? fmtEur(totalPortfolioValue) : "–"}
        />
        <KPICard
          label="Total P&L"
          value={totalCost > 0 ? fmtEur(totalPL) : "–"}
          sub={totalCost > 0 ? fmtPct(totalPLPct) : undefined}
          positive={totalCost > 0 ? totalPL >= 0 : undefined}
        />
        <KPICard
          label="Current Savings"
          value={totalMonthlySavings > 0 ? fmtEur(totalMonthlySavings) : "–"}
          sub="Your actual monthly contributions"
        />
        <KPICard
          label="Rec. Savings"
          value={totalRecSavings > 0 ? fmtEur(totalRecSavings) : "–"}
          sub="Based on signals"
        />
      </div>

      {/* ── Table ── */}
      <div className="flex-1 overflow-auto px-6 pb-6">
        {isLoading ? (
          <div className="space-y-2">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="skeleton h-12 w-full rounded-lg" />
            ))}
          </div>
        ) : stockList.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 gap-4 text-center">
            <TrendingUp className="w-12 h-12 text-muted-foreground/30" />
            <div>
              <p className="text-foreground font-medium">No stocks yet</p>
              <p className="text-muted-foreground text-sm mt-1">
                Add your first position to get started
              </p>
            </div>
            <Button onClick={() => setAddOpen(true)} data-testid="button-add-first">
              <Plus className="w-4 h-4 mr-1" /> Add Stock
            </Button>
          </div>
        ) : (
          <div className="rounded-xl border border-border overflow-hidden">
            <table className="portfolio-table w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground uppercase tracking-wide">
                  <th className="text-left px-4 py-3 font-medium"><ThBtn label="Ticker" k="ticker" /></th>
                  <th className="text-left px-4 py-3 font-medium hidden md:table-cell">Company</th>
                  <th className="text-right px-4 py-3 font-medium"><ThBtn label="Price (EUR)" k="price" /></th>
                  <th className="text-right px-4 py-3 font-medium hidden lg:table-cell">
                    <ThBtn label="Day Change" k="change" />
                  </th>
                  <th className="text-right px-4 py-3 font-medium hidden xl:table-cell">
                    52W Range
                  </th>
                  <th className="text-right px-4 py-3 font-medium hidden lg:table-cell">
                    <ThBtn label="P&L" k="pl" />
                  </th>
                  <th className="text-right px-4 py-3 font-medium hidden md:table-cell">
                    <ThBtn label="Current/mo" k="savings" />
                  </th>
                  <th className="text-right px-4 py-3 font-medium hidden md:table-cell">
                    <ThBtn label="Rec./mo" k="recsavings" />
                  </th>
                  <th className="px-4 py-3 font-medium">Score / Signal</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sorted.map((stock) => (
                  <tr
                    key={stock.id}
                    className="hover:bg-secondary/30 transition-colors"
                    data-testid={`row-stock-${stock.id}`}
                  >
                    {/* Ticker */}
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="mono font-semibold text-sky-400" data-testid={`ticker-${stock.ticker}`}>
                          {stock.ticker}
                        </span>
                        {stock.monthlySavings ? (
                          <span className="text-xs mono text-foreground/70">
                            €{stock.monthlySavings.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}<span className="text-muted-foreground">/mo</span>
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground/50">€ 0/mo</span>
                        )}
                        {stock.notes && (
                          <span className="text-xs text-muted-foreground truncate max-w-[80px]">{stock.notes}</span>
                        )}
                      </div>
                    </td>

                    {/* Company */}
                    <td className="px-4 py-3 hidden md:table-cell text-muted-foreground max-w-[160px] truncate">
                      {stock.name}
                    </td>

                    {/* Price */}
                    <td className="px-4 py-3 text-right">
                      <QuoteCell
                        ticker={stock.ticker}
                        onDataLoaded={(d) => setQuoteCache((c) => ({ ...c, [stock.ticker]: d }))}
                      />
                    </td>

                    {/* Day change */}
                    <td className="px-4 py-3 text-right hidden lg:table-cell">
                      {(() => {
                        const q = quoteCache[stock.ticker];
                        if (!q) return <span className="skeleton h-4 w-16 inline-block rounded" />;
                        const pos = (q.changePercent ?? 0) >= 0;
                        return (
                          <span className={`mono text-sm ${pos ? "positive" : "negative"}`}>
                            {pos ? "+" : ""}{fmtEur(q.change)}
                          </span>
                        );
                      })()}
                    </td>

                    {/* 52W Range */}
                    <td className="px-4 py-3 hidden xl:table-cell">
                      {(() => {
                        const q = quoteCache[stock.ticker];
                        if (!q) return <span className="skeleton h-4 w-20 inline-block rounded" />;
                        const pct = q.high52 && q.low52
                          ? ((q.price - q.low52) / (q.high52 - q.low52)) * 100
                          : null;
                        return (
                          <div className="flex flex-col gap-1 min-w-[100px]">
                            <div className="flex justify-between text-xs text-muted-foreground mono">
                              <span>{fmt(q.low52, 2)}</span>
                              <span>{fmt(q.high52, 2)}</span>
                            </div>
                            <div className="h-1.5 bg-secondary rounded-full relative">
                              {pct !== null && (
                                <div
                                  className="absolute h-3 w-1.5 bg-sky-400 rounded-full top-1/2 -translate-y-1/2"
                                  style={{ left: `${Math.max(0, Math.min(100, pct))}%` }}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </td>

                    {/* P&L */}
                    <td className="px-4 py-3 text-right hidden lg:table-cell">
                      <PLCell ticker={stock.ticker} avgBuyPrice={stock.avgBuyPrice} shares={stock.shares} />
                    </td>

                    {/* Current monthly savings (manual — inline editable) */}
                    <td className="px-4 py-3 text-right hidden md:table-cell">
                      <InlineSavingsCell
                        stockId={stock.id}
                        initialValue={stock.monthlySavings}
                        onSaved={() => {}}
                      />
                    </td>

                    {/* Recommended savings (from signal) */}
                    <td className="px-4 py-3 text-right hidden md:table-cell">
                      {(() => {
                        const signal = scoreCache[stock.ticker]?.signal;
                        if (!signal) return <span className="text-muted-foreground text-sm">–</span>;
                        const rec = SAVINGS_REC[signal];
                        return (
                          <span className={`mono text-sm font-semibold ${rec.cls}`}>
                            {fmtEur(rec.amount)}<span className="text-muted-foreground text-xs font-normal">/mo</span>
                          </span>
                        );
                      })()}
                    </td>

                    {/* Score */}
                    <td className="px-4 py-3">
                      <ScoreCell
                        ticker={stock.ticker}
                        key={`${stock.ticker}-${refreshKey}`}
                        onDataLoaded={(d) => setScoreCache((c) => ({ ...c, [stock.ticker]: d }))}
                      />
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          onClick={() => setEditStock(stock)}
                          data-testid={`button-edit-${stock.id}`}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => {
                            if (confirm(`Remove ${stock.ticker}?`)) deleteMutation.mutate(stock.id);
                          }}
                          data-testid={`button-delete-${stock.id}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Modals ── */}
      <StockModal open={addOpen} onClose={() => setAddOpen(false)} />
      <StockModal open={!!editStock} onClose={() => setEditStock(null)} editStock={editStock} />
      <ScoreInfoModal open={infoOpen} onClose={() => setInfoOpen(false)} />
    </div>
  );
}
