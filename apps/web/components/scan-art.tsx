// A fixed illustration. No address details are used to draw it.
const tracks = Array.from({ length: 10 }, (_, n) => ({
  radius: 96 + n * 3,
  height: 23 + Math.abs(4 - n) * 2.8,
  angle: -22 + n * 1.65,
}));
const lights = Array.from({ length: 194 }, (_, n) => {
  const phase = n * 2.4;
  const dispersion = (Math.sin(n * 7.751) + 1) / 2;
  const x = Math.sin(phase) * (72 + 68 * dispersion);
  const y = Math.cos(phase) * (26 + 36 * dispersion) - x * 0.21;
  return { x, y, r: n % 15 === 0 ? 1.36 : 0.28 + dispersion * 0.5 };
});

export function ScanArt() {
  return (
    <svg className="scan-art" viewBox="-145 -94 290 188" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="scan-edge" x1="0" x2="0.9" y1="0.1" y2="1">
          <stop stopColor="currentColor" />
          <stop offset=".18" stopColor="currentColor" stopOpacity=".14" />
          <stop offset=".56" stopColor="currentColor" />
          <stop offset=".72" stopColor="currentColor" stopOpacity=".3" />
          <stop offset=".92" stopColor="currentColor" />
        </linearGradient>
        <linearGradient id="scan-ray">
          <stop stopColor="currentColor" stopOpacity="0" />
          <stop offset=".48" stopColor="currentColor" />
          <stop offset=".52" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="scan-glass" cx=".35" cy=".21" r=".82">
          <stop stopColor="currentColor" stopOpacity=".25" />
          <stop offset=".68" stopColor="currentColor" stopOpacity=".045" />
          <stop offset=".87" stopColor="currentColor" stopOpacity=".08" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".28" />
        </radialGradient>
      </defs>
      <g fill="currentColor">
        {lights.map(({ x, y, r }) => (
          <circle key={x} cx={x} cy={y} r={r} opacity={Math.min(r, 1)} />
        ))}
      </g>
      <g stroke="url(#scan-edge)" strokeWidth=".7">
        {tracks.map(({ angle, radius, height }) => (
          <ellipse
            key={angle}
            rx={radius}
            ry={height}
            transform={`rotate(${angle})`}
            opacity=".55"
          />
        ))}
      </g>
      <g transform="translate(-12,-10) rotate(6)" stroke="url(#scan-edge)">
        <path d="M37 37l33 33" stroke="currentColor" strokeWidth="14" strokeLinecap="round" />
        <path d="M42 42l24 24" stroke="var(--panel)" strokeWidth="10" />
        <circle r="53" fill="var(--panel)" strokeWidth="6" />
        <circle r="48" fill="url(#scan-glass)" strokeWidth="2" />
        <circle r="43" strokeDasharray="1 2.5" strokeWidth="3" />
        <path
          d="M-5-32H5v8h17v9L-6 14h28v10H5v8H-5v-8h-17v-9L6-14h-28v-10h17Z"
          fill="currentColor"
        />
        <path d="M-50 0H50" stroke="url(#scan-ray)" strokeWidth="2.1" />
      </g>
      <g fill="currentColor">
        <circle cx="92" cy="-35" r="2" />
        <circle cx="-87" cy="40" r="1.75" />
        <path d="M-52 -54l1 6 6 1-6 1-1 6-1-6-6-1 6-1Z" />
        <path d="M51 33l1 7 7 1-7 1-1 7-1-7-7-1 7-1Z" />
      </g>
    </svg>
  );
}
