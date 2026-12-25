/** The drawn car, once per page: every car on it is a <use> of this one, in its team's colour (currentColor). */
export function CarSymbols() {
  return (
    <svg className="pointer-events-none absolute size-0 overflow-hidden" aria-hidden="true" focusable="false">
      <defs>
        <g id="car-half">
          <path
            d="M-73-15L-62-28M-42-14L-61-29M-55-13L-54-24M21-12L53-29M34-8L67-27M50-7L58-26M71-6L59-23"
            fill="none"
            stroke="#15171B"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <path d="M-7-17L10-22 15-19 9-16Z" fill="#15171B" stroke="#E6E8E8" strokeWidth="1.4" />
          <rect x="-78" y="-40" width="34" height="20" rx="5" fill="#15171B" stroke="#E6E8E8" strokeWidth="2.5" />
          <rect x="43" y="-39" width="31" height="18" rx="5" fill="#15171B" stroke="#E6E8E8" strokeWidth="2.5" />
          <path
            d="M-72-37H-50M-74-24H-48M49-36H68M47-24H70"
            fill="none"
            stroke="#747C83"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <path d="M-70-34H-51M50-33H67" fill="none" stroke="#34393E" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M-93-33L-80-33-80-29-93-29Z" fill="currentColor" stroke="#15171B" strokeWidth="1.6" />
          <path
            d="M-48-13L-34-20-12-21 2-17 8-12-12-15-32-14Z"
            fill="currentColor"
            stroke="#15171B"
            strokeWidth="1.3"
          />
          <path d="M-35-12L-18-18-8-16-18-13Z" fill="#15171B" />
          <path d="M-74-5L-48-8-25-11-12-9-19-6-55-4Z" fill="currentColor" />
          <path d="M27-7L45-6 78-4 86-8 91-7 83-2 34-3Z" fill="currentColor" />
          <path d="M79-31L86-40 96-40 94-11 88-5 84-7 81-19Z" fill="#15171B" stroke="#E6E8E8" strokeWidth="2" />
          <path d="M85-33L91-37 90-15 86-12Z" fill="currentColor" />
          <path d="M94-32L93-18M81-23L84-17" fill="none" stroke="#A3A9B0" strokeWidth="1.3" />
        </g>
        <g id="car-art">
          <path
            d="M-97-33H-80V-12L-68-10-44-12-36-20-13-22 8-19 18-12 33-9 76-6 85-13 92-39 97-39 99-7 96 0 99 7 97 39 92 39 85 13 76 6 33 9 18 12 8 19-13 22-36 20-44 12-68 10-80 12V33H-97Z"
            fill="#15171B"
            stroke="#E6E8E8"
            strokeWidth="5"
            strokeLinejoin="round"
          />
          <path d="M-96-31H-80V31H-96Z" fill="#15171B" stroke="#15171B" strokeWidth="2" />
          <path d="M-90-28V28M-84-27V27" stroke="currentColor" strokeWidth="2.6" />
          <path
            d="M-81-8L-54-13-37-18-13-21 7-18 24-9 39-7 83-5 91 0 83 5 39 7 24 9 7 18-13 21-37 18-54 13-81 8Z"
            fill="#15171B"
            stroke="#15171B"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <use href="#car-half" />
          <use href="#car-half" transform="scale(1 -1)" />
          <path
            d="M-78 0L-58-4-31-5-15-9 5-10 20-8 31-4 78-3 87 0 78 3 31 4 20 8 5 10-15 9-31 5-58 4Z"
            fill="currentColor"
            stroke="#15171B"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M-58 0L-35-4-18-5-12 0-18 5-35 4Z" fill="#15171B" />
          <path d="M-50 0H-24" stroke="#B5BBC0" strokeWidth="1.7" strokeLinecap="round" />
          <path
            d="M-11 0Q-9-9 1-9H10Q24-8 26 0Q24 8 10 9H1Q-9 9-11 0Z"
            fill="#15171B"
            stroke="#E6E8E8"
            strokeWidth="1.8"
          />
          <ellipse cx="3" cy="0" rx="6.8" ry="6.3" fill="#E6E8E8" />
          <path d="M1-5Q7-5 9-1V2Q6 5 1 5L4 1V-1Z" fill="#15171B" />
          <path
            d="M-8-8Q9-15 20-5L23 0 20 5Q9 15-8 8M22 0H31"
            fill="none"
            stroke="#15171B"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path d="M33 0H78" stroke="#15171B" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M88-9Q98-6 98 0T88 9L84 4 88 0 84-4Z" fill="#15171B" />
        </g>
      </defs>
    </svg>
  );
}

/** One drawn car, nose to the right. The pictures find theirs by data-f or data-car. */
export function CarArt({
  colour,
  className,
  ...data
}: {
  colour?: string;
  className?: string;
  "data-f"?: string;
  "data-car"?: string;
}) {
  return (
    <svg viewBox="-104 -46 208 92" className={className} style={colour ? { color: colour } : undefined} aria-hidden="true" {...data}>
      <use href="#car-art" />
    </svg>
  );
}
