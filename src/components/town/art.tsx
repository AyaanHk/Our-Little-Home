import { useId, type ReactNode } from 'react'
import { rand } from '../../lib/rand'

/** All town art shares one coordinate system: 1600 x 600, drawn into a box that is 5% wider than the frame. */
const VIEW = '-40 0 1680 600'
const PM = 'xMidYMax slice'

/* ------------------------------------------------------------------ sky */

function Cloud({ y, scale, dur, delay, opacity = 0.92 }: { y: number; scale: number; dur: number; delay: number; opacity?: number }) {
  return (
    <g className="cloud" style={{ animationDuration: `${dur}s`, animationDelay: `${delay}s` }}>
      <g transform={`translate(0 ${y}) scale(${scale})`} fill="var(--cloud)" opacity={String(opacity)}>
        <rect x="0" y="34" width="150" height="40" rx="20" />
        <circle cx="46" cy="36" r="28" />
        <circle cx="92" cy="26" r="36" />
      </g>
    </g>
  )
}

const STARS = Array.from({ length: 30 }, (_, i) => ({
  x: rand(i, 1) * 1560 + 20,
  y: rand(i, 2) * 300 + 14,
  r: 1.4 + rand(i, 3) * 1.8,
  delay: -rand(i, 4) * 3,
}))

