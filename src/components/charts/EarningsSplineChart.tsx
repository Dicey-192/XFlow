import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useXFlow } from '../../context/XFlowContext';
import { SplinePoint } from '../../hooks/useXFlowMetrics';
import { formatCurrency, formatHours } from '../../utils/formatters';

interface EarningsSplineChartProps {
  weeklyPoints: SplinePoint[];
  monthlyPoints: SplinePoint[];
  title?: string;
}

interface ChartCoord {
  x: number;
  y: number;
  totalY: number;
  point: SplinePoint;
}

/**
 * Fritsch–Carlson monotone cubic spline interpolation:
 * guarantees ultra-smooth curves with zero overshoot or artificial dips.
 */
function buildMonotoneSplinePath(pts: Array<{ x: number; y: number }>): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  if (n === 2) {
    const midX = (pts[0].x + pts[1].x) / 2;
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} C ${midX.toFixed(
      2
    )} ${pts[0].y.toFixed(2)}, ${midX.toFixed(2)} ${pts[1].y.toFixed(
      2
    )}, ${pts[1].x.toFixed(2)} ${pts[1].y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const deltaX = pts[i + 1].x - pts[i].x || 1;
    const deltaY = pts[i + 1].y - pts[i].y;
    dx.push(deltaX);
    dy.push(deltaY);
    slopes.push(deltaY / deltaX);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const common = dx[i - 1] + dx[i];
      const w1 = dx[i - 1] + common;
      const w2 = dx[i] + common;
      tangents[i] = (3 * common) / (w1 / slopes[i - 1] + w2 / slopes[i]);
    }
  }

  let path = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const step = dx[i] / 3;
    const cp1x = p1.x + step;
    const cp1y = p1.y + tangents[i] * step;
    const cp2x = p2.x - step;
    const cp2y = p2.y - tangents[i + 1] * step;

    path += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(
      2
    )}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  return path;
}

