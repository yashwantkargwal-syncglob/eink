import { memo } from 'react'
import type { ClockFace } from '@shared/types'

const ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
const C = 100

function polar(r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180
  return [C + r * Math.cos(a), C + r * Math.sin(a)]
}

/** Static parts of the face. Memoised: it only re-renders when the face style changes. */
const Face = memo(function Face({ face }: { face: ClockFace }) {
  const ticks: React.JSX.Element[] = []
  const count = face === 'minimal' ? 12 : 60
  for (let i = 0; i < count; i++) {
    const deg = (i * 360) / count
    const hour = face === 'minimal' || i % 5 === 0
    const inner = face === 'minimal' ? 80 : hour ? 83 : 89
    const [x1, y1] = polar(inner, deg)
    const [x2, y2] = polar(93, deg)
    ticks.push(
      <line
        key={i}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="var(--pb-ink)"
        strokeWidth={face === 'minimal' ? 3 : hour ? 2.6 : 1}
        strokeLinecap="butt"
      />
    )
  }
  const numerals =
    face === 'minimal'
      ? null
      : Array.from({ length: 12 }, (_, i) => {
          const [x, y] = polar(face === 'roman' ? 70 : 71, i * 30)
          return (
            <text
              key={i}
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="central"
              fill="var(--pb-ink)"
              fontSize={face === 'roman' ? 11 : 14}
              fontWeight={600}
              style={{ fontFamily: 'var(--font-serif)', letterSpacing: face === 'roman' ? '-0.02em' : 0 }}
            >
              {face === 'roman' ? ROMAN[i] : i === 0 ? 12 : i}
            </text>
          )
        })
  return (
    <g>
      <circle cx={C} cy={C} r={97} fill="var(--pb-paper)" stroke="var(--pb-ink)" strokeWidth={2.5} />
      {ticks}
      {numerals}
    </g>
  )
})

function Hand({
  deg,
  length,
  tail,
  width
}: {
  deg: number
  length: number
  tail: number
  width: number
}): React.JSX.Element {
  return (
    <line
      x1={C}
      y1={C + tail}
      x2={C}
      y2={C - length}
      stroke="var(--pb-ink)"
      strokeWidth={width}
      strokeLinecap="butt"
      transform={`rotate(${deg} ${C} ${C})`}
    />
  )
}

interface AnalogClockProps {
  time: Date
  face: ClockFace
  seconds: boolean
  size?: number | string
}

export function AnalogClock({ time, face, seconds, size = 300 }: AnalogClockProps): React.JSX.Element {
  const h = time.getHours() % 12
  const m = time.getMinutes()
  const s = time.getSeconds()
  const minuteDeg = (m + (seconds ? s / 60 : 0)) * 6
  const hourDeg = (h + m / 60) * 30
  return (
    <svg
      viewBox="0 0 200 200"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Analog clock showing ${time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
      className="block max-w-full"
    >
      <Face face={face} />
      <Hand deg={hourDeg} length={48} tail={10} width={6} />
      <Hand deg={minuteDeg} length={74} tail={12} width={3.5} />
      {seconds && <Hand deg={s * 6} length={82} tail={18} width={1.4} />}
      <rect x={C - 4} y={C - 4} width={8} height={8} fill="var(--pb-ink)" />
    </svg>
  )
}