export function SkyArt({ slice = false }: { slice?: boolean }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg viewBox={VIEW} preserveAspectRatio={slice ? PM : 'xMidYMid meet'} className="absolute inset-0 h-full w-full" aria-hidden="true">
      <defs>
        <radialGradient id={`glow${id}`}>
          <stop offset="0" style={{ stopColor: 'var(--sun)', stopOpacity: 0.85 }} />
          <stop offset="1" style={{ stopColor: 'var(--sun)', stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      <g className="stars" fill="var(--sun)">
        {STARS.map((s, i) => (
          <circle key={i} className="twinkle" cx={s.x} cy={s.y} r={s.r} style={{ animationDelay: `${s.delay}s` }} />
        ))}
      </g>
      <g className="sun" transform="translate(1230 110)">
        <circle r="120" fill={`url(#glow${id})`} />
        <circle r="46" fill="var(--sun)" />
      </g>
      <g className="moon" transform="translate(1230 110)">
        <circle r="110" fill={`url(#glow${id})`} />
        <circle r="44" fill="var(--sun)" />
        <circle cx="-14" cy="-8" r="9" fill="#000" opacity=".08" />
        <circle cx="14" cy="14" r="6" fill="#000" opacity=".08" />
        <circle cx="12" cy="-18" r="4" fill="#000" opacity=".08" />
      </g>
      <Cloud y={70} scale={1} dur={95} delay={-10} opacity={slice ? 0.45 : 0.92} />
      <Cloud y={150} scale={0.7} dur={120} delay={-62} opacity={slice ? 0.45 : 0.92} />
      <Cloud y={36} scale={0.6} dur={150} delay={-100} opacity={slice ? 0.45 : 0.92} />
      <Cloud y={210} scale={0.9} dur={110} delay={-34} opacity={slice ? 0.45 : 0.92} />
      <Cloud y={110} scale={0.5} dur={170} delay={-140} opacity={slice ? 0.45 : 0.92} />
    </svg>
  )
}

/* ---------------------------------------------------------------- ground */

export function HillsArt({ slice = false }: { slice?: boolean }) {
  return (
    <svg viewBox={VIEW} preserveAspectRatio={slice ? PM : 'xMidYMid meet'} className="absolute inset-0 h-full w-full" aria-hidden="true">
      <path d="M-40 430 C 200 350, 380 380, 560 430 S 900 480, 1100 410 S 1450 350, 1640 420 V600 H-40Z" fill="var(--hill-far)" />
      <path d="M-40 480 C 250 425, 450 450, 700 490 S 1150 505, 1350 450 S 1550 435, 1640 470 V600 H-40Z" fill="var(--hill-mid)" />
    </svg>
  )
}

const FLOWERS = [90, 150, 215, 300, 345, 430, 470, 520, 700, 760, 830, 980, 1030, 1200, 1310, 1340, 1480, 1560]
const FLOWER_COLORS = ['var(--blush)', 'var(--butter)', 'var(--lavender)', 'var(--peach)', 'var(--rose)']

export function GroundArt({ slice = false }: { slice?: boolean }) {
  return (
    <svg viewBox={VIEW} preserveAspectRatio={slice ? PM : 'xMidYMid meet'} className="absolute inset-0 h-full w-full" aria-hidden="true">
      <path d="M-40 506 C 400 494, 1200 494, 1640 506 V600 H-40Z" fill="var(--grass)" />
      <path d="M-40 566 C 300 534, 600 580, 900 548 S 1400 534, 1640 560 V 594 C 1300 580, 1000 594, 700 584 S 250 590, -40 594Z" fill="var(--path)" />
      {FLOWERS.map((x, i) => {
        const y = 516 + ((i * 13) % 22)
        return (
          <g key={x}>
            <path d={`M${x} ${y} v14`} stroke="var(--leaf2)" strokeWidth="3" strokeLinecap="round" />
            <circle cx={x} cy={y} r="7" fill={FLOWER_COLORS[i % 5]} />
            <circle cx={x} cy={y} r="2.5" fill="var(--sun)" />
          </g>
        )
      })}
    </svg>
  )
}

/* ------------------------------------------------------------- buildings */

const Heart = ({ x, y, s = 1, fill }: { x: number; y: number; s?: number; fill: string }) => (
  <path d="M0 9 C-19 -4 -11 -19 0 -8 C11 -19 19 -4 0 9Z" transform={`translate(${x} ${y}) scale(${s})`} fill={fill} />
)
const Shadow = ({ cx, rx }: { cx: number; rx: number }) => <ellipse cx={cx} cy={503} rx={rx} ry={9} fill="var(--plum)" opacity=".1" />
const Bush = ({ cx, r = 22 }: { cx: number; r?: number }) => (
  <g fill="var(--leaf2)">
    <circle cx={cx} cy={500 - r * 0.6} r={r} />
    <circle cx={cx + r * 0.9} cy={500 - r * 0.4} r={r * 0.75} />
  </g>
)
const Sparkle = ({ x, y, s = 8 }: { x: number; y: number; s?: number }) => (
  <path d={`M${x} ${y - s} L${x + s * 0.3} ${y - s * 0.3} L${x + s} ${y} L${x + s * 0.3} ${y + s * 0.3} L${x} ${y + s} L${x - s * 0.3} ${y + s * 0.3} L${x - s} ${y} L${x - s * 0.3} ${y - s * 0.3}Z`} fill="var(--sun)" className="twinkle" />
)

function Cottage() {
  return (
    <g>
      <Shadow cx={180} rx={130} />
      <Bush cx={86} r={20} />
      <rect x="226" y="296" width="30" height="58" rx="7" fill="var(--rose)" />
      <rect x="92" y="372" width="176" height="128" rx="16" fill="var(--blush)" />
      <polygon points="62,388 180,264 298,388" fill="var(--berry)" stroke="var(--berry)" strokeWidth="16" strokeLinejoin="round" />
      <Heart x={180} y={372} s={1.5} fill="var(--cream)" />
      <rect x="158" y="428" width="44" height="72" rx="22" fill="var(--peach)" />
      <circle cx="192" cy="468" r="3.5" fill="var(--plum)" />
      {[122, 238].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="436" r="21" fill="var(--cream)" />
          <path d={`M${cx - 21} 436 h42 M${cx} 415 v42`} stroke="var(--rose)" strokeWidth="3" />
          <circle cx={cx} cy="436" r="21" fill="none" stroke="var(--rose)" strokeWidth="4" />
        </g>
      ))}
      <g>
        {[104, 124, 140, 218, 240, 258].map((x, i) => (
          <circle key={x} cx={x} cy={498} r="6" fill={['var(--butter)', 'var(--lavender)', 'var(--cream)'][i % 3]} />
        ))}
      </g>
    </g>
  )
}

