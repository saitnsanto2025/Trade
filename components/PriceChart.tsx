"use client";

import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef } from "react";
import { fmtPrice } from "@/lib/format";
import { sma, type Candle } from "@/lib/indicators";

export type Level = { price: number; label: string; kind: "entry" | "stop" | "target" };

const COLORS = {
  text: "#8d98b0",
  grid: "#1c2a44",
  border: "#253552",
  buy: "#22b573",
  sell: "#e5484d",
  brass: "#c8a24a",
  sma20: "#7aa2d6",
  sma50: "#c8a24a",
  entry: "#e8ecf4",
};

export function PriceChart({
  candles,
  levels,
  side,
  intraday,
}: {
  candles: Candle[];
  levels: Level[];
  side: "buy" | "sell" | "neutral" | null;
  intraday: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: COLORS.text,
        fontFamily: "Archivo Variable, Archivo, system-ui, sans-serif",
        fontSize: 11,
        attributionLogo: false,
      },
      localization: { priceFormatter: (p: number) => fmtPrice(p) },
      // Let a finger scroll the page over the chart; pinch and sideways drags still work.
      handleScroll: { vertTouchDrag: false },
      grid: { vertLines: { color: COLORS.grid }, horzLines: { color: COLORS.grid } },
      rightPriceScale: { borderColor: COLORS.border },
      timeScale: { borderColor: COLORS.border, timeVisible: intraday, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Normal },
    });
    chartRef.current = chart;

    const series = chart.addSeries(CandlestickSeries, {
      upColor: COLORS.buy,
      downColor: COLORS.sell,
      borderUpColor: COLORS.buy,
      borderDownColor: COLORS.sell,
      wickUpColor: COLORS.buy,
      wickDownColor: COLORS.sell,
    });
    // Keep the stop and targets on screen even when price hasn't reached them.
    if (levels.length) {
      const lvMin = Math.min(...levels.map((l) => l.price));
      const lvMax = Math.max(...levels.map((l) => l.price));
      series.applyOptions({
        autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
          const r = base();
          if (!r) return r;
          return {
            ...r,
            priceRange: {
              minValue: Math.min(r.priceRange.minValue, lvMin),
              maxValue: Math.max(r.priceRange.maxValue, lvMax),
            },
          };
        },
      });
    }
    const toTime = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp;
    series.setData(candles.map((c) => ({ time: toTime(c.t), open: c.o, high: c.h, low: c.l, close: c.c })));

    const closes = candles.map((c) => c.c);
    const addSma = (period: number, color: string) => {
      const values = sma(closes, period);
      if (values.every((x) => x == null)) return;
      const line = chart.addSeries(LineSeries, {
        color,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      line.setData(
        candles.flatMap((c, i) => (values[i] == null ? [] : [{ time: toTime(c.t), value: values[i] as number }])),
      );
    };
    addSma(20, COLORS.sma20);
    addSma(50, COLORS.sma50);

    if (candles.some((c) => c.v > 0)) {
      const vol = chart.addSeries(HistogramSeries, {
        priceFormat: { type: "volume" },
        priceScaleId: "vol",
        lastValueVisible: false,
        priceLineVisible: false,
      });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
      series.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.2 } });
      vol.setData(
        candles.map((c) => ({
          time: toTime(c.t),
          value: c.v,
          color: c.c >= c.o ? "rgba(34,181,115,0.35)" : "rgba(229,72,77,0.35)",
        })),
      );
    }

    for (const lv of levels) {
      series.createPriceLine({
        price: lv.price,
        title: lv.label,
        lineWidth: lv.kind === "entry" ? 2 : 1,
        lineStyle: lv.kind === "entry" ? LineStyle.Solid : LineStyle.Dashed,
        axisLabelVisible: true,
        color:
          lv.kind === "entry"
            ? COLORS.entry
            : lv.kind === "stop"
              ? COLORS.text
              : side === "sell"
                ? COLORS.sell
                : COLORS.buy,
      });
    }

    // The chart is often built while its tab is hidden and has no width. Fit the
    // bars again whenever it gains or changes width, or they stay squeezed.
    let width = 0;
    const fit = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w && w !== width) {
        width = w;
        requestAnimationFrame(() => chartRef.current === chart && chart.timeScale().fitContent());
      }
    });
    fit.observe(box.current);
    chart.timeScale().fitContent();
    return () => {
      fit.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [candles, levels, side, intraday]);

  return <div ref={box} className="h-full w-full" role="img" aria-label="Price chart with entry, stop and target levels" />;
}
