import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, ColorType } from "lightweight-charts";

const REST_URL = "https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=5m&limit=200";
const WS_URL = "wss://stream.binance.com:9443/ws/btcusdt@kline_5m";

function formatPrice(price) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(price || 0);
}

function toCandle(kline) {
  if (!Array.isArray(kline) || kline.length < 7) {
    throw new Error("Invalid Binance kline payload");
  }

  const candle = {
    time: Math.floor(Number(kline[0]) / 1000),
    open: Number(kline[1]),
    high: Number(kline[2]),
    low: Number(kline[3]),
    close: Number(kline[4])
  };

  if (!Number.isFinite(candle.time) || !Number.isFinite(candle.open) || !Number.isFinite(candle.high) || !Number.isFinite(candle.low) || !Number.isFinite(candle.close)) {
    throw new Error("Invalid Binance candle values");
  }

  return candle;
}

function toStreamCandle(kline) {
  const candle = {
    time: Math.floor(Number(kline.t) / 1000),
    open: Number(kline.o),
    high: Number(kline.h),
    low: Number(kline.l),
    close: Number(kline.c)
  };

  if (!Number.isFinite(candle.time) || !Number.isFinite(candle.open) || !Number.isFinite(candle.high) || !Number.isFinite(candle.low) || !Number.isFinite(candle.close)) {
    throw new Error("Invalid Binance stream candle values");
  }

  return candle;
}

function getCloseTime(kline) {
  const closeTime = Array.isArray(kline) ? Number(kline[6]) : Number(kline.T);
  if (!Number.isFinite(closeTime)) {
    throw new Error("Invalid Binance candle close time");
  }
  return closeTime;
}

function secondsToClock(seconds) {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60).toString().padStart(2, "0");
  const secs = Math.floor(safeSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${secs}`;
}

export default function BTCChart({ onMarketUpdate }) {
  const chartContainerRef = useRef(null);
  const candleSeriesRef = useRef(null);
  const chartRef = useRef(null);
  const [currentCandle, setCurrentCandle] = useState(null);
  const [livePrice, setLivePrice] = useState(0);
  const [candleCloseMs, setCandleCloseMs] = useState(0);
  const [countdown, setCountdown] = useState("00:00");
  const [connection, setConnection] = useState("loading");

  const currentRange = useMemo(() => {
    if (!currentCandle) return "--";
    return `${formatPrice(currentCandle.low)} - ${formatPrice(currentCandle.high)}`;
  }, [currentCandle]);

  useEffect(() => {
    if (!chartContainerRef.current) return undefined;

    const chart = createChart(chartContainerRef.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#d7fff0"
      },
      grid: {
        vertLines: { color: "rgba(92, 225, 230, 0.08)" },
        horzLines: { color: "rgba(92, 225, 230, 0.08)" }
      },
      rightPriceScale: {
        borderColor: "rgba(92, 225, 230, 0.22)"
      },
      timeScale: {
        borderColor: "rgba(92, 225, 230, 0.22)",
        timeVisible: true,
        secondsVisible: false
      },
      crosshair: {
        mode: 1
      }
    });

    const series = chart.addCandlestickSeries({
      upColor: "#37ff9b",
      downColor: "#ff4f6d",
      borderUpColor: "#37ff9b",
      borderDownColor: "#ff4f6d",
      wickUpColor: "#37ff9b",
      wickDownColor: "#ff4f6d"
    });

    chartRef.current = chart;
    candleSeriesRef.current = series;

    return () => {
      chart.remove();
    };
  }, []);

  useEffect(() => {
    let socket;
    let cancelled = false;
    let reconnectTimer;
    const abortController = new AbortController();

    async function loadCandles() {
      try {
        setConnection("loading");
        const response = await fetch(REST_URL, { signal: abortController.signal });
        if (!response.ok) throw new Error(`Binance REST failed: ${response.status}`);

        const klines = await response.json();
        if (cancelled) return;

        if (!Array.isArray(klines) || klines.length === 0) {
          throw new Error("Binance returned no historical candles");
        }

        const candles = klines.map(toCandle);
        candleSeriesRef.current?.setData(candles);
        chartRef.current?.timeScale().fitContent();

        const latest = candles[candles.length - 1];
        const latestRaw = klines[klines.length - 1];
        setCurrentCandle(latest);
        setLivePrice(latest.close);
        setCandleCloseMs(getCloseTime(latestRaw));
        onMarketUpdate?.({ livePrice: latest.close, currentCandle: latest, candleCloseMs: getCloseTime(latestRaw) });

        connectStream();
      } catch (error) {
        if (error.name === "AbortError") return;
        console.error(error);
        setConnection("error");
      }
    }

    function connectStream() {
      if (cancelled) return;

      socket = new WebSocket(WS_URL);
      socket.onopen = () => setConnection("live");
      socket.onclose = () => {
        if (cancelled) return;
        setConnection("reconnecting");
        reconnectTimer = window.setTimeout(connectStream, 2500);
      };
      socket.onerror = () => {
        setConnection("error");
        socket.close();
      };
      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (!payload.k) {
            return;
          }

          const candle = toStreamCandle(payload.k);
          const closeTime = getCloseTime(payload.k);

          candleSeriesRef.current?.update(candle);
          setCurrentCandle(candle);
          setLivePrice(candle.close);
          setCandleCloseMs(closeTime);
          onMarketUpdate?.({ livePrice: candle.close, currentCandle: candle, candleCloseMs: closeTime });
        } catch (error) {
          console.error(error);
          setConnection("error");
        }
      };
    }

    loadCandles();

    return () => {
      cancelled = true;
      abortController.abort();
      window.clearTimeout(reconnectTimer);
      if (socket) socket.close();
    };
  }, [onMarketUpdate]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!candleCloseMs) {
        setCountdown("00:00");
        return;
      }
      setCountdown(secondsToClock(Math.ceil((candleCloseMs - Date.now()) / 1000)));
    }, 500);

    return () => clearInterval(timer);
  }, [candleCloseMs]);

  return (
    <section className="glass-panel scanlines rounded-lg p-4 lg:p-5">
      <div className="mb-4 grid gap-3 lg:grid-cols-4">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-arc-cyan">BTCUSDT</p>
          <p className="font-mono text-3xl font-semibold text-white">{formatPrice(livePrice)}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-slate-400">5m candle</p>
          <p className="font-mono text-sm text-slate-100">O {formatPrice(currentCandle?.open)}</p>
          <p className="font-mono text-sm text-slate-100">C {formatPrice(currentCandle?.close)}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-slate-400">Range</p>
          <p className="font-mono text-sm text-slate-100">{currentRange}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-slate-400">Close in</p>
          <p className="font-mono text-3xl font-semibold text-arc-amber">{countdown}</p>
        </div>
      </div>

      <div className="h-[420px] min-h-[320px] rounded-md border border-arc-line/80 bg-black/20" ref={chartContainerRef} />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span>Real Binance 5-minute candles via REST and WebSocket.</span>
        <span className={connection === "live" ? "text-arc-green" : "text-arc-amber"}>
          Market stream: {connection}
        </span>
      </div>
    </section>
  );
}