function PhotoBooth() {
  return (
    <g>
      <Shadow cx={400} rx={84} />
      <rect x="348" y="408" width="104" height="92" rx="14" fill="var(--lavender)" />
      <rect x="336" y="392" width="128" height="24" rx="12" fill="var(--periwinkle)" />
      <rect x="366" y="432" width="68" height="68" rx="8" fill="var(--berry)" />
      <path d="M400 432 V500" stroke="var(--rose)" strokeWidth="3" />
      <path d="M366 432 q17 16 34 0 q17 16 34 0" fill="var(--rose)" />
      <rect x="396" y="356" width="8" height="38" fill="var(--wood)" />
      <rect x="372" y="326" width="56" height="36" rx="11" fill="var(--plum)" />
      <rect x="384" y="319" width="16" height="10" rx="4" fill="var(--plum)" />
      <circle cx="400" cy="345" r="12" fill="var(--cream)" />
      <circle cx="400" cy="345" r="6.5" fill="var(--sky)" />
      <Sparkle x={448} y={330} />
      <Sparkle x={352} y={340} s={6} />
    </g>
  )
}

function Treehouse() {
  return (
    <g>
      <Shadow cx={630} rx={110} />
      <path d="M606 500 Q600 420 614 340 L654 340 Q668 420 662 500 Z" fill="var(--wood)" />
      <g fill="var(--leaf)">
        <circle cx="556" cy="338" r="64" />
        <circle cx="708" cy="332" r="68" />
        <circle cx="632" cy="278" r="74" />
        <circle cx="520" cy="392" r="40" />
        <circle cx="750" cy="388" r="38" />
      </g>
      <g fill="var(--leaf2)" opacity=".7">
        <circle cx="590" cy="250" r="22" />
        <circle cx="690" cy="296" r="26" />
        <circle cx="534" cy="350" r="18" />
      </g>
      <rect x="584" y="318" width="108" height="76" rx="12" fill="var(--butter)" />
      <polygon points="574,324 638,268 702,324" fill="var(--peach)" stroke="var(--peach)" strokeWidth="14" strokeLinejoin="round" />
      <circle cx="638" cy="356" r="17" fill="var(--sky)" />
      <path d="M621 356 h34 M638 339 v34" stroke="var(--cream)" strokeWidth="3" />
      <path d="M638 268 v-34" stroke="var(--wood)" strokeWidth="3" />
      <path d="M638 234 l26 10 l-26 10z" fill="var(--berry)" />
      <g stroke="var(--wood)" strokeWidth="3" strokeLinecap="round">
        <path d="M598 394 L590 480 M624 394 L616 480" />
        {[410, 428, 446, 464].map((y, i) => (
          <path key={y} d={`M${596 - i * 1.6} ${y} H${622 - i * 1.6}`} />
        ))}
      </g>
      <Bush cx={560} r={20} />
    </g>
  )
}

function ArcadeTent() {
  const stripes = [0, 1, 2, 3, 4, 5]
  return (
    <g>
      <Shadow cx={900} rx={110} />
      {stripes.map((i) => (
        <polygon key={i} points={`${840 + 20 * i},392 ${860 + 20 * i},392 ${840 + 30 * (i + 1)},500 ${810 + 30 * (i + 1)},500`} fill={i % 2 ? 'var(--cream)' : 'var(--peach)'} />
      ))}
      <path d="M876 500 Q880 438 900 432 Q920 438 924 500Z" fill="var(--plum)" />
      <path d="M816 404 L900 322 L984 404 Q962 418 942 404 Q921 418 900 404 Q879 418 858 404 Q838 418 816 404Z" fill="var(--berry)" />
      <polygon points="900,322 858,404 879,404" fill="var(--cream)" opacity=".7" />
      <polygon points="900,322 942,404 921,404" fill="var(--cream)" opacity=".7" />
      <path d="M900 322 V290" stroke="var(--wood)" strokeWidth="3" />
      <path d="M900 290 l26 10 l-26 10z" fill="var(--butter)" />
      <rect x="876" y="412" width="48" height="22" rx="11" fill="var(--plum)" />
      <path d="M890 423 h10 M895 418 v10" stroke="var(--cream)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="910" cy="420" r="2.6" fill="var(--butter)" />
      <circle cx="916" cy="426" r="2.6" fill="var(--rose)" />
      <Bush cx={822} r={18} />
    </g>
  )
}

