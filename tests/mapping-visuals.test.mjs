import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWilderRsi,
  computeBiasCompassModel,
  renderBiasCompassSvg,
  computeDealingLadderModel,
  renderDealingLadderSvg
} from '../apps/mapping/js/ict-workspace/mapping-visuals.js';
import {
  normalizeLightweightCandles,
  computeDealingRangeZones,
  resolveChartSize
} from '../apps/mapping/js/ict-workspace/dealing-range-chart.js';

function makeCandles(closes) {
  return closes.map((c, idx) => ({
    time: 1_760_000_000 + idx * 900,
    open: idx === 0 ? c : closes[idx - 1],
    high: Math.max(c, idx === 0 ? c : closes[idx - 1]) + 1.2,
    low: Math.min(c, idx === 0 ? c : closes[idx - 1]) - 1.2,
    close: c
  }));
}

test('computeWilderRsi: matches Wilder RMA across trending up, trending down, and balanced series', () => {
  const rising = makeCandles(Array.from({ length: 24 }, (_, i) => 3600 + i * 2.5));
  const up = computeWilderRsi(rising, 14);
  assert.equal(up.value, 100);
  assert.equal(up.period, 14);

  const falling = makeCandles(Array.from({ length: 24 }, (_, i) => 3700 - i * 2.5));
  const down = computeWilderRsi(falling, 14);
  assert.equal(down.value, 0);

  // Mixed realistic Gold closes
  const mixed = makeCandles([
    3640, 3643, 3641, 3645, 3648, 3646, 3650, 3652, 3649, 3653,
    3651, 3655, 3658, 3656, 3660, 3662, 3659, 3664, 3667
  ]);
  const res = computeWilderRsi(mixed, 14);
  assert.ok(Number.isFinite(res.value) && res.value > 55 && res.value < 85, `Expected bullish RSI, got ${res.value}`);
  assert.ok(Number.isFinite(res.prev));
  assert.ok(Number.isFinite(res.delta));

  // Insufficient candles returns null safely
  const shortRes = computeWilderRsi(makeCandles([3600, 3602, 3605]), 14);
  assert.equal(shortRes.value, null);
});

test('computeBiasCompassModel: preserves 3-TF alignment weights and computes Wilder RSI(14) gauge state', () => {
  const fullBull = computeBiasCompassModel({
    h1Dir: 1,
    m15Dir: 1,
    m5Dir: 1,
    adrPct: 64,
    adrText: '$82.0 / $128.0 (64% · Sehat)',
    rsiValue: 64.5,
    rsiPrev: 62.0
  });
  assert.equal(fullBull.score, 100);
  assert.equal(fullBull.tone, 'bull');
  assert.equal(fullBull.alignmentLabel, 'Selaras Bullish · 3/3 TF');
  assert.equal(fullBull.adr.state, 'fresh');
  assert.equal(fullBull.rsi.available, true);
  assert.equal(fullBull.rsi.value, 64.5);
  assert.equal(fullBull.rsi.zone, 'bull');
  assert.equal(fullBull.rsi.deltaText, '↑ 2.5');
  assert.ok(fullBull.rsi.needleAngle > 0 && fullBull.rsi.needleAngle < 45);

  const overbought = computeBiasCompassModel({
    h1Dir: 1,
    m15Dir: 1,
    m5Dir: 0,
    rsiValue: 78.2,
    adrPct: 98
  });
  assert.equal(overbought.score, 85);
  assert.equal(overbought.rsi.zone, 'overbought');
  assert.equal(overbought.rsi.shortLabel, 'Overbought');
  assert.equal(overbought.adr.state, 'warm');

  const oversold = computeBiasCompassModel({
    h1Dir: -1,
    m15Dir: -1,
    m5Dir: -1,
    rsiValue: 22.4,
    adrPct: 125
  });
  assert.equal(oversold.score, -100);
  assert.equal(oversold.rsi.zone, 'oversold');
  assert.equal(oversold.rsi.shortLabel, 'Oversold');
  assert.ok(oversold.rsi.needleAngle < -35);
  assert.equal(oversold.adr.state, 'exhausted');
});

