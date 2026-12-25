const CAR = "season-car";

/** The drawn car, once: every car on the page is a copy of it in its own colour (--paint; bare metal without one). */
export function CarSymbol() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <defs>
        <g id={CAR} strokeLinecap="round" strokeLinejoin="round">
          <path fill="#15171B" d="M3 7H15L20 18 39 21 49 17 93 17 111 23 127 29 150 31 153 26 166 25 169 34 166 43 153 42 150 37 127 39 111 45 93 51 49 51 39 47 20 50 15 61H3Z" />
          <path fill="none" stroke="#15171B" strokeWidth="2.2" d="M27 12 48 30 33 30 26 15M27 56 48 38 33 38 26 53M134 12 112 32 141 27 136 13M134 56 112 36 141 41 136 55M130 14 126 30M130 54 126 38" />
          <path fill="none" stroke="#687078" strokeWidth=".85" d="M31 13 47 29M31 55 47 39M135 14 118 30M135 54 118 38" />
          <path fill="#15171B" d="M2 6H16V62H2ZM151 6 167 4 170 13 169 26 164 34 169 42 170 55 167 64 151 62 153 52 153 16Z" />
          <path fill="var(--paint, #E6E8E8)" stroke="#15171B" strokeWidth="1.1" d="M5 8H13V60H5ZM155 9 166 7 167 16 164 29 159 33 155 26ZM155 59 166 61 167 52 164 39 159 35 155 42Z" />
          <path fill="#15171B" d="M8 8H10V60H8ZM157 8H159V27H157ZM157 41H159V60H157Z" />
          <path fill="none" stroke="#9BA2A7" strokeWidth=".9" d="M3 11V56M162 9 165 18 162 26M162 59 165 50 162 42" />
          <g fill="#101216" stroke="#15171B" strokeWidth="1">
            <rect x="17" y="2" width="25" height="15" rx="4" />
            <rect x="17" y="51" width="25" height="15" rx="4" />
            <rect x="124" y="3" width="22" height="13" rx="3.5" />
            <rect x="124" y="52" width="22" height="13" rx="3.5" />
          </g>
          <g fill="none" stroke="#697077" strokeWidth=".85">
            <path d="M20 4H39M20 15H39M20 53H39M20 64H39M127 5H143M127 14H143M127 54H143M127 63H143" />
            <path d="M19 7H40M19 10H40M19 13H40M19 55H40M19 58H40M19 61H40M126 8H144M126 11H144M126 57H144M126 60H144" opacity=".4" />
          </g>
          <path fill="#30353B" stroke="#15171B" strokeWidth="1.4" d="M33 27 54 16 87 15 106 20 116 28 116 40 106 48 87 53 54 52 33 41Z" />
          <path fill="var(--paint, #E6E8E8)" stroke="#15171B" strokeWidth="1.4" d="M16 31 43 27 64 19 91 19 107 24 119 29 147 31 164 33 164 35 147 37 119 39 107 44 91 49 64 49 43 41 16 37Z" />
          <path fill="#15171B" d="M31 31 52 27 72 21 91 21 72 30 51 34 72 38 91 47 72 47 52 41 31 37Z" />
          <path fill="var(--paint, #E6E8E8)" d="M18 32 48 30 75 25 84 30 84 38 75 43 48 38 18 36Z" />
          <path fill="#171A1F" stroke="#15171B" strokeWidth="1.5" d="M76 34 84 25 96 24 105 28 111 34 105 40 96 44 84 43Z" />
          <ellipse cx="94" cy="34" rx="7" ry="6" fill="#505860" />
          <circle cx="95" cy="34" r="4.4" fill="#E6E8E8" />
          <path fill="none" stroke="#15171B" strokeWidth="1.4" d="M92 32Q96 30 99 34L95 36" />
          <path fill="none" stroke="var(--paint, #E6E8E8)" strokeWidth="2" d="M85 25Q104 19 110 34 104 49 85 43M110 34H100" />
          <path fill="none" stroke="#15171B" strokeWidth="1.1" d="M112 31 145 33M112 37 145 35M58 22 71 20M58 46 71 48" />
          <path fill="none" stroke="#E6E8E8" opacity=".7" strokeWidth=".8" d="M49 26 67 20 83 19M49 42 67 48 83 49M24 33 48 32M24 35 48 36" />
          <path fill="#15171B" d="M66 32 80 27 83 30 80 38 66 36ZM102 23 106 17 114 17 114 21 107 22 105 26ZM102 45 106 51 114 51 114 47 107 46 105 42Z" />
          <path fill="#A3A9B0" d="M107 18H113V20H107ZM107 48H113V50H107Z" />
        </g>
      </defs>
    </svg>
  );
}

/** A car seen from above, nose to the right. */
export function Car({ colour, ...svg }: { colour?: string } & React.ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 172 68" aria-hidden="true" {...svg} style={colour ? ({ "--paint": colour } as React.CSSProperties) : undefined}>
      <use href={`#${CAR}`} />
    </svg>
  );
}

const TRAILS = Array.from({ length: 19 }, (_, i) => {
  const from = i - 9;
  const y = from * 1.9;
  const x = 12 + Math.abs(from) * 5 + ((from % 3) + 3) * 7;
  return {
    key: from,
    stroke: from === 0 ? "#15171B" : Math.abs(from) < 5 ? "#717980" : "#A3A9B0",
    strokeWidth: from === 0 ? 1.8 : 0.65,
    low: `M${x} ${97 + y}C122 ${97 + y},169 ${38 + y * 0.7},303 ${38 + y}`,
    high: `M${x + 21} ${43 + y}C112 ${43 + y},148 ${109 + y * 0.7},224 ${109 + y}`,
  };
});

/** Two cars crossing, their lines behind them: the change of leader each loop stands for. */
export function Passing({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 480 145" aria-hidden="true" className={className}>
      <g fill="none" strokeLinecap="round">
        {TRAILS.map(({ key, low, high, ...line }) => (
          <g key={key} {...line}>
            <path d={low} />
            <path d={high} />
          </g>
        ))}
      </g>
      <use href={`#${CAR}`} transform="translate(301 3) scale(1.02)" />
      <use href={`#${CAR}`} transform="translate(221 76) scale(.98)" style={{ "--paint": "#92999F" } as React.CSSProperties} />
    </svg>
  );
}