function Lighthouse() {
  const id = useId().replace(/:/g, '')
  return (
    <g>
      <defs>
        <radialGradient id={`lamp${id}`}>
          <stop offset="0" style={{ stopColor: 'var(--sun)', stopOpacity: 0.75 }} />
          <stop offset="1" style={{ stopColor: 'var(--sun)', stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      <Shadow cx={1125} rx={78} />
      <ellipse cx="1125" cy="504" rx="84" ry="16" fill="var(--leaf)" />
      <circle cx="1125" cy="262" r="70" fill={`url(#lamp${id})`} className="pulse" />
      <path d="M1098 500 L1112 282 H1138 L1152 500 Z" fill="var(--tower)" />
      <polygon points="1103.8,430 1146.2,430 1147.9,462 1102.1,462" fill="var(--berry)" />
      <polygon points="1108.2,350 1141.8,350 1143.6,382 1106.4,382" fill="var(--berry)" />
      <rect x="1100" y="276" width="50" height="9" rx="4.5" fill="var(--plum-soft)" />
      <rect x="1108" y="244" width="34" height="34" rx="7" fill="var(--butter)" />
      <polygon points="1104,248 1125,220 1146,248" fill="var(--berry)" stroke="var(--berry)" strokeWidth="8" strokeLinejoin="round" />
      <rect x="1117" y="468" width="16" height="32" rx="8" fill="var(--peach)" />
      <g className="bob" style={{ animationDuration: '4s' }}>
        <g transform="translate(1125 150)">
          <path d="M0 40 c-14-18-26-28-26-46 a26 26 0 1 1 52 0 c0 18-12 28-26 46z" fill="var(--berry)" />
          <circle cy="-6" r="10" fill="var(--cream)" />
        </g>
      </g>
    </g>
  )
}

function Mailbox() {
  return (
    <g>
      <Shadow cx={1256} rx={52} />
      <rect x="1250" y="430" width="12" height="72" rx="3" fill="var(--wood)" />
      <g>
        <rect x="1238" y="352" width="38" height="26" rx="4" fill="var(--cream)" />
        <path d="M1238 354 l19 13 l19-13" fill="none" stroke="var(--rose)" strokeWidth="2.5" />
      </g>
      <path d="M1210 432 V398 Q1210 372 1256 372 Q1302 372 1302 398 V432 Z" fill="var(--sky)" />
      <Heart x={1256} y={408} s={1.1} fill="var(--berry)" />
      <rect x="1302" y="388" width="6" height="40" rx="3" fill="var(--wood)" />
      <rect x="1304" y="384" width="24" height="14" rx="4" fill="var(--berry)" />
    </g>
  )
}

function Observatory() {
  return (
    <g>
      <Shadow cx={1410} rx={76} />
      <rect x="1348" y="416" width="124" height="84" rx="12" fill="var(--lavender)" />
      <path d="M1352 418 A58 58 0 0 1 1468 418 Z" fill="var(--periwinkle)" />
      <path d="M1402 360 L1418 360 L1421 418 L1399 418Z" fill="var(--cream)" />
      <g transform="rotate(32 1410 392)">
        <rect x="1403" y="344" width="14" height="50" rx="5" fill="var(--plum)" />
        <rect x="1401" y="338" width="18" height="10" rx="4" fill="var(--rose)" />
      </g>
      <rect x="1396" y="452" width="28" height="48" rx="14" fill="var(--butter)" />
      <Sparkle x={1372} y={444} s={7} />
      <Sparkle x={1450} y={446} s={7} />
      <Sparkle x={1380} y={392} s={5} />
    </g>
  )
}

function WeatherVane() {
  return (
    <g>
      <Shadow cx={1535} rx={36} />
      <ellipse cx="1535" cy="498" rx="30" ry="9" fill="var(--hill-mid)" />
      <rect x="1531" y="350" width="8" height="150" rx="3" fill="var(--wood)" />
      <rect x="1502" y="392" width="66" height="6" rx="3" fill="var(--wood)" />
      <circle cx="1535" cy="410" r="12" fill="var(--sun)" />
      <g className="vane" style={{ transformOrigin: '1535px 345px' }}>
        <rect x="1505" y="341" width="62" height="7" rx="3" fill="var(--berry)" />
        <polygon points="1565,332 1584,344.5 1565,357" fill="var(--berry)" />
        <polygon points="1507,332 1490,344.5 1507,357" fill="var(--rose)" />
        <circle cx="1535" cy="344.5" r="6" fill="var(--butter)" />
      </g>
    </g>
  )
}

function GiftBalloon() {
  return (
    <g className="bob" style={{ animationDuration: '6s' }}>
      <path d="M826 198 L842 236 M894 198 L878 236" stroke="var(--wood)" strokeWidth="2.5" />
      <rect x="838" y="234" width="44" height="28" rx="7" fill="var(--wood)" />
      <path d="M838 246 h44" stroke="var(--peach)" strokeWidth="3" />
      <ellipse cx="860" cy="130" rx="64" ry="74" fill="var(--peach)" />
      <ellipse cx="860" cy="130" rx="40" ry="74" fill="var(--berry)" />
      <ellipse cx="860" cy="130" rx="15" ry="74" fill="var(--butter)" />
      <path d="M840 196 h40 l-6 12 h-28z" fill="var(--rose)" />
      <g transform="translate(860 58)">
        <ellipse cx="-14" cy="-8" rx="14" ry="8" transform="rotate(-24 -14 -8)" fill="var(--butter)" />
        <ellipse cx="14" cy="-8" rx="14" ry="8" transform="rotate(24 14 -8)" fill="var(--butter)" />
        <circle r="6" fill="var(--berry)" />
      </g>
    </g>
  )
}

export function BuildingsArt(): ReactNode {
  return (
    <svg viewBox={VIEW} preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full" aria-hidden="true">
      <Bush cx={330} r={20} />
      <Bush cx={1010} r={18} />
      <Bush cx={1330} r={16} />
      <Cottage />
      <PhotoBooth />
      <Treehouse />
      <ArcadeTent />
      <Lighthouse />
      <Mailbox />
      <Observatory />
      <WeatherVane />
      <GiftBalloon />
    </svg>
  )
}

/** Click areas, in the same 1600 x 600 units as the art. `id` is the module the building opens. */
export interface TownBuilding {
  id: string
  box: { x: number; y: number; w: number; h: number }
}

export const TOWN_BUILDINGS: TownBuilding[] = [
  { id: 'daily-notes', box: { x: 62, y: 262, w: 236, h: 242 } },
  { id: 'show-up', box: { x: 332, y: 316, w: 136, h: 188 } },
  { id: 'our-little-world', box: { x: 486, y: 215, w: 280, h: 289 } },
  { id: 'play-together', box: { x: 806, y: 316, w: 188, h: 188 } },
  { id: 'adventures', box: { x: 1060, y: 130, w: 130, h: 374 } },
  { id: 'reach-out', box: { x: 1206, y: 346, w: 126, h: 158 } },
  { id: 'memories', box: { x: 1344, y: 336, w: 134, h: 164 } },
  { id: 'mood-weather', box: { x: 1482, y: 322, w: 106, h: 182 } },
  { id: 'surprises', box: { x: 790, y: 54, w: 140, h: 212 } },
]