test('renderBiasCompassSvg: renders unmistakable RSI(14) M15 gauge with 0-30-50-70-100 scale and explicit label', () => {
  const model = computeBiasCompassModel({
    h1Dir: 1,
    m15Dir: 1,
    m5Dir: 0,
    rsiValue: 63.8,
    rsiPrev: 61.2,
    rsiTf: 'M15'
  });
  const svg = renderBiasCompassSvg(model);
  assert.match(svg, /<svg class="bias-compass-svg rsi-gauge-svg"/);
  assert.match(svg, /63\.8/);
  assert.match(svg, /RSI\(14\) · M15/);
  assert.match(svg, /OVERSOLD/);
  assert.match(svg, /OVERBOUGHT/);
  assert.match(svg, />30</);
  assert.match(svg, />50</);
  assert.match(svg, />70</);
});

test('computeDealingLadderModel: projects real candlesticks, M15/PDL-PDH modes, distances, OTE zones, and POI bands', () => {
  const m15Candles = makeCandles([
    3615, 3622, 3618, 3628, 3635, 3630, 3642, 3648, 3645, 3655,
    3662, 3658, 3668, 3675, 3670
  ]);
  const m15 = computeDealingLadderModel({
    rLow: 3600,
    rHigh: 3700,
    eq: 3650,
    livePrice: 3670,
    pdl: 3550,
    pdh: 3750,
    mode: 'M15',
    candlesM15: m15Candles,
    buyPoi: { side: 'BUY', kind: 'FVG', tf: 'M15', low: 3630, high: 3638, ce: 3634 },
    sellPoi: { side: 'SELL', kind: 'OB', tf: 'M15', low: 3682, high: 3690, ce: 3686 }
  });
  assert.equal(m15.valid, true);
  assert.equal(m15.mode, 'M15');
  assert.equal(m15.pct, 70);
  assert.equal(m15.zoneKey, 'ote_sell');
  assert.equal(m15.rangeWidth, 100);
  assert.equal(m15.distToHigh, 30);
  assert.equal(m15.distToLow, -70);
  assert.equal(m15.candles.length, 15);
  assert.equal(m15.candles[m15.candles.length - 1].isLast, true);
  assert.equal(m15.poiMarkers.length, 2);
  assert.ok(m15.coords.liveY < m15.coords.eqY, 'Premium live price must sit above EQ on chart');
  assert.ok(m15.coords.topY < m15.coords.botY, 'BSL topY must sit above SSL botY');
  assert.ok(m15.coords.topY > m15.coords.plotTop, 'Chart must preserve headroom above BSL for sweep visualization');

  const major = computeDealingLadderModel({
    rLow: 3600,
    rHigh: 3700,
    eq: 3650,
    livePrice: 3650,
    pdl: 3550,
    pdh: 3750,
    mode: 'MAJOR',
    candlesH1: m15Candles
  });
  assert.equal(major.mode, 'MAJOR');
  assert.equal(major.topName, 'PDH');
  assert.equal(major.botName, 'PDL');
  assert.equal(major.candleTf, 'H1');
  assert.equal(major.rangeWidth, 200);
  assert.equal(major.pct, 50);
  assert.equal(major.zoneKey, 'eq');

  // Extreme breakout above high stays safely clamped within SVG viewport
  const breakout = computeDealingLadderModel({
    rLow: 3600,
    rHigh: 3700,
    livePrice: 3740,
    isBullBreakout: true
  });
  assert.equal(breakout.pct, 100);
  assert.ok(breakout.coords.liveY >= breakout.coords.plotTop - 6 && breakout.coords.liveY <= breakout.coords.plotBot + 6);
});

