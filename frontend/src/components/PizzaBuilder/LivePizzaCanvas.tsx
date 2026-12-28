import type { CSSProperties } from "react"
import type {
  CustomPizzaIngredientSnapshot,
  PizzaSize,
} from "@/lib/pizzaBuilderApi"

export type BakePhase = "idle" | "baking" | "boxing"

interface LivePizzaCanvasProps {
  size?: PizzaSize
  crustKey?: string
  crustLayerUrl?: string | null
  sauceKey?: string | null
  sauceLayerUrl?: string | null
  cheeseKey?: string | null
  cheeseLayerUrl?: string | null
  toppings: CustomPizzaIngredientSnapshot[]
  pizzaName?: string
  crustLabel?: string
  summaryLines?: string[]
  rotationDeg?: number
  bakePhase?: BakePhase
  bakeCountdown?: string
  isBaking?: boolean
  isBaked?: boolean
  compact?: boolean
  className?: string
}

interface PiecePlacement {
  x: number
  y: number
  rot: number
  scale: number
}

interface ToppingScatterProfile {
  piecePct: number
  pieces: PiecePlacement[]
}

function hashSeed(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function makeOrganicScatter(
  seedKey: string,
  count: number,
  phaseDeg: number,
  includeCenter = false,
): PiecePlacement[] {
  const seed = hashSeed(seedKey)
  const out: PiecePlacement[] = []
  let idx = 0

  if (includeCenter) {
    out.push({
      x: 50 + ((seed % 7) - 3) * 0.6,
      y: 50 + (((seed >> 3) % 7) - 3) * 0.6,
      rot: (seed % 360) - 180,
      scale: 0.96,
    })
    idx = 1
  }

  const remaining = count - idx
  const innerCount = Math.max(2, Math.round(remaining * 0.4))
  const outerCount = remaining - innerCount

  for (let i = 0; i < innerCount; i++) {
    const jitter = (((seed + i * 37) % 19) - 9) * 1.1
    const deg = phaseDeg + (360 / innerCount) * i + jitter
    const r = 15.5 + (((seed + i * 17) % 7) - 3) * 1.1
    const rad = (deg * Math.PI) / 180
    out.push({
      x: 50 + r * Math.cos(rad),
      y: 50 + r * Math.sin(rad),
      rot: ((seed + i * 73) % 360) - 180,
      scale: 0.9 + ((seed + i * 13) % 20) * 0.01,
    })
  }

  for (let i = 0; i < outerCount; i++) {
    const jitter = (((seed + i * 53) % 17) - 8) * 1.0
    const deg = phaseDeg + 28 + (360 / outerCount) * i + jitter
    const r = 29.5 + (((seed + i * 23) % 9) - 4) * 0.95
    const rad = (deg * Math.PI) / 180
    out.push({
      x: 50 + r * Math.cos(rad),
      y: 50 + r * Math.sin(rad),
      rot: ((seed + i * 97) % 360) - 180,
      scale: 0.88 + ((seed + i * 19) % 22) * 0.01,
    })
  }

  return out
}

const TOPPING_PROFILES: Record<string, ToppingScatterProfile> = {
  pepperoni: {
    piecePct: 14.5,
    pieces: makeOrganicScatter("pepperoni", 11, 8, true),
  },
  ham: {
    piecePct: 13.5,
    pieces: makeOrganicScatter("ham", 9, 24, false),
  },
  bacon: {
    piecePct: 15.5,
    pieces: makeOrganicScatter("bacon", 8, 42, false),
  },
  sausage: {
    piecePct: 12.5,
    pieces: makeOrganicScatter("sausage", 10, 62, false),
  },
  chicken: {
    piecePct: 13.5,
    pieces: makeOrganicScatter("chicken", 9, 80, false),
  },
  beef: {
    piecePct: 11.5,
    pieces: makeOrganicScatter("beef", 12, 102, true),
  },
  seafood: {
    piecePct: 14.0,
    pieces: makeOrganicScatter("seafood", 8, 125, false),
  },
  mushroom: {
    piecePct: 13.0,
    pieces: makeOrganicScatter("mushroom", 10, 15, false),
  },
  onion: {
    piecePct: 14.0,
    pieces: makeOrganicScatter("onion", 9, 50, false),
  },
  green_bell_pepper: {
    piecePct: 13.0,
    pieces: makeOrganicScatter("green_bell_pepper", 9, 72, false),
  },
  red_bell_pepper: {
    piecePct: 13.0,
    pieces: makeOrganicScatter("red_bell_pepper", 9, 108, false),
  },
  black_olive: {
    piecePct: 10.5,
    pieces: makeOrganicScatter("black_olive", 12, 34, true),
  },
  corn: {
    piecePct: 8.0,
    pieces: makeOrganicScatter("corn", 16, 18, false),
  },
  tomato: {
    piecePct: 13.5,
    pieces: makeOrganicScatter("tomato", 8, 92, false),
  },
  pineapple: {
    piecePct: 12.0,
    pieces: makeOrganicScatter("pineapple", 9, 140, false),
  },
  fresh_basil: {
    piecePct: 12.5,
    pieces: makeOrganicScatter("fresh_basil", 7, 5, true),
  },
}

const KNOWN_CRUSTS = new Set([
  "thin_crust",
  "original_crust",
  "thick_crust",
  "cheese_burst",
])
const KNOWN_SAUCES = new Set([
  "tomato_sauce",
  "bbq_sauce",
  "pesto_sauce",
  "cream_sauce",
  "spicy_sauce",
])
const KNOWN_CHEESES = new Set([
  "mozzarella",
  "cheddar",
  "parmesan",
  "four_cheese",
])

const ASSET_VER = "20261228v5"

function withAssetVersion(url: string): string {
  if (!url.startsWith("/images/")) return url
  return url.includes("?") ? `${url}&v=${ASSET_VER}` : `${url}?v=${ASSET_VER}`
}

function getToppingLayerSrc(ing: CustomPizzaIngredientSnapshot): string {
  if (ing.layer_image_url) {
    return withAssetVersion(ing.layer_image_url)
  }
  if (TOPPING_PROFILES[ing.visual_key]) {
    return withAssetVersion(`/images/layers/${ing.visual_key}.png`)
  }
  if (ing.image_url) {
    return withAssetVersion(ing.image_url)
  }
  return withAssetVersion("/images/layers/sausage.png")
}

export function LivePizzaCanvas({
  size = "M",
  crustKey = "original_crust",
  crustLayerUrl = null,
  sauceKey = "tomato_sauce",
  sauceLayerUrl = null,
  cheeseKey = "mozzarella",
  cheeseLayerUrl = null,
  toppings,
  pizzaName = "UnoPizza #101",
  crustLabel = "Original Crust",
  summaryLines = [],
  rotationDeg = 0,
  bakePhase = "idle",
  bakeCountdown = "00:45",
  isBaking = false,
  isBaked = false,
  compact = false,
  className = "",
}: LivePizzaCanvasProps) {
  const safeCrust = KNOWN_CRUSTS.has(crustKey) ? crustKey : "original_crust"
  const crustSrc = withAssetVersion(
    crustLayerUrl || `/images/layers/${safeCrust}.png`,
  )

  const safeSauce = sauceKey
    ? KNOWN_SAUCES.has(sauceKey)
      ? sauceKey
      : "tomato_sauce"
    : null
  const sauceSrc = sauceLayerUrl
    ? withAssetVersion(sauceLayerUrl)
    : safeSauce
      ? withAssetVersion(`/images/layers/${safeSauce}.png`)
      : null

  const safeCheese = cheeseKey
    ? KNOWN_CHEESES.has(cheeseKey)
      ? cheeseKey
      : "mozzarella"
    : null
  const cheeseSrc = cheeseLayerUrl
    ? withAssetVersion(cheeseLayerUrl)
    : safeCheese
      ? withAssetVersion(`/images/layers/${safeCheese}.png`)
      : null

  const activeBaking = isBaking || bakePhase === "baking"
  const activeBoxing = bakePhase === "boxing"
  const scale = size === "S" ? 0.85 : size === "L" ? 1.03 : 0.94

  const meatToppings = toppings.filter((t) => t.category === "MEAT")
  const veggieToppings = toppings.filter(
    (t) => t.category !== "MEAT" && t.visual_key !== "fresh_basil",
  )
  const basilToppings = toppings.filter((t) => t.visual_key === "fresh_basil")
  const orderedToppings = [...meatToppings, ...veggieToppings, ...basilToppings]

  const bakeFilter =
    isBaked || activeBoxing
      ? "saturate(1.16) contrast(1.09) brightness(0.93)"
      : activeBaking
        ? "saturate(1.12) contrast(1.06) brightness(0.96)"
        : "contrast(1.03)"

  return (
    <div
      className={`relative flex items-center justify-center select-none ${className}`}
    >
      {/* Artisan kraft wooden pizza box frame (matched to unopizza.mp4) */}
      <div
        className={`relative flex items-center justify-center overflow-hidden rounded-lg transition-all duration-500 ${
          compact
            ? "size-full rounded-md bg-[#EFE4D2] p-0.5"
            : "aspect-square w-full max-w-[430px] border-[11px] border-[#DFC7A4] bg-gradient-to-br from-[#F4E9D8] via-[#EFE0CA] to-[#E6D2B4] p-4 shadow-[0_24px_55px_rgba(59,38,29,0.18),inset_0_2px_14px_rgba(92,58,33,0.18)]"
        }`}
      >
        {/* Warm glowing oven vignette while baking (00:35) */}
        {activeBaking && !compact && (
          <div className="pointer-events-none absolute inset-0 z-20 animate-pulse bg-radial from-transparent via-orange-500/20 to-[#5A2008]/55" />
        )}

        {/* REALISTIC MULTI-LAYER PHOTOGRAPHIC PIZZA COMPOSER */}
        <div
          className="relative aspect-square w-full transition-all duration-500 ease-out"
          style={{
            transform: `scale(${compact ? 1 : scale}) rotate(${compact ? 0 : rotationDeg}deg)`,
            filter: bakeFilter,
          }}
          role="img"
          aria-label="Xem trước chiếc pizza UnoPizza ghép lớp ảnh thật"
        >
          {/* LAYER 1: REAL PHOTOGRAPHED CRUST BASE (drops in on change) */}
          <img
            key={crustSrc}
            src={crustSrc}
            alt={`Đế bánh ${safeCrust}`}
            draggable={false}
            className={`pointer-events-none absolute inset-0 h-full w-full object-contain drop-shadow-[0_14px_22px_rgba(45,24,10,0.42)] ${
              compact ? "" : "animate-crust-drop"
            }`}
          />

          {/* LAYER 2: REAL PHOTOGRAPHED SAUCE (ladle spreads outward from center!) */}
          {sauceSrc && (
            <img
              key={sauceSrc}
              src={sauceSrc}
              alt={`Sốt ${sauceKey || "custom"}`}
              draggable={false}
              className={`pointer-events-none absolute inset-[6.5%] h-[87%] w-[87%] object-contain opacity-95 ${
                compact ? "" : "animate-sauce-spread"
              }`}
            />
          )}

          {/* LAYER 3: REAL PHOTOGRAPHED CHEESE (drops down with bounce!) */}
          {cheeseSrc && (
            <img
              key={cheeseSrc}
              src={cheeseSrc}
              alt={`Phô mai ${cheeseKey || "custom"}`}
              draggable={false}
              className={`pointer-events-none absolute inset-[7%] h-[86%] w-[86%] object-contain opacity-95 drop-shadow-[0_1px_2px_rgba(60,35,10,0.25)] ${
                compact ? "" : "animate-cheese-drop"
              }`}
            />
          )}

          {/* LAYER 4: ALL SELECTED REAL PHOTOGRAPHED TOPPINGS (POP OUT & DROP DOWN STAGGERED!) */}
          {orderedToppings.map((ing) => {
            const profile = TOPPING_PROFILES[ing.visual_key] ?? {
              piecePct: 12.5,
              pieces: makeOrganicScatter(
                ing.id + ing.name,
                9,
                hashSeed(ing.name) % 90,
                false,
              ),
            }
            const src = getToppingLayerSrc(ing)

            return (
              <div
                key={ing.id}
                data-topping-layer={ing.visual_key}
                className="pointer-events-none absolute inset-0"
              >
                {profile.pieces.map((p, idx) => {
                  const pieceStyle: CSSProperties & {
                    "--piece-rot": string
                  } = {
                    left: `${p.x}%`,
                    top: `${p.y}%`,
                    width: `${profile.piecePct * p.scale}%`,
                    height: `${profile.piecePct * p.scale}%`,
                    "--piece-rot": `${p.rot}deg`,
                    animationDelay: compact ? "0ms" : `${idx * 36}ms`,
                    transform: compact
                      ? `translate(-50%, -50%) rotate(${p.rot}deg)`
                      : undefined,
                  }

                  return (
                    <img
                      key={idx}
                      src={src}
                      alt={ing.name}
                      draggable={false}
                      style={pieceStyle}
                      className={`absolute object-contain drop-shadow-[0_4px_5px_rgba(30,14,6,0.52)] ${
                        compact ? "" : "animate-topping-drop"
                      } ${!TOPPING_PROFILES[ing.visual_key] ? "rounded-full" : ""}`}
                    />
                  )
                })}
              </div>
            )
          })}
        </div>

        {/* Circular Oven Countdown Badge (matched to 00:35 & 00:47 of video) */}
        {activeBaking && !compact && (
          <div className="absolute top-5 left-5 z-30 flex size-20 flex-col items-center justify-center rounded-full border-2 border-[#E8922D] bg-[#FFFDF9]/95 text-center shadow-xl backdrop-blur">
            <span className="text-[9px] font-bold uppercase tracking-wider text-[#C83E2B]">
              In the oven
            </span>
            <span className="font-mono text-base font-extrabold text-[#2F1E16]">
              {bakeCountdown}
            </span>
          </div>
        )}

        {/* 3D Closing Pizza Box Lid Animation (matched to 00:37 & 00:48 of video!) */}
        {activeBoxing && !compact && (
          <div className="animate-box-close absolute inset-0 z-40 flex items-center justify-center bg-gradient-to-br from-[#F2C36B] via-[#E58A3C] to-[#C8432B] p-6 shadow-2xl">
            <div className="flex h-full w-full flex-col items-center justify-center rounded-md border-2 border-[#3B261D]/15 bg-[#FFFDF9] px-5 py-6 text-center shadow-lg">
              <p className="font-serif text-xl font-extrabold tracking-tight text-[#2F1E16]">
                Uno<span className="text-[#C83E2B]">Pizza</span>
              </p>
              <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#9A5B36]">
                The Pizza Atelier · 450°C
              </p>
              <div className="my-3 h-px w-20 bg-[#DFCBB2]" />
              <p className="font-serif text-sm font-bold text-[#3B261D]">
                {pizzaName}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#C83E2B]">
                {crustLabel} · Size {size}
              </p>
              {summaryLines.length > 0 && (
                <p className="mt-2 line-clamp-4 text-[11px] leading-relaxed text-[#6B4F3E]">
                  {summaryLines.join(" · ")}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function IngredientThumb({
  visualKey,
  imageUrl,
  name,
}: {
  visualKey: string
  colorHex?: string
  imageUrl?: string | null
  name: string
}) {
  const src = withAssetVersion(imageUrl || `/images/ingredients/${visualKey}.jpg`)

  return (
    <div className="size-14 overflow-hidden rounded-full border-2 border-[#E6D8C5] bg-[#FAF6F0] shadow-xs transition-transform duration-200 group-hover:scale-105">
      <img
        src={src}
        alt={name}
        loading="lazy"
        onError={(e) => {
          const img = e.currentTarget
          if (!img.dataset.fallback) {
            img.dataset.fallback = "1"
            img.src = "/images/hero-pizza.jpg"
          }
        }}
        className="h-full w-full object-cover"
      />
    </div>
  )
}
