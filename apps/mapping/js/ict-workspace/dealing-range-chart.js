/**
 * Dedicated TradingView Lightweight Charts Dealing Range Component.
 * Uses the exact same LightweightCharts engine, theme palette, WITA clock,
 * and interactive price/time axes as Chart Gold & Peta Harga — stripped of
 * all non-Dealing-Range clutter and focused exclusively on:
 *   - Real XAU/USD Candlesticks (M15 or H1 for PDL–PDH)
 *   - BSL / PDH (100%) · OTE Sell (62–79%) · No-Trade EQ (50%) · OTE Buy (21–38%) · SSL / PDL (0%)
 *   - Optional active BUY / SELL POI bands within the Dealing Range
 */

function toFinite(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Pure integer dimension resolver for ResizeObserver → rAF chart resizing.
 * Floors subpixel widths/heights and suppresses no-op resizes to prevent
 * ResizeObserver feedback loops across flex/grid containers.
 */
export function resolveChartSize(width, height, prevWidth = 0, prevHeight = 0) {
  const w = Math.floor(Number(width) || 0);
  const h = Math.floor(Number(height) || 0);
  if (w <= 0 || h <= 0) {
    return { width: 0, height: 0, changed: false };
  }
  const changed = w !== Math.floor(Number(prevWidth) || 0) || h !== Math.floor(Number(prevHeight) || 0);
  return { width: w, height: h, changed };
}

/**
 * Normalize raw candle rows into strictly ascending, deduplicated
 * TradingView Lightweight Charts bars ({ time, open, high, low, close }).
 */
export function normalizeLightweightCandles(rows, maxBars = 120, livePrice = NaN) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const byTime = new Map();
  for (let i = 0; i < rows.length; i += 1) {
    const c = rows[i];
    if (!c) continue;
    const rawTime = Number(c.open_time ?? c.time);
    const open = Number(c.open);
    const high = Number(c.high);
    const low = Number(c.low);
    const close = Number(c.close);
    if (!Number.isFinite(rawTime) || rawTime <= 0) continue;
    if (!Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) continue;
    if (open <= 0 || close <= 0 || high < low) continue;
    // Normalize ms timestamps to unix seconds if needed
    const time = rawTime > 1e11 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
    byTime.set(time, {
      time,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close
    });
  }
  const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  const limit = Math.max(10, Math.floor(Number(maxBars) || 120));
  const sliced = sorted.length > limit ? sorted.slice(-limit) : sorted;
  if (sliced.length && Number.isFinite(livePrice) && livePrice > 0) {
    const last = { ...sliced[sliced.length - 1] };
    last.close = livePrice;
    if (livePrice > last.high) last.high = livePrice;
    if (livePrice < last.low) last.low = livePrice;
    sliced[sliced.length - 1] = last;
  }
  return sliced;
}

/**
 * Pure Dealing Range geometry for Lightweight Charts overlays & autoscale bounds.
 */
export function computeDealingRangeZones({
  low = NaN,
  high = NaN,
  eq = NaN,
  topName = 'BSL',
  botName = 'SSL',
  isBslSwept = false,
  isSslSwept = false,
  isBullBreakout = false,
  isBearBreakdown = false
} = {}) {
  const lo = toFinite(low);
  const hi = toFinite(high);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
    return { valid: false };
  }
  const span = hi - lo;
  const mid = Number.isFinite(toFinite(eq)) ? toFinite(eq) : (lo + hi) / 2;
  const pad = Math.max(span * 0.12, 1.5);
  return {
    valid: true,
    low: Number(lo.toFixed(2)),
    high: Number(hi.toFixed(2)),
    eq: Number(mid.toFixed(2)),
    span: Number(span.toFixed(2)),
    topName: String(topName || 'BSL'),
    botName: String(botName || 'SSL'),
    isBslSwept: Boolean(isBslSwept),
    isSslSwept: Boolean(isSslSwept),
    isBullBreakout: Boolean(isBullBreakout),
    isBearBreakdown: Boolean(isBearBreakdown),
    oteSellHigh: Number((lo + span * 0.79).toFixed(2)),
    oteSellLow: Number((lo + span * 0.62).toFixed(2)),
    noTradeHigh: Number((lo + span * 0.525).toFixed(2)),
    noTradeLow: Number((lo + span * 0.475).toFixed(2)),
    oteBuyHigh: Number((lo + span * 0.38).toFixed(2)),
    oteBuyLow: Number((lo + span * 0.21).toFixed(2)),
    autoscaleMin: Number((lo - pad).toFixed(2)),
    autoscaleMax: Number((hi + pad).toFixed(2))
  };
}