test('renderDealingLadderSvg: outputs institutional chart SVG with candlesticks, OTE bands, EQ hatch, POI overlay, and TV price axis', () => {
  const sampleCandles = makeCandles([
    3624, 3630, 3628, 3636, 3642, 3639, 3648, 3652, 3649, 3656, 3654.41
  ]);
  const model = computeDealingLadderModel({
    rLow: 3617.16,
    rHigh: 3680.12,
    eq: 3648.64,
    livePrice: 3654.41,
    pdl: 3556.04,
    pdh: 3684.87,
    candlesM15: sampleCandles,
    buyPoi: { side: 'BUY', kind: 'FVG', tf: 'M15', low: 3645.13, high: 3650.46, ce: 3647.80 }
  });
  const svg = renderDealingLadderSvg(model, 'bsl');
  assert.match(svg, /<svg class="dealing-ladder-svg dealing-chart-svg"/);
  assert.match(svg, /class="dl-candles-layer"/);
  assert.match(svg, /class="dl-candle /);
  assert.match(svg, /data-dr-zone="bsl"/);
  assert.match(svg, /data-dr-zone="ote_sell"/);
  assert.match(svg, /data-dr-zone="eq"/);
  assert.match(svg, /data-dr-zone="ote_buy"/);
  assert.match(svg, /data-dr-zone="ssl"/);
  assert.match(svg, /\$3654\.41/);
  assert.match(svg, /BUY FVG \$3648/);
  assert.match(svg, /79%/);
  assert.match(svg, /21%/);
});

test('normalizeLightweightCandles: sorts strictly ascending, deduplicates timestamps, normalizes ms, and applies live tick', () => {
  const raw = [
    { open_time: 1760001800, open: 3650, high: 3655, low: 3648, close: 3652 },
    { open_time: 1760000900, open: 3645, high: 3651, low: 3644, close: 3650 },
    // Duplicate timestamp — later entry wins
    { open_time: 1760001800, open: 3650, high: 3656, low: 3649, close: 3654 },
    // Millisecond timestamp normalized to seconds
    { time: 1760002700000, open: 3654, high: 3658, low: 3651, close: 3655 },
    // Invalid row filtered out
    { time: 0, open: -1, high: 0, low: 0, close: 0 }
  ];
  const out = normalizeLightweightCandles(raw, 100, 3660.25);
  assert.equal(out.length, 3);
  assert.deepEqual(out.map(c => c.time), [1760000900, 1760001800, 1760002700]);
  assert.equal(out[1].close, 3654);
  assert.equal(out[2].close, 3660.25);
  assert.equal(out[2].high, 3660.25);
});

test('computeDealingRangeZones: computes exact OTE Sell/Buy, No-Trade EQ, and autoscale padding', () => {
  const z = computeDealingRangeZones({
    low: 3600,
    high: 3700,
    eq: 3650,
    topName: 'BSL',
    botName: 'SSL'
  });
  assert.equal(z.valid, true);
  assert.equal(z.oteSellHigh, 3679);
  assert.equal(z.oteSellLow, 3662);
  assert.equal(z.noTradeHigh, 3652.5);
  assert.equal(z.noTradeLow, 3647.5);
  assert.equal(z.oteBuyHigh, 3638);
  assert.equal(z.oteBuyLow, 3621);
  assert.equal(z.autoscaleMin, 3588);
  assert.equal(z.autoscaleMax, 3712);

  const invalid = computeDealingRangeZones({ low: 3700, high: 3600 });
  assert.equal(invalid.valid, false);
});

test('resolveChartSize: floors subpixel dimensions, ignores empty boxes, and deduplicates identical sizes', () => {
  assert.deepEqual(resolveChartSize(444.92, 318.4, 0, 0), { width: 444, height: 318, changed: true });
  assert.deepEqual(resolveChartSize(444.15, 318.9, 444, 318), { width: 444, height: 318, changed: false });
  assert.deepEqual(resolveChartSize(398.2, 352.0, 444, 318), { width: 398, height: 352, changed: true });
  assert.deepEqual(resolveChartSize(0, 318, 444, 318), { width: 0, height: 0, changed: false });
  assert.deepEqual(resolveChartSize(NaN, -10, 444, 318), { width: 0, height: 0, changed: false });
});


