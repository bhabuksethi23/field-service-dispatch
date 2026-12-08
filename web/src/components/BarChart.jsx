// A plain inline SVG bar chart. The dashboard needs exactly one chart --
// completed jobs per day over 14 days -- so a charting library felt like a
// lot of install weight and API surface for one bar chart.
export default function BarChart({ data, xKey, yKey, height = 160 }) {
  const max = Math.max(1, ...data.map((d) => d[yKey]));
  const barWidth = 100 / data.length;

  return (
    <div className="bar-chart">
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="bar-chart-svg">
        {data.map((d, i) => {
          const barHeight = (d[yKey] / max) * (height - 20);
          return (
            <g key={i}>
              <rect
                x={i * barWidth + barWidth * 0.15}
                y={height - 20 - barHeight}
                width={barWidth * 0.7}
                height={barHeight}
                className="bar-chart-bar"
              >
                <title>{`${d[xKey]}: ${d[yKey]}`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      <div className="bar-chart-labels">
        {data.map((d, i) =>
          i % 2 === 0 ? (
            <span key={i} style={{ width: `${barWidth * 2}%` }}>
              {d[xKey].slice(5)}
            </span>
          ) : null
        )}
      </div>
    </div>
  );
}