export const EarningsSplineChart: React.FC<EarningsSplineChartProps> = ({
  weeklyPoints,
  monthlyPoints,
  title,
}) => {
  const { settings } = useXFlow();
  const currency = settings.rates.currency;
  const [range, setRange] = useState<'week' | 'month'>('week');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const points = range === 'week' ? weeklyPoints : monthlyPoints;

  const width = 680;
  const height = 240;
  const padLeft = 20;
  const padRight = 20;
  const padTop = 36;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const baselineY = padTop + innerH;

  const {
    coords,
    earnedLinePath,
    expectedLinePath,
    areaPath,
    totalEarned,
    totalExpected,
    totalHours,
    maxVal,
  } = useMemo(() => {
    if (points.length === 0) {
      return {
        coords: [] as ChartCoord[],
        earnedLinePath: '',
        expectedLinePath: '',
        areaPath: '',
        totalEarned: 0,
        totalExpected: 0,
        totalHours: 0,
        maxVal: 100,
      };
    }

    const peak = Math.max(
      ...points.map((p) => Math.max(p.value, p.totalValue)),
      100
    );
    const roundedMax = Math.ceil(peak / 100) * 100;

    const mapped: ChartCoord[] = points.map((pt, idx) => {
      const x =
        points.length === 1
          ? padLeft + innerW / 2
          : padLeft + (idx / (points.length - 1)) * innerW;
      const y = padTop + innerH - (pt.value / roundedMax) * innerH;
      const totalY = padTop + innerH - (pt.totalValue / roundedMax) * innerH;
      return { x, y, totalY, point: pt };
    });

    const earnedLine = buildMonotoneSplinePath(mapped.map((m) => ({ x: m.x, y: m.y })));
    const expectedLine = buildMonotoneSplinePath(mapped.map((m) => ({ x: m.x, y: m.totalY })));
    const first = mapped[0];
    const last = mapped[mapped.length - 1];
    const area =
      mapped.length > 0
        ? `${earnedLine} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} L ${first.x.toFixed(
            2
          )} ${baselineY.toFixed(2)} Z`
        : '';

    const sumEarned =
      range === 'week'
        ? points.reduce((s, p) => s + p.value, 0)
        : points[points.length - 1]?.value ?? 0;

    const sumExpected =
      range === 'week'
        ? points.reduce((s, p) => s + p.expectedValue, 0)
        : points[points.length - 1]?.expectedValue ?? 0;

    const sumHrs =
      range === 'week'
        ? Math.round(points.reduce((s, p) => s + p.hours, 0) * 10) / 10
        : points[points.length - 1]?.hours ?? 0;

    return {
      coords: mapped,
      earnedLinePath: earnedLine,
      expectedLinePath: expectedLine,
      areaPath: area,
      totalEarned: sumEarned,
      totalExpected: sumExpected,
      totalHours: sumHrs,
      maxVal: roundedMax,
    };
  }, [points, range, innerW, innerH, baselineY, padLeft, padTop]);

  const handlePointerScrub = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg || coords.length === 0) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = ((clientX - rect.left) / rect.width) * width;

      let closestIdx = 0;
      let closestDist = Infinity;
      for (let i = 0; i < coords.length; i++) {
        const d = Math.abs(coords[i].x - relX);
        if (d < closestDist) {
          closestDist = d;
          closestIdx = i;
        }
      }
      setActiveIndex(closestIdx);
    },
    [coords, width]
  );

  const hasData = useMemo(
    () => points.some((p) => p.value > 0 || p.expectedValue > 0 || p.hours > 0),
    [points]
  );

  const focusedIdx =
    activeIndex !== null && activeIndex < coords.length ? activeIndex : coords.length - 1;
  const focusedCoord = coords[focusedIdx] ?? null;
  const isHovering = hasData && activeIndex !== null && focusedCoord !== null;

  const visibleLabelIndices = useMemo(() => {
    if (coords.length <= 8) return new Set(coords.map((_, i) => i));
    const step = Math.ceil(coords.length / 6);
    const set = new Set<number>();
    for (let i = 0; i < coords.length; i += step) set.add(i);
    set.add(coords.length - 1);
    return set;
  }, [coords]);

  const tooltipLeftPct = focusedCoord
    ? Math.max(16, Math.min(84, (focusedCoord.x / width) * 100))
    : 50;

  return (
    <section
      aria-label="Earnings curve"
      className="glass-panel rounded-3xl p-5 sm:p-7 transition-all duration-200 hover:border-white/20"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#A1A1AA]">
            {title ?? (range === 'week' ? 'This Week Earned' : 'This Month Earned')}
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
            <span className="font-mono text-3xl sm:text-4xl font-semibold tracking-tight text-white tabular-nums transition-all duration-150">
              {formatCurrency(
                isHovering && focusedCoord ? focusedCoord.point.value : totalEarned,
                currency
              )}
            </span>
            <span className="text-sm text-[#A1A1AA] tabular-nums">
              {isHovering && focusedCoord ? (
                <>
                  {focusedCoord.point.subLabel}
                  <span className="mx-1.5 text-[#71717A]">·</span>
                  Earned
                  {focusedCoord.point.expectedValue > 0 && (
                    <>
                      <span className="mx-1.5 text-[#71717A]">·</span>
                      {formatCurrency(focusedCoord.point.expectedValue, currency)} expected
                    </>
                  )}
                  <span className="mx-1.5 text-[#71717A]">·</span>
                  {formatHours(focusedCoord.point.hours)}
                </>
              ) : (
                <>
                  Earned
                  {totalExpected > 0 && (
                    <>
                      <span className="mx-1.5 text-[#71717A]">·</span>
                      {formatCurrency(totalExpected, currency)} expected
                    </>
                  )}
                  <span className="mx-1.5 text-[#71717A]">·</span>
                  {formatHours(totalHours)} scheduled
                </>
              )}
            </span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Chart range"
          className="inline-flex items-center rounded-2xl border border-white/10 bg-[#09090B]/80 p-1 backdrop-blur-md"
        >
          {(['week', 'month'] as const).map((tab) => {
            const active = range === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setRange(tab);
                  setActiveIndex(null);
                }}
                className={`min-h-[38px] rounded-xl px-4 py-1.5 text-sm font-medium transition-all duration-200 active:scale-[0.96] ${
                  active
                    ? 'bg-white text-[#09090B] shadow-sm'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {tab === 'week' ? 'Week' : 'Month'}
              </button>
            );
          })}
        </div>
      </div>

      {!hasData ? (
        <div className="mt-6 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center">
          <p className="text-base font-medium text-white">No earnings data yet</p>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Add a paid time block to track earned and expected {range === 'week' ? 'weekly' : 'monthly'} income.
          </p>
        </div>
      ) : (
        <div key={range} className="animate-chart-reveal mt-5 relative">
          {isHovering && focusedCoord && (
            <div
              className="pointer-events-none absolute -top-2 z-20 -translate-x-1/2 rounded-xl border border-white/20 bg-[#141418]/90 px-3 py-1.5 shadow-xl backdrop-blur-xl transition-all duration-150 ease-out"
              style={{ left: `${tooltipLeftPct}%` }}
            >
              <div className="flex items-center gap-2 whitespace-nowrap text-xs">
                <span className="font-medium text-[#A1A1AA]">{focusedCoord.point.subLabel}</span>
                <span className="text-white/30">·</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {formatCurrency(focusedCoord.point.value, currency)} earned
                </span>
                {focusedCoord.point.expectedValue > 0 && (
                  <>
                    <span className="text-white/30">·</span>
                    <span className="font-mono text-[#A1A1AA] tabular-nums">
                      +{formatCurrency(focusedCoord.point.expectedValue, currency)} exp
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-52 sm:h-60 overflow-visible select-none touch-pan-y cursor-crosshair"
            role="img"
            aria-label={`${range === 'week' ? 'Weekly' : 'Monthly'} earned spline chart`}
            onPointerMove={(e) => handlePointerScrub(e.clientX)}
            onPointerDown={(e) => handlePointerScrub(e.clientX)}
            onPointerLeave={() => setActiveIndex(null)}
          >
            <defs>
              <linearGradient id="xflowGlassArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.24" />
                <stop offset="65%" stopColor="#FFFFFF" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </linearGradient>
              <filter id="xflowLineGlow" x="-10%" y="-20%" width="120%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {[0.25, 0.5, 0.75, 1].map((ratio) => {
              const gy = padTop + innerH * (1 - ratio);
              return (
                <line
                  key={ratio}
                  x1={padLeft}
                  x2={width - padRight}
                  y1={gy}
                  y2={gy}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray="3 5"
                  strokeWidth="1"
                />
              );
            })}

            <line
              x1={padLeft}
              x2={width - padRight}
              y1={baselineY}
              y2={baselineY}
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1"
            />

            <text
              x={width - padRight}
              y={padTop - 8}
              textAnchor="end"
              fill="#71717A"
              fontSize="11"
              className="font-mono tabular-nums"
            >
              {formatCurrency(maxVal, currency)}
            </text>

            {totalExpected > 0 && expectedLinePath && (
              <path
                d={expectedLinePath}
                fill="none"
                stroke="rgba(255,255,255,0.3)"
                strokeWidth="1.75"
                strokeDasharray="4 4"
                strokeLinecap="round"
              />
            )}

            {areaPath && <path d={areaPath} fill="url(#xflowGlassArea)" />}

            {earnedLinePath && (
              <path
                d={earnedLinePath}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="2.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                filter="url(#xflowLineGlow)"
              />
            )}

            {focusedCoord && isHovering && (
              <line
                x1={focusedCoord.x}
                x2={focusedCoord.x}
                y1={padTop}
                y2={baselineY}
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.25"
                strokeDasharray="2 3"
              />
            )}

            {coords.map((c, idx) => {
              const isSelected = focusedIdx === idx;
              const showDot =
                (isHovering && isSelected) ||
                (!isHovering && (range === 'week' || idx === coords.length - 1));

              return (
                <g key={c.point.date}>
                  {visibleLabelIndices.has(idx) && (
                    <text
                      x={c.x}
                      y={height - 6}
                      textAnchor="middle"
                      fill={isSelected ? '#FFFFFF' : '#71717A'}
                      fontSize="12"
                      fontWeight={isSelected ? '600' : '400'}
                      className="transition-colors duration-150"
                    >
                      {c.point.label}
                    </text>
                  )}

                  {showDot && (
                    <>
                      {isHovering && isSelected && (
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={12}
                          fill="rgba(255,255,255,0.16)"
                          className="transition-all duration-150"
                        />
                      )}
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={isSelected ? 5 : 3.25}
                        fill={isSelected ? '#FFFFFF' : '#09090B'}
                        stroke="#FFFFFF"
                        strokeWidth={isSelected ? 2.5 : 2}
                        className="transition-all duration-150"
                      />
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </section>
  );
};