function isWeekendClosure(timeSec) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', weekday: 'short'
    }).formatToParts(new Date(timeSec * 1000));
    const values = Object.fromEntries(parts.map(x => [x.type, x.value]));
    const weekday = values.weekday;
    const hour = Number(values.hour) + Number(values.minute) / 60;
    if (weekday === 'Sat') return true;
    if (weekday === 'Sun') return hour < 17;
    if (weekday === 'Fri') return hour >= 17;
    return false;
  } catch (_) {
    const d = new Date(timeSec * 1000);
    const day = d.getUTCDay();
    return day === 6 || day === 0;
  }
}

function formatWitaCrosshairTime(timeSec) {
  const ts = typeof timeSec === 'number' ? timeSec : Number(timeSec);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  try {
    const d = new Date(ts * 1000);
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Makassar',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(d);
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    return `${p.day} ${p.month} ${p.hour}:${p.minute} WITA`;
  } catch (_) {
    return '';
  }
}

function formatWitaTickMark(timeSec, tickMarkType) {
  const ts = typeof timeSec === 'number' ? timeSec : Number(timeSec);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  try {
    const d = new Date(ts * 1000);
    if (tickMarkType <= 2) {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Makassar',
        day: '2-digit',
        month: 'short'
      }).format(d);
    }
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Makassar',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(d);
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    return `${p.hour}:${p.minute}`;
  } catch (_) {
    return '';
  }
}

function getThemePalette() {
  const light = typeof document !== 'undefined' && (
    document.documentElement.dataset.amyfxTheme === 'light' ||
    document.documentElement.dataset.theme === 'light'
  );
  if (light) {
    return {
      light: true,
      bg: '#FFFFFF',
      text: '#475569',
      grid: '#E2E8F0',
      border: '#CBD5E1',
      crosshair: '#64748B',
      crosshairBg: '#1E293B',
      up: '#059669',
      down: '#E11D48',
      sellLine: '#DC2626',
      buyLine: '#059669',
      eqLine: '#B45309',
      premTop: 'rgba(220, 38, 38, 0.065)',
      premBot: 'rgba(220, 38, 38, 0.01)',
      discTop: 'rgba(5, 150, 105, 0.01)',
      discBot: 'rgba(5, 150, 105, 0.065)',
      oteSellFill: 'rgba(220, 38, 38, 0.095)',
      oteSellStroke: 'rgba(220, 38, 38, 0.34)',
      oteBuyFill: 'rgba(5, 150, 105, 0.095)',
      oteBuyStroke: 'rgba(5, 150, 105, 0.34)',
      eqFill: 'rgba(217, 119, 6, 0.09)',
      eqHatch: 'rgba(180, 83, 9, 0.16)',
      badgeBg: 'rgba(255, 255, 255, 0.90)',
      sellText: '#B91C1C',
      buyText: '#047857',
      eqText: '#B45309',
      poiSellFill: 'rgba(220, 38, 38, 0.14)',
      poiSellStroke: 'rgba(220, 38, 38, 0.55)',
      poiBuyFill: 'rgba(5, 150, 105, 0.14)',
      poiBuyStroke: 'rgba(5, 150, 105, 0.55)'
    };
  }
  return {
    light: false,
    bg: '#06090F',
    text: '#94A3B8',
    grid: '#141B29',
    border: '#1E293B',
    crosshair: '#64748B',
    crosshairBg: '#1E293B',
    up: '#00C896',
    down: '#FF4D6A',
    sellLine: '#F87171',
    buyLine: '#34D399',
    eqLine: '#F5C451',
    premTop: 'rgba(239, 68, 68, 0.10)',
    premBot: 'rgba(239, 68, 68, 0.015)',
    discTop: 'rgba(16, 185, 129, 0.015)',
    discBot: 'rgba(16, 185, 129, 0.10)',
    oteSellFill: 'rgba(239, 68, 68, 0.135)',
    oteSellStroke: 'rgba(248, 113, 113, 0.38)',
    oteBuyFill: 'rgba(16, 185, 129, 0.135)',
    oteBuyStroke: 'rgba(52, 211, 153, 0.38)',
    eqFill: 'rgba(245, 196, 81, 0.095)',
    eqHatch: 'rgba(245, 196, 81, 0.18)',
    badgeBg: 'rgba(6, 9, 15, 0.86)',
    sellText: '#FCA5A5',
    buyText: '#6EE7B7',
    eqText: '#F5C451',
    poiSellFill: 'rgba(239, 68, 68, 0.20)',
    poiSellStroke: 'rgba(248, 113, 113, 0.62)',
    poiBuyFill: 'rgba(16, 185, 129, 0.20)',
    poiBuyStroke: 'rgba(52, 211, 153, 0.62)'
  };
}

/**
 * Create a dedicated Lightweight Charts Dealing Range instance inside `element`.
 */
export function createDealingRangeChart(element, { onCrosshairChange = null } = {}) {
  if (!element || typeof window === 'undefined' || !window.LightweightCharts) {
    return null;
  }

  let palette = getThemePalette();
  let currentZones = { valid: false };
  let currentCandles = [];
  let currentTf = 'M15';
  let currentMode = 'M15';
  let currentPois = { buy: null, sell: null };
  let dataKey = '';
  let priceLinesKey = '';
  let priceLines = [];
  let activeBar = null;
  let isHovering = false;
  let rafId = null;
  let needsResizeSync = false;
  const initSize = resolveChartSize(element.clientWidth || 380, element.clientHeight || 318);
  let lastW = initSize.width || 380;
  let lastH = initSize.height || 318;

  // Use explicit width/height + rAF-deferred ResizeObserver instead of LW Charts'
  // synchronous `autoSize: true` so container mutations never trigger
  // "ResizeObserver loop completed with undelivered notifications."
  const chart = window.LightweightCharts.createChart(element, {
    autoSize: false,
    width: lastW,
    height: lastH,
    localization: {
      timeFormatter: formatWitaCrosshairTime
    },
    layout: {
      background: { color: palette.bg },
      textColor: palette.text,
      fontSize: 11,
      fontFamily: "ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, monospace"
    },
    grid: {
      vertLines: { color: palette.grid },
      horzLines: { color: palette.grid }
    },
    crosshair: {
      vertLine: { color: palette.crosshair, labelBackgroundColor: palette.crosshairBg },
      horzLine: { color: palette.crosshair, labelBackgroundColor: palette.crosshairBg }
    },
    timeScale: {
      timeVisible: true,
      secondsVisible: false,
      borderColor: palette.border,
      rightOffset: 4,
      tickMarkFormatter: formatWitaTickMark
    },
    rightPriceScale: {
      minimumWidth: 66,
      autoScale: true,
      borderColor: palette.border,
      scaleMargins: { top: 0.08, bottom: 0.08 }
    },
    handleScale: {
      pinch: true,
      mouseWheel: true,
      axisPressedMouseMove: { time: true, price: true },
      axisDoubleClickReset: { time: true, price: true }
    },
    handleScroll: {
      vertTouchDrag: false,
      horzTouchDrag: true,
      pressedMouseMove: true,
      mouseWheel: true
    }
  });

  const series = chart.addCandlestickSeries({
    upColor: palette.up,
    downColor: palette.down,
    borderVisible: false,
    wickUpColor: palette.up,
    wickDownColor: palette.down,
    priceLineVisible: true,
    lastValueVisible: true,
    autoscaleInfoProvider: (original) => {
      const res = original ? original() : null;
      if (!currentZones.valid) return res;
      let minValue = currentZones.autoscaleMin;
      let maxValue = currentZones.autoscaleMax;
      if (res && res.priceRange) {
        const cMin = res.priceRange.minValue;
        const cMax = res.priceRange.maxValue;
        if (Number.isFinite(cMin) && Number.isFinite(cMax)) {
          minValue = Math.min(minValue, cMin);
          maxValue = Math.max(maxValue, cMax);
          const maxSpan = currentMode === 'MAJOR' ? 140 : 95;
          if (maxValue - minValue > maxSpan) {
            const center = (currentZones.low + currentZones.high) / 2;
            minValue = Math.min(currentZones.autoscaleMin, center - maxSpan / 2);
            maxValue = Math.max(currentZones.autoscaleMax, center + maxSpan / 2);
          }
        }
      }
      return {
        priceRange: { minValue, maxValue },
        margins: { above: 10, below: 10 }
      };
    }
  });

  // Dedicated Dealing Range Canvas Overlay (clipped strictly inside plot area)
  const overlay = document.createElement('canvas');
  overlay.className = 'dr-chart-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  element.appendChild(overlay);
  const ctx = overlay.getContext('2d');

  function schedulePaint(withResize = false) {
    if (withResize) needsResizeSync = true;
    if (rafId == null) {
      rafId = requestAnimationFrame(paintOverlay);
    }
  }

  function paintOverlay() {
    rafId = null;
    if (!ctx || !element) return;
    const size = resolveChartSize(element.clientWidth, element.clientHeight, lastW, lastH);
    if (!size.width || !size.height) return;
    if (needsResizeSync || size.changed) {
      needsResizeSync = false;
      if (size.changed && typeof chart.resize === 'function') {
        lastW = size.width;
        lastH = size.height;
        chart.resize(size.width, size.height);
      }
    }
    const w = size.width;
    const h = size.height;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (overlay.width !== targetW || overlay.height !== targetH) {
      overlay.width = targetW;
      overlay.height = targetH;
      overlay.style.width = `${w}px`;
      overlay.style.height = `${h}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!currentZones.valid || !currentCandles.length) return;

    const priceAxisW = chart.priceScale('right')?.width?.() || 66;
    const timeAxisH = chart.timeScale()?.height?.() || 26;
    const plotRight = Math.max(0, w - priceAxisW);
    const plotBottom = Math.max(0, h - timeAxisH);
    if (plotRight < 40 || plotBottom < 40) return;

    const yOf = p => series.priceToCoordinate(p);
    const yHigh = yOf(currentZones.high);
    const yLow = yOf(currentZones.low);
    const yEq = yOf(currentZones.eq);
    const yOteSellHi = yOf(currentZones.oteSellHigh);
    const yOteSellLo = yOf(currentZones.oteSellLow);
    const yNtHi = yOf(currentZones.noTradeHigh);
    const yNtLo = yOf(currentZones.noTradeLow);
    const yOteBuyHi = yOf(currentZones.oteBuyHigh);
    const yOteBuyLo = yOf(currentZones.oteBuyLow);

    if (yHigh == null || yLow == null || yEq == null) return;

    const p = palette;
    const placedBadges = [];
    // Reserve top-left safe band for OHLC HUD
    placedBadges.push({ left: 0, right: Math.min(plotRight, 265), top: 0, bottom: 24 });

    const drawBadge = (text, bxReq, byCenter, textColor, borderColor, alignRight = false) => {
      if (!text) return;
      ctx.font = "700 9.5px ui-monospace, 'SFMono-Regular', Menlo, monospace";
      const tw = ctx.measureText(text).width;
      const padX = 5;
      const boxW = tw + padX * 2;
      const boxH = 15;
      const bx = alignRight
        ? Math.max(6, Math.min(bxReq - boxW, plotRight - boxW - 6))
        : Math.max(6, Math.min(bxReq, plotRight - boxW - 6));
      const by = byCenter - boxH / 2;
      if (by < 2 || by + boxH > plotBottom - 2) return;

      const rect = { left: bx, right: bx + boxW, top: by, bottom: by + boxH };
      const collides = placedBadges.some(b =>
        rect.left < b.right + 3 && rect.right > b.left - 3 &&
        rect.top < b.bottom + 2 && rect.bottom > b.top - 2
      );
      if (collides) return;
      placedBadges.push(rect);

      ctx.save();
      ctx.fillStyle = p.badgeBg;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bx, by, boxW, boxH, 3.5);
      } else {
        ctx.rect(bx, by, boxW, boxH);
      }
      ctx.fill();
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.fillStyle = textColor;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + padX, by + boxH / 2 + 0.3);
      ctx.restore();
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotRight, plotBottom);
    ctx.clip();

    // 1. Subtle Premium (52.5%..100%) and Discount (0%..47.5%) vertical gradients
    if (yNtHi != null && yNtHi > yHigh) {
      const gradPrem = ctx.createLinearGradient(0, yHigh, 0, yNtHi);
      gradPrem.addColorStop(0, p.premTop);
      gradPrem.addColorStop(1, p.premBot);
      ctx.fillStyle = gradPrem;
      ctx.fillRect(0, yHigh, plotRight, yNtHi - yHigh);
    }
    if (yNtLo != null && yLow > yNtLo) {
      const gradDisc = ctx.createLinearGradient(0, yNtLo, 0, yLow);
      gradDisc.addColorStop(0, p.discTop);
      gradDisc.addColorStop(1, p.discBot);
      ctx.fillStyle = gradDisc;
      ctx.fillRect(0, yNtLo, plotRight, yLow - yNtLo);
    }

    // 2. OTE Sell Band (62%–79%)
    if (yOteSellHi != null && yOteSellLo != null && yOteSellLo > yOteSellHi) {
      const hBand = yOteSellLo - yOteSellHi;
      ctx.fillStyle = p.oteSellFill;
      ctx.fillRect(0, yOteSellHi, plotRight, hBand);
      ctx.strokeStyle = p.oteSellStroke;
      ctx.lineWidth = 0.85;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(0, yOteSellHi);
      ctx.lineTo(plotRight, yOteSellHi);
      ctx.moveTo(0, yOteSellLo);
      ctx.lineTo(plotRight, yOteSellLo);
      ctx.stroke();
      ctx.setLineDash([]);
      if (hBand >= 14) {
        drawBadge('OTE SELL · 62–79%', 8, yOteSellHi + Math.min(11, hBand / 2), p.sellText, p.oteSellStroke);
      }
    }

    // 3. OTE Buy Band (21%–38%)
    if (yOteBuyHi != null && yOteBuyLo != null && yOteBuyLo > yOteBuyHi) {
      const hBand = yOteBuyLo - yOteBuyHi;
      ctx.fillStyle = p.oteBuyFill;
      ctx.fillRect(0, yOteBuyHi, plotRight, hBand);
      ctx.strokeStyle = p.oteBuyStroke;
      ctx.lineWidth = 0.85;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(0, yOteBuyHi);
      ctx.lineTo(plotRight, yOteBuyHi);
      ctx.moveTo(0, yOteBuyLo);
      ctx.lineTo(plotRight, yOteBuyLo);
      ctx.stroke();
      ctx.setLineDash([]);
      if (hBand >= 14) {
        drawBadge('OTE BUY · 21–38%', 8, yOteBuyLo - Math.min(11, hBand / 2), p.buyText, p.oteBuyStroke);
      }
    }

    // 4. No-Trade EQ Band (47.5%–52.5%) with subtle diagonal hatch
    if (yNtHi != null && yNtLo != null && yNtLo > yNtHi) {
      const ntH = Math.max(8, yNtLo - yNtHi);
      const ntTop = yEq - ntH / 2;
      ctx.fillStyle = p.eqFill;
      ctx.fillRect(0, ntTop, plotRight, ntH);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, ntTop, plotRight, ntH);
      ctx.clip();
      ctx.strokeStyle = p.eqHatch;
      ctx.lineWidth = 1;
      for (let gx = -ntH; gx < plotRight + ntH; gx += 9) {
        ctx.beginPath();
        ctx.moveTo(gx, ntTop + ntH);
        ctx.lineTo(gx + ntH, ntTop);
        ctx.stroke();
      }
      ctx.restore();
      drawBadge('EQ 50% · NO-TRADE', 8, yEq, p.eqText, p.eqLine + '66');
    }

    // 5. Optional subtle active BUY / SELL POI overlay (right 30% of plot, only if inside range)
    const drawPoi = (poi, side) => {
      if (!poi) return;
      const lo = toFinite(poi.low);
      const hi = toFinite(poi.high);
      const ce = toFinite(poi.ce ?? (lo + hi) / 2);
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return;
      if (ce < currentZones.low - currentZones.span * 0.1 || ce > currentZones.high + currentZones.span * 0.1) return;
      const yTop = yOf(hi);
      const yBot = yOf(lo);
      const yCe = yOf(ce);
      if (yTop == null || yBot == null) return;
      const boxTop = Math.min(yTop, yBot);
      const boxH = Math.max(5, Math.abs(yBot - yTop));
      const boxLeft = Math.round(plotRight * 0.66);
      const boxW = Math.max(24, plotRight - boxLeft - 2);
      const isBuy = side === 'BUY';

      ctx.fillStyle = isBuy ? p.poiBuyFill : p.poiSellFill;
      ctx.fillRect(boxLeft, boxTop, boxW, boxH);
      ctx.strokeStyle = isBuy ? p.poiBuyStroke : p.poiSellStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(boxLeft + 0.5, boxTop + 0.5, boxW - 1, boxH - 1);

      if (yCe != null) {
        ctx.strokeStyle = isBuy ? p.buyLine : p.sellLine;
        ctx.setLineDash([2.5, 2.5]);
        ctx.beginPath();
        ctx.moveTo(boxLeft, yCe);
        ctx.lineTo(plotRight - 2, yCe);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const kind = String(poi.kind || 'POI').toUpperCase();
      drawBadge(
        `${side} ${kind} $${ce.toFixed(0)}`,
        plotRight - 4,
        boxTop > 28 ? boxTop - 9 : boxTop + boxH + 9,
        isBuy ? p.buyText : p.sellText,
        isBuy ? p.poiBuyStroke : p.poiSellStroke,
        true
      );
    };
    drawPoi(currentPois.sell, 'SELL');
    drawPoi(currentPois.buy, 'BUY');

    ctx.restore();
  }

  function syncPriceLines(force = false) {
    const z = currentZones;
    const sig = z.valid
      ? `${z.topName}:${z.high}:${z.eq}:${z.botName}:${z.low}:${z.isBslSwept}:${z.isSslSwept}:${palette.light}`
      : 'NONE';
    if (!force && sig === priceLinesKey) return;
    priceLinesKey = sig;

    priceLines.forEach(l => { try { series.removePriceLine(l); } catch (_) {} });
    priceLines = [];
    if (!z.valid || typeof series.createPriceLine !== 'function') return;

    const topSuffix = z.isBslSwept ? (z.isBullBreakout ? ' BREAK' : ' SWEPT') : '';
    const botSuffix = z.isSslSwept ? (z.isBearBreakdown ? ' BREAK' : ' SWEPT') : '';

    priceLines.push(series.createPriceLine({
      price: z.high,
      title: `${z.topName}${topSuffix}`,
      color: palette.sellLine,
      lineWidth: 2,
      lineStyle: z.isBslSwept ? 2 : 0,
      axisLabelVisible: true
    }));
    priceLines.push(series.createPriceLine({
      price: z.eq,
      title: 'EQ 50%',
      color: palette.eqLine,
      lineWidth: 1,
      lineStyle: 2,
      axisLabelVisible: true
    }));
    priceLines.push(series.createPriceLine({
      price: z.low,
      title: `${z.botName}${botSuffix}`,
      color: palette.buyLine,
      lineWidth: 2,
      lineStyle: z.isSslSwept ? 2 : 0,
      axisLabelVisible: true
    }));
  }

  function fitView() {
    if (!currentCandles.length) return;
    const w = element.clientWidth || 380;
    const rightPad = w < 480 ? 2.5 : 4;
    chart.applyOptions({ timeScale: { rightOffset: rightPad } });
    chart.priceScale('right')?.applyOptions?.({ autoScale: true });
    const ts = chart.timeScale();
    if (typeof ts?.setVisibleLogicalRange === 'function') {
      const total = currentCandles.length;
      const desiredBars = currentMode === 'MAJOR'
        ? (w < 480 ? 28 : 42)
        : (w < 480 ? 24 : 36);
      const spanBars = Math.min(total, desiredBars);
      const from = Math.max(0, total - spanBars);
      const to = (total - 1) + rightPad;
      ts.setVisibleLogicalRange({ from, to });
    } else if (typeof ts?.fitContent === 'function') {
      ts.fitContent();
    }
    schedulePaint();
  }

  function emitHud(bar, hovering) {
    if (typeof onCrosshairChange !== 'function' || !bar) return;
    const c = Number(bar.close);
    if (!Number.isFinite(c)) return;
    const pct = currentZones.valid
      ? Math.round(Math.max(0, Math.min(100, ((c - currentZones.low) / currentZones.span) * 100)))
      : null;
    onCrosshairChange({
      tf: currentTf,
      mode: currentMode,
      open: Number(bar.open),
      high: Number(bar.high),
      low: Number(bar.low),
      close: c,
      pct,
      hovering: Boolean(hovering)
    });
  }

  const onRangeChange = () => schedulePaint();
  chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);
  chart.timeScale().subscribeVisibleTimeRangeChange(onRangeChange);

  const onCrosshair = (param) => {
    const bar = param?.seriesData?.get?.(series);
    if (bar && Number.isFinite(bar.close)) {
      isHovering = true;
      emitHud(bar, true);
    } else {
      isHovering = false;
      const latest = activeBar || currentCandles[currentCandles.length - 1];
      if (latest) emitHud(latest, false);
    }
  };
  chart.subscribeCrosshairMove(onCrosshair);

  function applyTheme() {
    palette = getThemePalette();
    chart.applyOptions({
      layout: { background: { color: palette.bg }, textColor: palette.text },
      grid: { vertLines: { color: palette.grid }, horzLines: { color: palette.grid } },
      timeScale: { borderColor: palette.border },
      rightPriceScale: { borderColor: palette.border },
      crosshair: {
        vertLine: { color: palette.crosshair, labelBackgroundColor: palette.crosshairBg },
        horzLine: { color: palette.crosshair, labelBackgroundColor: palette.crosshairBg }
      }
    });
    series.applyOptions({
      upColor: palette.up,
      downColor: palette.down,
      wickUpColor: palette.up,
      wickDownColor: palette.down
    });
    syncPriceLines(true);
    schedulePaint();
  }

  window.addEventListener('amyfx:theme-change', applyTheme);
  let themeObserver = null;
  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    themeObserver = new MutationObserver(() => applyTheme());
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-amyfx-theme', 'data-theme']
    });
  }

  const onWindowResize = () => schedulePaint(true);
  window.addEventListener('resize', onWindowResize, { passive: true });

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    const observeTarget = element.parentElement || element;
    resizeObserver = new ResizeObserver(() => schedulePaint(true));
    resizeObserver.observe(observeTarget);
  }

  return {
    update({
      candles = [],
      tf = 'M15',
      mode = 'M15',
      low = NaN,
      high = NaN,
      eq = NaN,
      topName = 'BSL',
      botName = 'SSL',
      isBslSwept = false,
      isSslSwept = false,
      isBullBreakout = false,
      isBearBreakdown = false,
      buyPoi = null,
      sellPoi = null,
      livePrice = NaN
    } = {}) {
      const prevMode = currentMode;
      currentTf = String(tf || 'M15').toUpperCase();
      currentMode = mode === 'MAJOR' ? 'MAJOR' : 'M15';
      currentPois = { buy: buyPoi || null, sell: sellPoi || null };
      currentZones = computeDealingRangeZones({
        low,
        high,
        eq,
        topName,
        botName,
        isBslSwept,
        isSslSwept,
        isBullBreakout,
        isBearBreakdown
      });

      const normalized = normalizeLightweightCandles(candles, 120, livePrice);
      const first = normalized[0];
      const last = normalized[normalized.length - 1];
      const nextKey = `${currentMode}:${currentTf}:${normalized.length}:${first?.time}:${last?.time}:${last?.open}:${last?.high}:${last?.low}:${last?.close}`;
      const modeChanged = prevMode !== currentMode;

      if (nextKey !== dataKey && normalized.length) {
        const isFirstLoad = !dataKey;
        currentCandles = normalized;
        activeBar = null;
        series.setData(normalized);
        dataKey = nextKey;
        if (isFirstLoad || modeChanged) {
          fitView();
        }
      } else if (modeChanged) {
        fitView();
      }

      syncPriceLines(false);
      schedulePaint();

      if (!isHovering && last) {
        emitHud(last, false);
      }
    },

    updateLivePrice(price, timeMs = Date.now()) {
      if (!Number.isFinite(price) || price <= 0 || !currentCandles.length) return;
      const lastClosed = currentCandles[currentCandles.length - 1];
      if (!lastClosed || !Number.isFinite(lastClosed.time)) return;

      const nowSec = Math.floor((Number(timeMs) || Date.now()) / 1000);
      if (isWeekendClosure(nowSec)) return;

      const duration = currentTf === 'H1' ? 3600 : 900;
      const bucketTime = Math.floor(nowSec / duration) * duration;
      const barTime = Math.max(lastClosed.time, bucketTime);

      if (barTime <= lastClosed.time) {
        lastClosed.high = Math.max(lastClosed.high, price);
        lastClosed.low = Math.min(lastClosed.low, price);
        lastClosed.close = price;
        series.update(lastClosed);
        if (!isHovering) emitHud(lastClosed, false);
        schedulePaint();
        return;
      }

      if (!activeBar || activeBar.time !== barTime) {
        activeBar = {
          time: barTime,
          open: lastClosed.close,
          high: Math.max(lastClosed.close, price),
          low: Math.min(lastClosed.close, price),
          close: price
        };
      } else {
        activeBar.high = Math.max(activeBar.high, price);
        activeBar.low = Math.min(activeBar.low, price);
        activeBar.close = price;
      }
      series.update(activeBar);
      if (!isHovering) emitHud(activeBar, false);
      schedulePaint();
    },

    resetView() {
      fitView();
    },

    resize() {
      schedulePaint(true);
    },

    destroy() {
      if (rafId != null) cancelAnimationFrame(rafId);
      window.removeEventListener('amyfx:theme-change', applyTheme);
      window.removeEventListener('resize', onWindowResize);
      if (themeObserver) { try { themeObserver.disconnect(); } catch (_) {} }
      if (resizeObserver) { try { resizeObserver.disconnect(); } catch (_) {} }
      try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange); } catch (_) {}
      try { chart.timeScale().unsubscribeVisibleTimeRangeChange(onRangeChange); } catch (_) {}
      try { chart.unsubscribeCrosshairMove(onCrosshair); } catch (_) {}
      priceLines.forEach(l => { try { series.removePriceLine(l); } catch (_) {} });
      priceLines = [];
      overlay.remove();
      chart.remove();
    }
  };
}
