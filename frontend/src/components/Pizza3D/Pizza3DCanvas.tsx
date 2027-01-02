import {
  Eye,
  Flame,
  Hand,
  Home,
  Layers,
  Move,
  MoveHorizontal,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { N8AOPostPass } from "n8ao"
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
} from "postprocessing"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PIZZA_SIZE_SPECS } from "@/lib/pizzaRecipes"

export type PizzaSize3D = "S" | "M" | "L"
export type PizzaCrust3D = "thin" | "thick" | "cheese" | "sausage"
export type PizzaSauce3D = "tomato" | "pesto" | "bbq" | "cream"
export type ToppingKey3D =
  | "extra_cheese"
  | "pepperoni"
  | "sausage"
  | "mushroom"
  | "bell_pepper"
  | "onion"
  | "shrimp"
  | "ham"
  | "pineapple"
  | "olive"
  | "basil"

export interface Pizza3DCanvasProps {
  productName: string
  category?: string | null
  fallbackImageUrl?: string | null
  /** Optional URL to a real Blender/Photogrammetry .glb model if provided by kitchen assets */
  customGlbUrl?: string | null
  size: PizzaSize3D
  crust: PizzaCrust3D
  sauceOverride?: PizzaSauce3D | null
  /** Up to 4 sauces (1=whole, 2=half&half, 3=thirds, 4=quarters) */
  sauces?: PizzaSauce3D[]
  toppings: ToppingKey3D[]
  bakingPulse?: number
  heightClass?: string
  /** When true (Live Builder), starts with 0 auto-inferred toppings & only renders explicitly selected sauces/toppings */
  blankCanvasMode?: boolean
}

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas")
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl")),
    )
  } catch {
    return false
  }
}

/** Infer recipe-accurate base sauce & toppings from product name/category. */
export function inferPizzaBaseFromProduct(
  name: string,
  category?: string | null,
): { sauce: PizzaSauce3D; baseToppings: ToppingKey3D[] } {
  const lower = name.toLowerCase()
  let sauce: PizzaSauce3D = "tomato"
  if (lower.includes("pesto")) sauce = "pesto"
  else if (
    lower.includes("bbq") ||
    lower.includes("teriyaki") ||
    lower.includes("tiêu đen")
  )
    sauce = "bbq"
  else if (
    lower.includes("kem") ||
    lower.includes("truffle") ||
    lower.includes("carbonara") ||
    lower.includes("4 loại phô mai") ||
    lower.includes("bơ tỏi")
  )
    sauce = "cream"

  const baseToppings: ToppingKey3D[] = ["basil"]
  if (lower.includes("hawaii") || lower.includes("dứa")) {
    baseToppings.push("ham", "pineapple")
  } else if (
    category === "PIZZA_SEAFOOD" ||
    lower.includes("hải sản") ||
    lower.includes("tôm")
  ) {
    baseToppings.push("shrimp", "onion", "bell_pepper")
  } else if (
    category === "PIZZA_SAUSAGE" ||
    lower.includes("pepperoni") ||
    lower.includes("xúc xích") ||
    lower.includes("diavola")
  ) {
    baseToppings.push("pepperoni")
  } else if (category === "PIZZA_BEEF" || lower.includes("bò")) {
    baseToppings.push("sausage", "onion", "bell_pepper")
  } else if (category === "PIZZA_CHICKEN" || lower.includes("gà")) {
    baseToppings.push("mushroom", "onion", "bell_pepper")
  } else if (
    category === "PIZZA_VEGGIE" ||
    lower.includes("rau củ") ||
    lower.includes("nấm")
  ) {
    baseToppings.push("mushroom", "bell_pepper", "olive", "onion")
  } else if (
    category === "PIZZA_CHEESE" ||
    lower.includes("phô mai") ||
    lower.includes("margherita")
  ) {
    baseToppings.push("extra_cheese")
  } else {
    baseToppings.push("pepperoni", "mushroom")
  }
  return { sauce, baseToppings }
}

/** Parse selected modifier names from DB into 3D visual parameters. */
export function parseModifiersTo3D(modifierNames: string[]): {
  size: PizzaSize3D
  crust: PizzaCrust3D
  extraToppings: ToppingKey3D[]
} {
  let size: PizzaSize3D = "M"
  let crust: PizzaCrust3D = "thin"
  const extraToppings: ToppingKey3D[] = []

  for (const raw of modifierNames) {
    const m = raw.toLowerCase()
    if (m.includes("size s") || m.includes("20cm")) size = "S"
    else if (
      m.includes("size l") ||
      m.includes("32cm") ||
      m.includes("12 inch")
    )
      size = "L"
    else if (
      m.includes("size m") ||
      m.includes("26cm") ||
      m.includes("9 inch")
    )
      size = "M"

    if (m.includes("viền xúc xích")) crust = "sausage"
    else if (m.includes("viền phô mai")) crust = "cheese"
    else if (m.includes("đế dày") || m.includes("truyền thống")) crust = "thick"
    else if (m.includes("đế mỏng")) crust = "thin"

    if (m.includes("phô mai") && !m.includes("viền"))
      extraToppings.push("extra_cheese")
    if (m.includes("pepperoni")) extraToppings.push("pepperoni")
    if (
      m.includes("xúc xích đức") ||
      (m.includes("xúc xích") &&
        !m.includes("pepperoni") &&
        !m.includes("viền"))
    )
      extraToppings.push("sausage")
    if (m.includes("nấm")) extraToppings.push("mushroom")
    if (m.includes("ớt chuông")) extraToppings.push("bell_pepper")
    if (m.includes("hành tây")) extraToppings.push("onion")
    if (m.includes("tôm")) extraToppings.push("shrimp")
    if (m.includes("thịt nguội") || m.includes("ham")) extraToppings.push("ham")
    if (m.includes("dứa") || m.includes("thơm")) extraToppings.push("pineapple")
    if (m.includes("ô liu")) extraToppings.push("olive")
  }

  return { size, crust, extraToppings }
}

function seededRandom(seed: number) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function createOrganicMicroMap(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "#a8a8a8"
  ctx.fillRect(0, 0, size, size)
  const rand = seededRandom(2026)
  // Fine organic pores, oil droplets & micro-grain to kill uniform plastic speculars
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 0.7 + rand() * 2.6
    const v = Math.round(95 + rand() * 140)
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.NoColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 3)
  return tex
}

function createSteamWispTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58)
  grad.addColorStop(0, "rgba(255, 248, 240, 0.34)")
  grad.addColorStop(0.5, "rgba(255, 244, 232, 0.14)")
  grad.addColorStop(1, "rgba(255, 244, 232, 0)")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createSoftShadowTexture(opacity = 0.65): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 124)
  grad.addColorStop(0, `rgba(10, 5, 2, ${opacity})`)
  grad.addColorStop(0.68, `rgba(10, 5, 2, ${opacity * 0.55})`)
  grad.addColorStop(1, "rgba(10, 5, 2, 0)")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(canvas)
}

function createDarkCounterFlourTexture(): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!

  // Deep espresso/charcoal wooden pizzeria counter (La Luminara dark studio)
  ctx.fillStyle = "#17100c"
  ctx.fillRect(0, 0, size, size)
  const rand = seededRandom(512)
  for (let y = 0; y < size; y += 2) {
    ctx.fillStyle =
      rand() > 0.5 ? "rgba(8, 4, 2, 0.42)" : "rgba(48, 30, 18, 0.22)"
    ctx.fillRect(0, y, size, 1 + rand() * 3)
  }

  // Subtle artisan semolina flour dust clouds & fine specks around the counter
  for (let i = 0; i < 18; i++) {
    const ang = rand() * Math.PI * 2
    const rad = size * (0.28 + rand() * 0.2)
    const x = size * 0.5 + Math.cos(ang) * rad
    const y = size * 0.5 + Math.sin(ang) * rad
    const r = 18 + rand() * 44
    const cloud = ctx.createRadialGradient(x, y, 0, x, y, r)
    cloud.addColorStop(0, "rgba(255, 248, 235, 0.14)")
    cloud.addColorStop(0.55, "rgba(255, 245, 228, 0.05)")
    cloud.addColorStop(1, "rgba(255, 245, 228, 0)")
    ctx.fillStyle = cloud
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  for (let i = 0; i < 650; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 0.5 + rand() * 1.4
    ctx.fillStyle = `rgba(255, 248, 236, ${0.08 + rand() * 0.26})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createWoodPeelTexture(): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "#54341e"
  ctx.fillRect(0, 0, size, size)
  const rand = seededRandom(777)
  for (let y = 0; y < size; y += 2) {
    ctx.fillStyle =
      rand() > 0.5 ? "rgba(26, 14, 7, 0.3)" : "rgba(122, 80, 48, 0.16)"
    ctx.fillRect(0, y, size, 1 + rand() * 3)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createBakedDoughTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.45,
    12,
    size * 0.5,
    size * 0.5,
    size * 0.65,
  )
  grad.addColorStop(0, "#e8c083")
  grad.addColorStop(0.55, "#d6a360")
  grad.addColorStop(1, "#b4783c")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  const rand = seededRandom(909)
  // Subtle semolina flour pores & artisan oven char blisters
  for (let i = 0; i < 420; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 0.8 + rand() * 2.4
    ctx.fillStyle =
      rand() > 0.6 ? "rgba(255, 240, 212, 0.2)" : "rgba(128, 72, 28, 0.16)"
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  for (let i = 0; i < 24; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 4 + rand() * 11
    const blister = ctx.createRadialGradient(x, y, 0, x, y, r)
    blister.addColorStop(0, "rgba(72, 34, 12, 0.48)")
    blister.addColorStop(0.6, "rgba(116, 62, 22, 0.2)")
    blister.addColorStop(1, "rgba(116, 62, 22, 0)")
    ctx.fillStyle = blister
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createSausageCasingTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!

  // Authentic plump smoked pork/German sausage casing (warm golden-tan pink-brown)
  const grad = ctx.createLinearGradient(0, 0, size, 0)
  grad.addColorStop(0, "#9e593c")
  grad.addColorStop(0.3, "#c47d5b")
  grad.addColorStop(0.55, "#d28c68")
  grad.addColorStop(0.8, "#b56c4b")
  grad.addColorStop(1, "#8c4a30")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  const rand = seededRandom(404)
  for (let i = 0; i < 800; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 0.6 + rand() * 1.8
    ctx.fillStyle =
      rand() > 0.7 ? "rgba(245, 206, 180, 0.18)" : "rgba(95, 42, 20, 0.16)"
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  return tex
}

function createSausageCrossSectionTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!

  const cx = size / 2
  const cy = size / 2
  const R = size * 0.49

  // Outer roasted casing ring
  const bgGrad = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R)
  bgGrad.addColorStop(0, "#d89d90")
  bgGrad.addColorStop(0.84, "#c98577")
  bgGrad.addColorStop(0.94, "#9e573e")
  bgGrad.addColorStop(1, "#7c3f29")
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, size, size)

  // Finely ground pork sausage meat grain + tiny creamy white fat marbling
  const rand = seededRandom(419)
  for (let i = 0; i < 950; i++) {
    const rad = Math.sqrt(rand()) * R * 0.88
    const ang = rand() * Math.PI * 2
    const x = cx + Math.cos(ang) * rad
    const y = cy + Math.sin(ang) * rad
    const r = 0.9 + rand() * 2.6
    const roll = rand()
    if (roll > 0.74) {
      ctx.fillStyle = "rgba(248, 224, 214, 0.55)" // tender pork fat speck
    } else if (roll > 0.35) {
      ctx.fillStyle = "rgba(186, 114, 102, 0.42)" // pinkish meat fiber
    } else {
      ctx.fillStyle = "rgba(148, 84, 74, 0.35)" // deeper meat grain
    }
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function getSliceSpec(sliceIdx: number, sliceCount: number) {
  const span = (Math.PI * 2) / sliceCount
  const start = sliceIdx * span
  const end = start + span
  const mid = start + span * 0.5
  // Tighter, realistic hand-lift separation (no giant black canyon!) with natural upward tilt
  const offset = new THREE.Vector3(Math.cos(mid) * 0.13, 0.27, Math.sin(mid) * 0.13)
  const euler = new THREE.Euler(-Math.sin(mid) * 0.155, 0, Math.cos(mid) * 0.155)
  return { start, end, span, mid, offset, euler }
}

/** Shared subtle hand-cut irregularity along a radial slice seam so both sides interlock organically. */
function organicCutAngleOffset(r: number, maxRadius: number): number {
  const rn = Math.min(1, r / Math.max(0.01, maxRadius))
  return (Math.sin(r * 7.2 + 0.6) * 0.011 + Math.cos(r * 14.5) * 0.005) * rn
}

/** Create realistic warm Subsurface-Scattering (SSS) melted mozzarella material. */
function createSSSCheeseMaterial(
  cheeseTex: THREE.Texture | null,
  microMap: THREE.Texture | null,
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    map: cheeseTex,
    color: "#fff1c9",
    roughness: 0.3,
    metalness: 0.0,
    clearcoat: 0.26,
    clearcoatRoughness: 0.32,
    ior: 1.45,
    sheen: 0.42,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color("#ffd070"),
    bumpMap: microMap,
    bumpScale: 0.012,
    side: THREE.DoubleSide,
  })
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      `
      // Subtle warm golden-amber Subsurface Scattering glow through thin stretched mozzarella
      vec3 sssDir = normalize(vec3(-0.6, 0.75, -0.5));
      float wrapDiff = max(0.0, dot(normalize(vNormal), sssDir) * 0.5 + 0.5);
      float rimView = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.2);
      gl_FragColor.rgb += vec3(0.24, 0.14, 0.03) * (wrapDiff * 0.45 + rimView * 0.65);
      #include <dithering_fragment>
      `,
    )
  }
  return mat
}

interface DynamicCheeseStrand {
  geometry: THREE.BufferGeometry
  basePt: THREE.Vector3
  liftedEndLocal: THREE.Vector3
  radius: number
  sag: number
  pinchMin: number
  phase: number
  radialSegs: number
  tubularSegs: number
}

interface DynamicCheeseWebRig {
  group: THREE.Group
  strands: DynamicCheeseStrand[]
  update: (progress: number) => void
}

/** Build an organic, multi-scale dynamic mozzarella cheese-pull web (curtains + varied filaments) that stretches smoothly with lift progress (0..1). */
function buildDynamicCheeseWebRig(
  sliceSpec: ReturnType<typeof getSliceSpec>,
  baseCheeseAnchorY: number,
  mat: THREE.Material,
): DynamicCheeseWebRig {
  const group = new THREE.Group()
  const strands: DynamicCheeseStrand[] = []
  const rand = seededRandom(Math.round(sliceSpec.start * 1000) + 913)
  const maxRadius = 1.94
  const edgeAngles = [sliceSpec.start, sliceSpec.end]

  for (let eIdx = 0; eIdx < edgeAngles.length; eIdx++) {
    const edgeAng = edgeAngles[eIdx]
    const tangentSign = eIdx === 0 ? 1 : -1
    // 9 organic varied filaments + melted cheese bridges per edge (non-uniform spacing, zero identical hooks!)
    const strandCount = 9
    for (let s = 0; s < strandCount; s++) {
      const frac = (s + 0.25 + rand() * 0.55) / strandCount
      const rBase = 0.26 + frac * 1.34
      const rTop = Math.min(1.64, Math.max(0.22, rBase + (rand() - 0.5) * 0.14))
      const waveBase = organicCutAngleOffset(rBase, maxRadius)
      const waveTop = organicCutAngleOffset(rTop, maxRadius)
      // Anchor slightly INSIDE each cut face so strands emerge naturally from melted cheese, never floating in air
      const angBase = edgeAng + waveBase - tangentSign * (0.012 + rand() * 0.012)
      const angTop = edgeAng + waveTop + tangentSign * (0.012 + rand() * 0.012)

      const basePt = new THREE.Vector3(
        Math.cos(angBase) * rBase,
        baseCheeseAnchorY - 0.008 + (rand() - 0.5) * 0.012,
        Math.sin(angBase) * rBase,
      )
      const liftedEndLocal = new THREE.Vector3(
        Math.cos(angTop) * rTop,
        baseCheeseAnchorY - 0.004 + (rand() - 0.5) * 0.012,
        Math.sin(angTop) * rTop,
      )

      const isThickBridge = s % 3 === 1
      const radius = isThickBridge
        ? 0.019 + rand() * 0.012
        : 0.0065 + rand() * 0.0085
      const sag = 0.025 + rand() * 0.055
      const pinchMin = isThickBridge ? 0.34 : 0.22
      const tubularSegs = 14
      const radialSegs = 7

      // Pre-allocate vertex buffer for zero-GC 60fps dynamic stretching
      const vertCount = (tubularSegs + 1) * (radialSegs + 1)
      const positions = new Float32Array(vertCount * 3)
      const normals = new Float32Array(vertCount * 3)
      const uvs = new Float32Array(vertCount * 2)
      const indices: number[] = []
      const ringStride = radialSegs + 1
      for (let i = 0; i <= tubularSegs; i++) {
        for (let j = 0; j <= radialSegs; j++) {
          const idx = i * ringStride + j
          uvs[idx * 2] = j / radialSegs
          uvs[idx * 2 + 1] = i / tubularSegs
        }
      }
      for (let i = 0; i < tubularSegs; i++) {
        for (let j = 0; j < radialSegs; j++) {
          const a = i * ringStride + j
          const b = a + 1
          const c = (i + 1) * ringStride + j
          const d = c + 1
          indices.push(a, c, b, b, c, d)
        }
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3))
      geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3))
      geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2))
      geo.setIndex(indices)

      const mesh = new THREE.Mesh(geo, mat)
      mesh.castShadow = true
      mesh.receiveShadow = true
      group.add(mesh)

      strands.push({
        geometry: geo,
        basePt,
        liftedEndLocal,
        radius,
        sag,
        pinchMin,
        phase: rand() * Math.PI * 2,
        radialSegs,
        tubularSegs,
      })
    }
  }

  const tmpEuler = new THREE.Euler()
  const tmpTop = new THREE.Vector3()
  const tmpAxis = new THREE.Vector3()
  const tmpPrev = new THREE.Vector3()
  const tmpTan = new THREE.Vector3()
  const tmpUp = new THREE.Vector3(0, 1, 0)
  const tmpSide = new THREE.Vector3()
  const tmpBinorm = new THREE.Vector3()

  const update = (rawProgress: number) => {
    const p = Math.max(0.02, rawProgress)
    tmpEuler.set(
      sliceSpec.euler.x * p,
      sliceSpec.euler.y * p,
      sliceSpec.euler.z * p,
    )
    const offX = sliceSpec.offset.x * p
    const offY = sliceSpec.offset.y * p
    const offZ = sliceSpec.offset.z * p

    for (const st of strands) {
      tmpTop.copy(st.liftedEndLocal).applyEuler(tmpEuler)
      tmpTop.x += offX
      tmpTop.y += offY
      tmpTop.z += offZ

      const posAttr = st.geometry.attributes.position as THREE.BufferAttribute
      const posArr = posAttr.array as Float32Array
      const sagAmp = st.sag * p
      const ringStride = st.radialSegs + 1

      for (let i = 0; i <= st.tubularSegs; i++) {
        const t = i / st.tubularSegs
        // Catenary sag + subtle organic wobble
        const sagY = -Math.sin(t * Math.PI) * sagAmp
        const wob = Math.sin(t * Math.PI * 2 + st.phase) * 0.004 * Math.sin(t * Math.PI)
        tmpAxis.set(
          THREE.MathUtils.lerp(st.basePt.x, tmpTop.x, t) + wob,
          THREE.MathUtils.lerp(st.basePt.y, tmpTop.y, t) + sagY,
          THREE.MathUtils.lerp(st.basePt.z, tmpTop.z, t) - wob,
        )
        if (i === 0) {
          tmpTan.subVectors(tmpTop, st.basePt).normalize()
        } else {
          tmpTan.subVectors(tmpAxis, tmpPrev).normalize()
        }
        tmpPrev.copy(tmpAxis)

        tmpSide.crossVectors(tmpTan, tmpUp)
        if (tmpSide.lengthSq() < 0.0001) {
          tmpSide.set(1, 0, 0)
        } else {
          tmpSide.normalize()
        }
        tmpBinorm.crossVectors(tmpSide, tmpTan).normalize()

        // Natural hourglass necking: flared melted foot at both crust ends, thin gooey waist in the middle
        const u = (t - 0.5) * 2 // -1..1
        const flare = st.pinchMin + (u * u) ** 1.35 * (1.35 - st.pinchMin)
        // Slightly flatten cross-section vertically like real melted cheese ribbons
        const rx = st.radius * flare * (1.15 - p * 0.2)
        const ry = st.radius * flare * 0.72

        for (let j = 0; j <= st.radialSegs; j++) {
          const phi = (j / st.radialSegs) * Math.PI * 2
          const c = Math.cos(phi)
          const s = Math.sin(phi)
          const vIdx = (i * ringStride + j) * 3
          posArr[vIdx] = tmpAxis.x + tmpSide.x * (c * rx) + tmpBinorm.x * (s * ry)
          posArr[vIdx + 1] = tmpAxis.y + tmpSide.y * (c * rx) + tmpBinorm.y * (s * ry)
          posArr[vIdx + 2] = tmpAxis.z + tmpSide.z * (c * rx) + tmpBinorm.z * (s * ry)
        }
      }
      posAttr.needsUpdate = true
      st.geometry.computeVertexNormals()
    }
  }

  update(0.05)
  return { group, strands, update }
}

function resolveToppingTransform(
  spotX: number,
  spotZ: number,
  flatY: number,
  liftedSliceIndex: number | null,
  sliceCount: number,
): {
  x: number
  y: number
  z: number
  onLiftedSlice: boolean
  liftEuler: THREE.Euler
} {
  if (liftedSliceIndex === null) {
    return {
      x: spotX,
      y: flatY,
      z: spotZ,
      onLiftedSlice: false,
      liftEuler: new THREE.Euler(0, 0, 0),
    }
  }
  const spec = getSliceSpec(liftedSliceIndex, sliceCount)
  const ang = ((Math.atan2(spotZ, spotX) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
  if (ang >= spec.start && ang < spec.end) {
    const v = new THREE.Vector3(spotX, flatY, spotZ)
      .applyEuler(spec.euler)
      .add(spec.offset)
    return {
      x: v.x,
      y: v.y,
      z: v.z,
      onLiftedSlice: true,
      liftEuler: spec.euler,
    }
  }
  return {
    x: spotX,
    y: flatY,
    z: spotZ,
    onLiftedSlice: false,
    liftEuler: new THREE.Euler(0, 0, 0),
  }
}

function getToppingLayerTier(key: ToppingKey3D): {
  tier: "cheese" | "meat" | "veggie" | "herb"
  yOffset: number
} {
  if (key === "extra_cheese") return { tier: "cheese", yOffset: 0.018 }
  if (key === "pepperoni" || key === "sausage" || key === "ham" || key === "shrimp") {
    return { tier: "meat", yOffset: 0.042 }
  }
  if (key === "basil") return { tier: "herb", yOffset: 0.096 }
  return { tier: "veggie", yOffset: 0.072 }
}

function createBrushedSauceTexture(sauce: PizzaSauce3D): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const cx = size / 2
  const cy = size / 2
  const R = size * 0.48

  ctx.clearRect(0, 0, size, size)

  const palettes: Record<
    PizzaSauce3D,
    {
      inner: string
      mid: string
      outer: string
      edge: string
      swirl: string
      fleck1: string
      fleck2: string
      highlight: string
    }
  > = {
    tomato: {
      inner: "rgba(196, 30, 16, 0.96)",
      mid: "rgba(176, 22, 12, 0.94)",
      outer: "rgba(148, 18, 10, 0.78)",
      edge: "rgba(135, 16, 8, 0)",
      swirl: "rgba(228, 56, 28, 0.55)",
      fleck1: "rgba(246, 98, 56, 0.58)",
      fleck2: "rgba(38, 84, 24, 0.75)",
      highlight: "rgba(255, 190, 150, 0.25)",
    },
    pesto: {
      inner: "rgba(36, 108, 24, 0.96)",
      mid: "rgba(28, 88, 18, 0.94)",
      outer: "rgba(22, 72, 14, 0.78)",
      edge: "rgba(18, 58, 10, 0)",
      swirl: "rgba(74, 156, 42, 0.58)",
      fleck1: "rgba(116, 184, 62, 0.62)",
      fleck2: "rgba(242, 224, 166, 0.65)",
      highlight: "rgba(190, 236, 124, 0.28)",
    },
    bbq: {
      inner: "rgba(106, 34, 12, 0.96)",
      mid: "rgba(82, 24, 8, 0.94)",
      outer: "rgba(58, 16, 6, 0.80)",
      edge: "rgba(44, 12, 4, 0)",
      swirl: "rgba(164, 64, 22, 0.60)",
      fleck1: "rgba(208, 98, 36, 0.52)",
      fleck2: "rgba(32, 14, 8, 0.72)",
      highlight: "rgba(255, 180, 110, 0.28)",
    },
    cream: {
      inner: "rgba(250, 238, 208, 0.96)",
      mid: "rgba(240, 222, 184, 0.94)",
      outer: "rgba(226, 204, 160, 0.78)",
      edge: "rgba(218, 194, 148, 0)",
      swirl: "rgba(255, 250, 236, 0.65)",
      fleck1: "rgba(224, 190, 116, 0.45)",
      fleck2: "rgba(42, 34, 28, 0.76)",
      highlight: "rgba(255, 255, 245, 0.35)",
    },
  }
  const pal = palettes[sauce]

  const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, R)
  grad.addColorStop(0, pal.inner)
  grad.addColorStop(0.68, pal.mid)
  grad.addColorStop(0.88, pal.outer)
  grad.addColorStop(1, pal.edge)
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, Math.PI * 2)
  ctx.fill()

  // Rich spiral ladle swirl strokes
  const rand = seededRandom(sauce.charCodeAt(0) * 131 + 37)
  ctx.lineCap = "round"
  for (let i = 0; i < 42; i++) {
    const r = 18 + (i / 42) * (R * 0.84)
    const a0 = rand() * Math.PI * 2
    const a1 = a0 + 0.9 + rand() * 1.9
    ctx.strokeStyle = i % 3 === 0 ? pal.highlight : i % 2 === 0 ? pal.swirl : pal.mid
    ctx.lineWidth = 5 + rand() * 11
    ctx.beginPath()
    ctx.arc(cx, cy, r, a0, a1)
    ctx.stroke()
  }

  // Appetizing pulp chunks, herbs, pine nuts, truffle & spice flecks
  for (let i = 0; i < 340; i++) {
    const rad = Math.sqrt(rand()) * R * 0.86
    const ang = rand() * Math.PI * 2
    const x = cx + Math.cos(ang) * rad
    const y = cy + Math.sin(ang) * rad
    const fr = 1.2 + rand() * 3.4
    ctx.fillStyle = rand() > 0.45 ? pal.fleck2 : pal.fleck1
    ctx.beginPath()
    ctx.arc(x, y, fr, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Subtract angular interval [cutStart, cutEnd] from [zStart, zEnd] (all in [0, 2π]). */
function subtractAngularInterval(
  zStart: number,
  zEnd: number,
  cutStart: number,
  cutEnd: number,
): Array<[number, number]> {
  const eps = 0.004
  if (cutEnd <= zStart + eps || cutStart >= zEnd - eps) {
    return [[zStart, zEnd]]
  }
  const out: Array<[number, number]> = []
  if (cutStart > zStart + eps) out.push([zStart, Math.min(zEnd, cutStart)])
  if (cutEnd < zEnd - eps) out.push([Math.max(zStart, cutEnd), zEnd])
  return out
}

/** Build an appetizing chef squeeze-bottle spiral sauce drizzle ribbon resting ON TOP of toppings (supports 1-4 sauces!). */
function buildSauceDrizzleGroup(
  sauces: PizzaSauce3D[],
  yTop: number,
  sliceSpec: ReturnType<typeof getSliceSpec> | null,
  forLiftedSlice: boolean,
  microMap?: THREE.Texture,
): THREE.Group {
  const grp = new THREE.Group()
  const activeList: PizzaSauce3D[] = sauces.length > 0 ? sauces : ["tomato"]
  const drizzleColors: Record<PizzaSauce3D, string> = {
    tomato: "#b82414",
    pesto: "#2a6e1e",
    bbq: "#5a1d0b",
    cream: "#f2e4c2",
  }
  const mats: Partial<Record<PizzaSauce3D, THREE.MeshPhysicalMaterial>> = {}
  const getMat = (s: PizzaSauce3D) => {
    if (!mats[s]) {
      mats[s] = new THREE.MeshPhysicalMaterial({
        color: drizzleColors[s],
        roughness: 0.34,
        metalness: 0.0,
        clearcoat: 0.24,
        clearcoatRoughness: 0.38,
        bumpMap: microMap ?? null,
        bumpScale: 0.012,
      })
    }
    return mats[s]!
  }

  // Organic variable-thickness chef squeeze-bottle drizzle (pinches & pools naturally, split cleanly per sauce zone!)
  const totalSteps = 144
  const turns = 2.85
  let currentPts: THREE.Vector3[] = []
  let currentSauce: PizzaSauce3D = activeList[0]

  const flushSegment = () => {
    if (currentPts.length < 3) {
      currentPts = []
      return
    }
    const curve = new THREE.CatmullRomCurve3(currentPts)
    const segs = Math.max(8, currentPts.length * 2)
    const tubeGeo = new THREE.TubeGeometry(curve, segs, 0.019, 8, false)
    const pos = tubeGeo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i)
      const vy = pos.getY(i)
      const vz = pos.getZ(i)
      const ringIdx = Math.floor(i / 9)
      const t = ringIdx / Math.max(1, segs)
      const axis = curve.getPointAt(Math.min(1, Math.max(0, t)))
      const endTaper = Math.min(1, Math.sin(t * Math.PI) * 3.2)
      const pulse = (0.72 + 0.38 * Math.sin(t * 22 + 1.1)) * endTaper
      pos.setXYZ(
        i,
        axis.x + (vx - axis.x) * pulse,
        axis.y + (vy - axis.y) * pulse * 0.48,
        axis.z + (vz - axis.z) * pulse,
      )
    }
    tubeGeo.computeVertexNormals()
    const mesh = new THREE.Mesh(tubeGeo, getMat(currentSauce))
    mesh.position.y = yTop
    mesh.castShadow = true
    mesh.receiveShadow = true
    grp.add(mesh)
    currentPts = []
  }

  for (let i = 0; i <= totalSteps; i++) {
    const t = i / totalSteps
    const ang = t * Math.PI * 2 * turns
    const normAng = ((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
    const onLifted =
      sliceSpec !== null &&
      normAng >= sliceSpec.start &&
      normAng < sliceSpec.end
    const include = forLiftedSlice ? onLifted : !onLifted
    const zoneIdx =
      Math.floor((normAng / (Math.PI * 2)) * activeList.length) %
      activeList.length
    const zoneSauce = activeList[zoneIdx]

    if (include) {
      if (currentPts.length > 0 && zoneSauce !== currentSauce) {
        flushSegment()
      }
      currentSauce = zoneSauce
      const r = 0.16 + t * 1.14 + Math.sin(t * 24) * 0.04
      const waveY = Math.sin(t * 32) * 0.006
      currentPts.push(new THREE.Vector3(Math.cos(ang) * r, waveY, Math.sin(ang) * r))
    } else {
      flushSegment()
    }
  }
  flushSegment()
  return grp
}

/** Build a sculpted slightly-domed 3D sauce disc sector matching either main pizza or lifted slice. */
function buildSauceSectorGeometry(
  thetaStart: number,
  thetaLength: number,
  radius = 1.48,
): THREE.BufferGeometry {
  const segs = Math.max(12, Math.round(64 * (thetaLength / (Math.PI * 2))))
  const rings = 10
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let rIdx = 0; rIdx <= rings; rIdx++) {
    const t = rIdx / rings
    const r = t * radius
    for (let aIdx = 0; aIdx <= segs; aIdx++) {
      const theta = thetaStart + (aIdx / segs) * thetaLength
      const cosT = Math.cos(theta)
      const sinT = Math.sin(theta)
      const ripple = Math.sin(t * 14 + theta * 3) * 0.004 * (1 - t * 0.5)
      const y = 0.018 * (1 - t * t * 0.65) + ripple
      positions.push(cosT * r, y, sinT * r)
      uvs.push(0.5 + cosT * t * 0.48, 0.5 - sinT * t * 0.48)
    }
  }
  const stride = segs + 1
  for (let rIdx = 0; rIdx < rings; rIdx++) {
    for (let aIdx = 0; aIdx < segs; aIdx++) {
      const a = rIdx * stride + aIdx
      const b = a + 1
      const c = (rIdx + 1) * stride + aIdx
      const d = c + 1
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/**
 * Build a true full-length curved stuffed sausage/cheese arc inside a pizza crust sector,
 * complete with cleanly oriented circular cross-section caps at BOTH cut ends!
 */
function buildStuffedCrustCoreGroup(
  thetaStart: number,
  thetaEnd: number,
  arcRadius: number,
  tubeRadius: number,
  yCenter: number,
  casingMat: THREE.Material,
  cutFaceMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group()
  const pts: THREE.Vector3[] = []
  const segs = 20
  for (let i = 0; i <= segs; i++) {
    const t = i / segs
    const a = thetaStart + t * (thetaEnd - thetaStart)
    pts.push(new THREE.Vector3(Math.cos(a) * arcRadius, yCenter, Math.sin(a) * arcRadius))
  }
  const curve = new THREE.CatmullRomCurve3(pts)
  const tubeGeo = new THREE.TubeGeometry(curve, segs, tubeRadius, 20, false)
  const tubeMesh = new THREE.Mesh(tubeGeo, casingMat)
  tubeMesh.castShadow = true
  tubeMesh.receiveShadow = true
  group.add(tubeMesh)

  // Clean circular meat/cheese cross-section end caps at BOTH ends (visible from any rotation!)
  const capGeo = new THREE.CircleGeometry(tubeRadius * 0.99, 24)
  const addEndCap = (theta: number, faceOutwardSign: 1 | -1) => {
    const cap = new THREE.Mesh(capGeo, cutFaceMat)
    cap.position.set(Math.cos(theta) * arcRadius, yCenter, Math.sin(theta) * arcRadius)
    // Tangent along increasing theta is (-sin θ, 0, +cos θ)
    const tx = -Math.sin(theta) * faceOutwardSign
    const tz = Math.cos(theta) * faceOutwardSign
    cap.lookAt(cap.position.x + tx, cap.position.y, cap.position.z + tz)
    group.add(cap)
  }
  addEndCap(thetaStart, -1)
  addEndCap(thetaEnd, 1)

  return group
}

function createMeltedCheeseTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    10,
    size * 0.5,
    size * 0.5,
    size * 0.7,
  )
  grad.addColorStop(0, "#fff2c6")
  grad.addColorStop(0.6, "#f5d47a")
  grad.addColorStop(1, "#e3b24b")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  const rand = seededRandom(808)
  // Oven-bubbled golden-brown Maillard cheese spots
  for (let i = 0; i < 42; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 6 + rand() * 16
    const spot = ctx.createRadialGradient(x, y, 0, x, y, r)
    spot.addColorStop(0, "rgba(182, 102, 24, 0.42)")
    spot.addColorStop(0.6, "rgba(218, 148, 48, 0.18)")
    spot.addColorStop(1, "rgba(218, 148, 48, 0)")
    ctx.fillStyle = spot
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Build a TRUE WATERTIGHT, CLOSED 3D SCULPTED PIZZA SHELL.
 * - Top surface (0..R) uses organic height profile (puffy irregular cornicione + center melt)
 * - Outer sidewall wraps smoothly around the puffed cornicione rim down to y=0
 *   with continuous UV mapping into the baked crust rim (ZERO separate cylinder seam!)
 * - Flat baked underside closes the mesh cleanly.
 */
function buildWatertightPizzaGeometry(
  crust: PizzaCrust3D,
  heightData: Uint8ClampedArray | null,
  heightSize: number,
  thetaStart = 0,
  thetaLength = Math.PI * 2,
): THREE.BufferGeometry {
  const isFullCircle = thetaLength >= Math.PI * 2 - 0.001
  const angularSegs = isFullCircle
    ? 96
    : Math.max(16, Math.round(96 * (thetaLength / (Math.PI * 2))))
  const topRings = 30
  const sideRings = 10
  const maxRadius = 1.94

  const centerH = crust === "thin" ? 0.08 : 0.22
  const rimH =
    crust === "thin" ? 0.17 : crust === "thick" ? 0.50 : 0.56
  const rimPeakT = crust === "thin" ? 0.92 : crust === "thick" ? 0.85 : 0.86
  const rimSpread = crust === "thin" ? 0.08 : crust === "thick" ? 0.16 : 0.15

  const sampleHeightMap = (u: number, v: number): number => {
    if (!heightData || heightSize <= 0) return 0.5
    const px = Math.max(0, Math.min(heightSize - 1, Math.floor(u * (heightSize - 1))))
    const py = Math.max(
      0,
      Math.min(heightSize - 1, Math.floor((1 - v) * (heightSize - 1))),
    )
    return heightData[(py * heightSize + px) * 4] / 255.0
  }

  // Keep pizza beautifully round like Screenshot 1, with only tiny subtle organic crust variation
  const radiusAtAngle = (theta: number): number => {
    const bump =
      Math.sin(theta * 5 + 0.4) * 0.006 +
      Math.cos(theta * 9 + 1.7) * 0.004
    return maxRadius * (1 + bump)
  }

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  // Total profile rings from center (0) -> top outer rim (topRings) -> curved underside edge (topRings + sideRings) -> bottom center
  const totalRings = topRings + sideRings + 1
  const rimEdgeY = new Float32Array(angularSegs + 1)

  for (let rIdx = 0; rIdx <= totalRings; rIdx++) {
    for (let aIdx = 0; aIdx <= angularSegs; aIdx++) {
      let theta = thetaStart + (aIdx / angularSegs) * thetaLength
      const isCutEdge = !isFullCircle && (aIdx === 0 || aIdx === angularSegs)
      const approxR =
        rIdx <= topRings ? (rIdx / topRings) * maxRadius : maxRadius
      if (isCutEdge) {
        theta += organicCutAngleOffset(approxR, maxRadius)
      }
      const cosT = Math.cos(theta)
      const sinT = Math.sin(theta)
      const outerR = radiusAtAngle(theta)

      let radius = 0
      let y = 0
      let uvR = 0

      if (rIdx <= topRings) {
        // Top surface from center (t=0) to outer crest of cornicione (t=1)
        const t = rIdx / topRings
        radius = t * outerR
        uvR = t * 0.414 // Strictly inside the baked golden crust rim (zero black border bleed)

        const u = 0.5 + cosT * uvR
        const v = 0.5 - sinT * uvR
        const hMap = sampleHeightMap(u, v)

        // Distinct cornicione puff profile per crust type (narrow crisp thin vs wide pillowy thick/stuffed)
        const rimBell = Math.exp(-(((t - rimPeakT) / rimSpread) ** 2))
        const blisterAmp = crust === "thin" ? 0.008 : 0.028
        const organicBlister =
          (Math.sin(theta * 7 + t * 8) * blisterAmp +
            Math.cos(theta * 13) * (blisterAmp * 0.65)) *
          rimBell
        y =
          centerH * (1 - rimBell * 0.35) +
          rimBell * (rimH - centerH) * (0.72 + hMap * 0.42) +
          (1 - rimBell) * hMap * 0.045 +
          organicBlister
        // Soft natural bevel roll-off along the cut seam so it never looks razor-sharp!
        if (isCutEdge && t > 0.05) {
          y = Math.max(0.02, y - 0.014 * (0.6 + 0.4 * rimBell))
        }
        if (rIdx === topRings) {
          rimEdgeY[aIdx] = y
        }
      } else if (rIdx < totalRings) {
        // Rounded outer cornicione sidewall curving smoothly from exact rimEdgeY down to y=0 (zero flap!)
        const s = (rIdx - topRings) / sideRings // 0..1
        const phi = s * Math.PI * 0.85
        const lipBulge = Math.sin(phi) * (rimH * 0.14)
        const tuck = s > 0.65 ? ((s - 0.65) / 0.35) * 0.08 : 0
        radius = outerR + lipBulge - tuck
        y = Math.max(0, rimEdgeY[aIdx] * Math.cos(s * Math.PI * 0.5))
        // Keep UV sampled cleanly inside the baked golden crust rim (0.375..0.405)
        uvR = 0.405 - s * 0.03
      } else {
        // Bottom center cap (y = 0)
        radius = 0
        y = 0
        uvR = 0.39
      }

      positions.push(cosT * radius, y, sinT * radius)
      uvs.push(0.5 + cosT * uvR, 0.5 - sinT * uvR)
    }
  }

  const stride = angularSegs + 1
  for (let rIdx = 0; rIdx < totalRings; rIdx++) {
    for (let aIdx = 0; aIdx < angularSegs; aIdx++) {
      const a = rIdx * stride + aIdx
      const b = a + 1
      const c = (rIdx + 1) * stride + aIdx
      const d = c + 1
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }

  const mainShellIndexCount = indices.length

  // Close both radial cut faces with OUTWARD-facing normals and bread-crumb UVs (material group 1)
  if (!isFullCircle) {
    const addRadialCutCap = (edgeAIdx: number, outwardPositive: boolean) => {
      const baseVertex = positions.length / 3
      // Follow top surface (0..topRings) + outer rounded lip monotonically down to y=0
      const lipSteps = 4
      const totalPts = topRings + 1 + lipSteps
      const edgePoints: Array<{ x: number; y: number; z: number; r: number }> = []
      for (let rIdx = 0; rIdx <= topRings; rIdx++) {
        const srcIdx = (rIdx * stride + edgeAIdx) * 3
        const px = positions[srcIdx]
        const py = positions[srcIdx + 1]
        const pz = positions[srcIdx + 2]
        edgePoints.push({ x: px, y: py, z: pz, r: Math.hypot(px, pz) })
      }
      for (let k = 1; k <= lipSteps; k++) {
        const sIdx = topRings + Math.round((k / lipSteps) * (sideRings - 1))
        const srcIdx = (sIdx * stride + edgeAIdx) * 3
        const px = positions[srcIdx]
        const py = positions[srcIdx + 1]
        const pz = positions[srcIdx + 2]
        edgePoints.push({ x: px, y: py, z: pz, r: Math.hypot(px, pz) })
      }

      for (let i = 0; i < totalPts; i++) {
        const pt = edgePoints[i]
        const uCoord = (pt.r / maxRadius) * 2.2
        positions.push(pt.x, pt.y, pt.z)
        uvs.push(uCoord, Math.min(1, pt.y / 0.55))
        positions.push(pt.x, 0, pt.z)
        uvs.push(uCoord, 0)
      }
      for (let i = 0; i < totalPts - 1; i++) {
        const t0 = baseVertex + i * 2
        const b0 = t0 + 1
        const t1 = t0 + 2
        const b1 = t0 + 3
        // At aIdx=0 (thetaStart), outward normal is (+sin θ, 0, -cos θ) -> (t0, t1, b0)
        // At aIdx=angularSegs (thetaEnd), outward normal is (-sin θ, 0, +cos θ) -> (t0, b0, t1)
        if (outwardPositive) {
          indices.push(t0, t1, b0)
          indices.push(t1, b1, b0)
        } else {
          indices.push(t0, b0, t1)
          indices.push(t1, b0, b1)
        }
      }
    }
    addRadialCutCap(0, true)
    addRadialCutCap(angularSegs, false)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.addGroup(0, mainShellIndexCount, 0)
  if (indices.length > mainShellIndexCount) {
    geo.addGroup(mainShellIndexCount, indices.length - mainShellIndexCount, 1)
  }
  geo.computeVertexNormals()
  return geo
}

/** Create curved 3D topping geometry with real thickness & organic profile. */
function createCurvedToppingGeometry(
  size: number,
  style: "cup" | "dome" | "wave" | "ring" | "chunk",
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(size, size, 10, 10)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const half = size * 0.5
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const r = Math.min(1, Math.sqrt(x * x + z * z) / half)
    let y = 0
    if (style === "cup") {
      y = r * r * 0.052
    } else if (style === "dome") {
      y = Math.cos(r * Math.PI * 0.5) * 0.045
    } else if (style === "chunk") {
      y = Math.cos(r * Math.PI * 0.45) * 0.068
    } else if (style === "wave") {
      y = Math.sin((x / half) * Math.PI * 0.7) * 0.025 + (1 - r) * 0.022
    } else {
      y = Math.sin(r * Math.PI) * 0.022
    }
    pos.setY(i, y)
  }
  geo.computeVertexNormals()
  return geo
}

interface ToppingConfig {
  file?: string
  fallbackColor?: string
  baseCountM: number
  baseSize: number
  minSpacing: number
  style: "cup" | "dome" | "wave" | "ring" | "chunk"
  thickness: number
  roughness: number
  clearcoat: number
  yOffset: number
}

const TOPPING_CONFIGS: Record<Exclude<ToppingKey3D, "extra_cheese">, ToppingConfig> = {
  pepperoni: {
    file: "pepperoni",
    baseCountM: 12,
    baseSize: 0.62,
    minSpacing: 0.52,
    style: "cup",
    thickness: 0.024,
    roughness: 0.32,
    clearcoat: 0.52,
    yOffset: 0.008,
  },
  sausage: {
    file: "sausage",
    baseCountM: 10,
    baseSize: 0.54,
    minSpacing: 0.46,
    style: "dome",
    thickness: 0.04,
    roughness: 0.46,
    clearcoat: 0.22,
    yOffset: 0.012,
  },
  mushroom: {
    file: "mushroom",
    baseCountM: 9,
    baseSize: 0.54,
    minSpacing: 0.45,
    style: "dome",
    thickness: 0.034,
    roughness: 0.72,
    clearcoat: 0.08,
    yOffset: 0.012,
  },
  bell_pepper: {
    file: "bell_pepper",
    baseCountM: 10,
    baseSize: 0.62,
    minSpacing: 0.44,
    style: "ring",
    thickness: 0.03,
    roughness: 0.28,
    clearcoat: 0.48,
    yOffset: 0.022,
  },
  olive: {
    file: "olive",
    baseCountM: 10,
    baseSize: 0.32,
    minSpacing: 0.36,
    style: "ring",
    thickness: 0.028,
    roughness: 0.24,
    clearcoat: 0.58,
    yOffset: 0.02,
  },
  onion: {
    file: "onion",
    baseCountM: 8,
    baseSize: 0.5,
    minSpacing: 0.44,
    style: "ring",
    thickness: 0.02,
    roughness: 0.36,
    clearcoat: 0.3,
    yOffset: 0.022,
  },
  shrimp: {
    file: "shrimp",
    baseCountM: 8,
    baseSize: 0.62,
    minSpacing: 0.52,
    style: "dome",
    thickness: 0.046,
    roughness: 0.3,
    clearcoat: 0.46,
    yOffset: 0.016,
  },
  ham: {
    file: "ham",
    baseCountM: 10,
    baseSize: 0.56,
    minSpacing: 0.46,
    style: "dome",
    thickness: 0.022,
    roughness: 0.52,
    clearcoat: 0.22,
    yOffset: 0.014,
  },
  pineapple: {
    file: "pineapple",
    baseCountM: 10,
    baseSize: 0.44,
    minSpacing: 0.42,
    style: "chunk",
    thickness: 0.044,
    roughness: 0.28,
    clearcoat: 0.56,
    yOffset: 0.018,
  },
  basil: {
    file: "basil",
    baseCountM: 6,
    baseSize: 0.48,
    minSpacing: 0.48,
    style: "wave",
    thickness: 0.01,
    roughness: 0.52,
    clearcoat: 0.14,
    yOffset: 0.036,
  },
}

export function Pizza3DCanvas({
  productName,
  category,
  fallbackImageUrl,
  customGlbUrl = null,
  size,
  crust,
  sauceOverride = null,
  sauces,
  toppings,
  bakingPulse = 0,
  heightClass = "h-[400px] sm:h-[500px]",
  blankCanvasMode = false,
}: Pizza3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [webglSupported] = useState(() => isWebGLAvailable())
  const [isReady, setIsReady] = useState(false)
  const [autoRotate, setAutoRotate] = useState(true)
  const [blenderPackReady, setBlenderPackReady] = useState(0)
  const [liftedSliceIndex, setLiftedSliceIndex] = useState<number | null>(null)
  const [dragToppingMode, setDragToppingMode] = useState(false)
  const [cameraPreset, setCameraPreset] = useState<
    "hero" | "top" | "side" | "crust"
  >("top")

  const sceneRefs = useRef<{
    camera?: THREE.PerspectiveCamera
    controls?: OrbitControls
    pizzaRoot?: THREE.Group
    pizzaShellMesh?: THREE.Mesh
    shellMat?: THREE.MeshPhysicalMaterial
    crumbCutMat?: THREE.MeshStandardMaterial
    sauceOverlayMesh?: THREE.Mesh
    stuffedRimGroup?: THREE.Group
    toppingsRoot?: THREE.Group
    ovenLight?: THREE.PointLight
    loader?: THREE.TextureLoader
    shadowTex?: THREE.CanvasTexture
    sausageRimTex?: THREE.CanvasTexture
    sausageCutTex?: THREE.CanvasTexture
    cheeseRimTex?: THREE.CanvasTexture
    doughRimTex?: THREE.CanvasTexture
    microFoodMap?: THREE.CanvasTexture
    sauceTexCache: Partial<Record<PizzaSauce3D, THREE.CanvasTexture>>
    liftedSliceGroup?: THREE.Group
    cheeseWebRig?: DynamicCheeseWebRig
    steamGroup?: THREE.Group
    crustCrownGroup?: THREE.Group
    dragToppingMode: boolean
    sliceLiftProgress: number
    sliceSpringVel: number
    sliceTargetOffset: THREE.Vector3
    sliceTargetEuler: THREE.Euler
    crustBounce: number
    currentCrust: PizzaCrust3D
    currentSliceCount: number
    currentLiftedSlice: number | null
    heightData: Uint8ClampedArray | null
    heightSize: number
    toppingTexCache: Record<string, { map: THREE.Texture; normalMap: THREE.Texture }>
    glbAssets: Record<string, THREE.Object3D>
    targetScale: number
    targetCamPos: THREE.Vector3 | null
    sauceSpread: number
    ovenFlash: number
    lastProductKey: string
  }>({
    heightData: null,
    heightSize: 0,
    toppingTexCache: {},
    glbAssets: {},
    sauceTexCache: {},
    dragToppingMode: false,
    sliceLiftProgress: 1,
    sliceSpringVel: 0,
    sliceTargetOffset: new THREE.Vector3(),
    sliceTargetEuler: new THREE.Euler(),
    crustBounce: 0,
    targetScale: 1,
    targetCamPos: null,
    sauceSpread: 1,
    ovenFlash: 0,
    lastProductKey: "",
    currentCrust: "thin",
    currentSliceCount: 8,
    currentLiftedSlice: null,
  })

  useEffect(() => {
    if (bakingPulse > 0) {
      sceneRefs.current.crustBounce = 1.0
      sceneRefs.current.ovenFlash = 1.0
    }
  }, [bakingPulse])

  useEffect(() => {
    sceneRefs.current.dragToppingMode = dragToppingMode
  }, [dragToppingMode])

  useEffect(() => {
    if (sceneRefs.current.controls) {
      sceneRefs.current.controls.autoRotate = autoRotate
    }
  }, [autoRotate])

  // Initialize Watertight PBR Studio Scene once
  useEffect(() => {
    if (!webglSupported) return
    const el = containerRef.current
    if (!el) return

    const width = el.clientWidth || 560
    const height = el.clientHeight || 480

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100)
    camera.position.set(0, 6.2, 0.35)

    const renderer = new THREE.WebGLRenderer({
      antialias: false, // SMAAEffect in EffectComposer handles AA cleanly alongside N8AO depth pass
      alpha: true,
      powerPreference: "high-performance",
      stencil: false,
    })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.NoToneMapping // Handled cleanly by ToneMappingEffect (ACES Filmic)
    renderer.toneMappingExposure = 1.04

    // Studio Post-Processing Pipeline: RenderPass -> N8AO Contact AO -> Subtle Bloom + SMAA + ACES Filmic
    const composer = new EffectComposer(renderer, {
      frameBufferType: THREE.HalfFloatType,
    })
    composer.addPass(new RenderPass(scene, camera))
    const n8aoPass = new N8AOPostPass(scene, camera, width, height)
    n8aoPass.configuration.aoRadius = 0.42
    n8aoPass.configuration.distanceFalloff = 0.85
    n8aoPass.configuration.intensity = 2.15
    n8aoPass.configuration.aoSamples = 12
    n8aoPass.configuration.denoiseSamples = 6
    n8aoPass.configuration.halfRes = true
    composer.addPass(n8aoPass)
    const bloomEffect = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.92,
      luminanceSmoothing: 0.16,
      intensity: 0.16,
    })
    const smaaEffect = new SMAAEffect({ preset: SMAAPreset.HIGH })
    const toneMappingEffect = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    })
    composer.addPass(
      new EffectPass(camera, bloomEffect, smaaEffect, toneMappingEffect),
    )

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04)
    scene.environment = envRT.texture
    scene.environmentIntensity = 0.55

    // Upgrade to warm Poly Haven Food-Photography Studio HDRI (CC0) to eliminate harsh plastic box glare!
    let hdrEnvRT: THREE.WebGLRenderTarget | null = null
    const rgbeLoader = new RGBELoader()
    rgbeLoader.load(
      "/hdr/studio_food.hdr",
      (hdrTex) => {
        if (isDisposed) {
          hdrTex.dispose()
          return
        }
        hdrEnvRT = pmrem.fromEquirectangular(hdrTex)
        scene.environment = hdrEnvRT.texture
        scene.environmentIntensity = 0.72
        hdrTex.dispose()
      },
      undefined,
      () => {
        // Keep RoomEnvironment fallback if HDR unavailable
      },
    )

    el.innerHTML = ""
    el.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.065
    controls.minDistance = 2.0
    controls.maxDistance = 8.4
    controls.maxPolarAngle = Math.PI / 2.01 // Full horizontal side inspection
    controls.autoRotate = true
    controls.autoRotateSpeed = 0.55

    const onControlStart = () => {
      sceneRefs.current.targetCamPos = null
    }
    controls.addEventListener("start", onControlStart)

    // Click directly on ANY pizza slice to lift/lower it, OR drag toppings in Drag-to-Place mode
    const raycaster = new THREE.Raycaster()
    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.12)
    let draggedPiece: THREE.Object3D | null = null
    const pointerDownPos = { x: 0, y: 0 }

    const getNdc = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      return new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      )
    }

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.x = e.clientX
      pointerDownPos.y = e.clientY
      if (!sceneRefs.current.dragToppingMode) return
      const tRoot = sceneRefs.current.toppingsRoot
      const pRoot = sceneRefs.current.pizzaRoot
      if (!tRoot || !pRoot) return
      raycaster.setFromCamera(getNdc(e), camera)
      const hits = raycaster.intersectObject(tRoot, true)
      if (hits.length === 0) return
      // Walk up from hit mesh to direct child of topping group (piece)
      let obj: THREE.Object3D | null = hits[0].object
      while (obj?.parent && obj.parent.parent !== tRoot) {
        obj = obj.parent
      }
      if (obj?.parent && obj.parent.parent === tRoot) {
        draggedPiece = obj
        controls.enabled = false
        const baseY =
          typeof obj.userData.restY === "number" ? obj.userData.restY : obj.position.y
        dragPlane.constant = -baseY
        obj.position.y = baseY + 0.09
        obj.userData.done = true
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!draggedPiece) return
      const pRoot = sceneRefs.current.pizzaRoot
      if (!pRoot) return
      raycaster.setFromCamera(getNdc(e), camera)
      const worldPt = new THREE.Vector3()
      if (!raycaster.ray.intersectPlane(dragPlane, worldPt)) return
      const localPt = pRoot.worldToLocal(worldPt)
      const r = Math.hypot(localPt.x, localPt.z)
      const maxR = 1.34
      const clampedX = r > maxR ? (localPt.x / r) * maxR : localPt.x
      const clampedZ = r > maxR ? (localPt.z / r) * maxR : localPt.z
      const baseY =
        typeof draggedPiece.userData.restY === "number"
          ? draggedPiece.userData.restY
          : draggedPiece.position.y
      draggedPiece.position.set(clampedX, baseY + 0.09, clampedZ)
      if (draggedPiece.userData.baseSpot) {
        draggedPiece.userData.baseSpot.x = clampedX
        draggedPiece.userData.baseSpot.z = clampedZ
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (draggedPiece) {
        const restY =
          typeof draggedPiece.userData.restY === "number"
            ? draggedPiece.userData.restY
            : 0.12
        draggedPiece.position.y = restY
        draggedPiece = null
        controls.enabled = true
        return
      }
      const moved = Math.hypot(
        e.clientX - pointerDownPos.x,
        e.clientY - pointerDownPos.y,
      )
      if (moved > 6) return
      raycaster.setFromCamera(getNdc(e), camera)
      const root = sceneRefs.current.pizzaRoot
      if (!root) return
      const hits = raycaster.intersectObject(root, true)
      if (hits.length === 0) return
      const localPt = root.worldToLocal(hits[0].point.clone())
      const r = Math.hypot(localPt.x, localPt.z)
      if (r > 2.05) return
      const sliceCount = sceneRefs.current.currentSliceCount || 8
      const span = (Math.PI * 2) / sliceCount
      const theta =
        ((Math.atan2(localPt.z, localPt.x) % (Math.PI * 2)) + Math.PI * 2) %
        (Math.PI * 2)
      const clickedIdx = Math.floor(theta / span) % sliceCount
      setLiftedSliceIndex((prev) => (prev === clickedIdx ? null : clickedIdx))
    }
    renderer.domElement.addEventListener("pointerdown", onPointerDown)
    renderer.domElement.addEventListener("pointermove", onPointerMove)
    renderer.domElement.addEventListener("pointerup", onPointerUp)

    // Soft Restaurant Food Photography Studio Lighting
    const hemi = new THREE.HemisphereLight(0xfff5e6, 0x26160d, 0.65)
    scene.add(hemi)

    const keySoftbox = new THREE.DirectionalLight(0xfff2dc, 1.85)
    keySoftbox.position.set(4.5, 8.2, 4.2)
    keySoftbox.castShadow = true
    keySoftbox.shadow.mapSize.set(2048, 2048)
    keySoftbox.shadow.camera.near = 1
    keySoftbox.shadow.camera.far = 22
    keySoftbox.shadow.camera.left = -3.8
    keySoftbox.shadow.camera.right = 3.8
    keySoftbox.shadow.camera.top = 3.8
    keySoftbox.shadow.camera.bottom = -3.8
    keySoftbox.shadow.bias = -0.00035
    scene.add(keySoftbox)

    const rimLight = new THREE.DirectionalLight(0xffb570, 0.95)
    rimLight.position.set(-5.0, 3.6, -4.5)
    scene.add(rimLight)

    const fillLight = new THREE.DirectionalLight(0xdce8ff, 0.35)
    fillLight.position.set(-3.5, 5.0, 4.5)
    scene.add(fillLight)

    const ovenLight = new THREE.PointLight(0xff6b1a, 0.3, 10)
    ovenLight.position.set(0, 2.5, -1.5)
    scene.add(ovenLight)

    const loader = new THREE.TextureLoader()
    const microFoodMap = createOrganicMicroMap()
    const shadowTex = createSoftShadowTexture(0.72)
    const counterTex = createDarkCounterFlourTexture()
    const woodTex = createWoodPeelTexture()

    // Dark Cinematic Pizzeria Wood Counter with scattered semolina flour dust (La Luminara vibe)
    const counterPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshStandardMaterial({
        map: counterTex,
        roughness: 0.88,
        metalness: 0.02,
      }),
    )
    counterPlane.rotation.x = -Math.PI / 2
    counterPlane.position.y = -0.14
    counterPlane.receiveShadow = true
    scene.add(counterPlane)

    // Subtle Rising Hot Steam Wisps (fresh out of the 450°C wood-fired oven!)
    const steamTex = createSteamWispTexture()
    const steamGroup = new THREE.Group()
    const steamRand = seededRandom(314)
    for (let i = 0; i < 9; i++) {
      const spMat = new THREE.SpriteMaterial({
        map: steamTex,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      })
      const sp = new THREE.Sprite(spMat)
      const rad = Math.sqrt(steamRand()) * 1.15
      const ang = steamRand() * Math.PI * 2
      const phase = steamRand()
      sp.position.set(Math.cos(ang) * rad, 0.35 + phase * 1.1, Math.sin(ang) * rad)
      sp.scale.set(0.65, 0.65, 1)
      sp.userData = {
        baseX: Math.cos(ang) * rad,
        baseZ: Math.sin(ang) * rad,
        phase,
        speed: 0.14 + steamRand() * 0.1,
        drift: 0.18 + steamRand() * 0.16,
      }
      steamGroup.add(sp)
    }
    scene.add(steamGroup)
    sceneRefs.current.steamGroup = steamGroup

    const crustCrownGroup = new THREE.Group()
    sceneRefs.current.crustCrownGroup = crustCrownGroup
    const sausageRimTex = createSausageCasingTexture()
    const sausageCutTex = createSausageCrossSectionTexture()
    const cheeseRimTex = createMeltedCheeseTexture()
    const doughRimTex = createBakedDoughTexture()

    // Rustic Artisan Wooden Serving Peel
    const peelGroup = new THREE.Group()
    const peelMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.74,
      metalness: 0.04,
    })
    const peelBoard = new THREE.Mesh(
      new THREE.CylinderGeometry(2.55, 2.62, 0.12, 64),
      peelMat,
    )
    peelBoard.position.y = -0.065
    peelBoard.receiveShadow = true

    const peelHandle = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.1, 1.15),
      peelMat,
    )
    peelHandle.position.set(0, -0.065, 3.0)
    peelHandle.receiveShadow = true

    // Grounded Contact Ambient Occlusion shadow directly beneath the pizza
    const contactAO = new THREE.Mesh(
      new THREE.PlaneGeometry(4.3, 4.3),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      }),
    )
    contactAO.rotation.x = -Math.PI / 2
    contactAO.position.y = -0.002

    peelGroup.add(peelBoard, peelHandle, contactAO)
    scene.add(peelGroup)

    // Load Blender-sculpted 3D Asset Pack (true 3D toppings + brushed metal pan + kraft box + peel)
    let isDisposed = false
    const assetGltfLoader = new GLTFLoader()
    assetGltfLoader.load(
      "/models/pizza-assets.glb?v=20261228f",
      (gltf) => {
        if (isDisposed) return
        const assetsMap: Record<string, THREE.Object3D> = {}
        const normalFileMap: Record<string, string> = {
          Topping_pepperoni: "pepperoni_normal.png",
          Topping_sausage: "sausage_normal.png",
          Topping_mushroom: "mushroom_normal.png",
          Topping_bell_pepper: "bell_pepper_normal.png",
          Topping_bell_pepper_red: "bell_pepper_red_normal.png",
          Topping_olive: "olive_normal.png",
          Topping_onion: "onion_normal.png",
          Topping_shrimp: "shrimp_normal.png",
          Topping_ham: "ham_normal.png",
          Topping_pineapple: "pineapple_normal.png",
          Topping_basil: "basil_normal.png",
        }
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh && obj.name) {
            const mesh = obj as THREE.Mesh
            mesh.castShadow = true
            mesh.receiveShadow = true
            // Anti-plastic PBR pass: strictly metalness=0 for food, organic micro-roughness/bump & real normal maps!
            if (obj.name.startsWith("Topping_") && mesh.material) {
              const std = mesh.material as THREE.MeshStandardMaterial
              std.metalness = 0.0
              std.roughness = Math.max(0.46, std.roughness || 0.55)
              std.roughnessMap = microFoodMap
              std.bumpMap = microFoodMap
              std.bumpScale = 0.014
              const nFile = normalFileMap[obj.name]
              if (nFile) {
                const nTex = loader.load(`/textures/pizza/${nFile}`)
                nTex.colorSpace = THREE.NoColorSpace
                std.normalMap = nTex
                std.normalScale = new THREE.Vector2(1.15, 1.15)
              }
              std.needsUpdate = true
            }
            assetsMap[obj.name] = obj
          }
        })
        sceneRefs.current.glbAssets = assetsMap
        if (assetsMap.Pan_Metal) {
          const metalPan = assetsMap.Pan_Metal.clone(true)
          metalPan.castShadow = true
          metalPan.receiveShadow = true
          peelBoard.visible = false
          peelHandle.visible = false
          peelGroup.add(metalPan)
        } else if (assetsMap.Peel_Wood) {
          const blenderPeel = assetsMap.Peel_Wood.clone(true)
          blenderPeel.castShadow = true
          blenderPeel.receiveShadow = true
          peelBoard.visible = false
          peelHandle.visible = false
          peelGroup.add(blenderPeel)
        }
        setBlenderPackReady((v) => v + 1)
      },
      undefined,
      () => {
        // Graceful fallback to procedural peel & PNG toppings if pizza-assets.glb is absent
      },
    )

    const pizzaRoot = new THREE.Group()

    const baseAlbedo = loader.load("/textures/pizza/pizza_base_albedo.png", () => {
      setIsReady(true)
    })
    baseAlbedo.colorSpace = THREE.SRGBColorSpace
    baseAlbedo.anisotropy = 8

    const baseNormal = loader.load("/textures/pizza/pizza_base_normal.png")
    baseNormal.colorSpace = THREE.NoColorSpace
    baseNormal.anisotropy = 8

    const baseRough = loader.load("/textures/pizza/pizza_base_roughness.png")
    baseRough.colorSpace = THREE.NoColorSpace

    const shellMat = new THREE.MeshPhysicalMaterial({
      map: baseAlbedo,
      normalMap: baseNormal,
      normalScale: new THREE.Vector2(1.6, 1.6),
      roughnessMap: baseRough,
      roughness: 0.92,
      metalness: 0.0,
      clearcoat: 0.06,
      clearcoatRoughness: 0.65,
    })

    // Warm airy baked bread-crumb material for slice cut cross-sections (never dark char!)
    doughRimTex.wrapS = THREE.RepeatWrapping
    doughRimTex.wrapT = THREE.RepeatWrapping
    const crumbCutMat = new THREE.MeshStandardMaterial({
      map: doughRimTex,
      color: "#f2dcb4",
      roughness: 0.9,
      metalness: 0.0,
      bumpMap: microFoodMap,
      bumpScale: 0.022,
    })

    // Initial watertight mesh (rebuilt immediately once heightmap pixels load)
    const pizzaShellMesh = new THREE.Mesh(
      buildWatertightPizzaGeometry("thin", null, 0),
      [shellMat, crumbCutMat],
    )
    pizzaShellMesh.castShadow = true
    pizzaShellMesh.receiveShadow = true

    // Load heightmap pixels onto offscreen canvas to sculpt exact 3D relief into the watertight mesh
    const hImg = new Image()
    hImg.crossOrigin = "anonymous"
    hImg.onload = () => {
      const sz = 256
      const c = document.createElement("canvas")
      c.width = sz
      c.height = sz
      const ctx = c.getContext("2d")
      if (ctx) {
        ctx.drawImage(hImg, 0, 0, sz, sz)
        sceneRefs.current.heightData = ctx.getImageData(0, 0, sz, sz).data
        sceneRefs.current.heightSize = sz
        const curCrust = sceneRefs.current.currentCrust
        const liftedIdx = sceneRefs.current.currentLiftedSlice
        const sliceCount = sceneRefs.current.currentSliceCount || 8
        const sliceSpec =
          liftedIdx !== null ? getSliceSpec(liftedIdx, sliceCount) : null
        const newGeo = buildWatertightPizzaGeometry(
          curCrust,
          sceneRefs.current.heightData,
          sz,
          sliceSpec ? sliceSpec.end : 0,
          sliceSpec ? Math.PI * 2 - sliceSpec.span : Math.PI * 2,
        )
        pizzaShellMesh.geometry.dispose()
        pizzaShellMesh.geometry = newGeo
      }
    }
    hImg.src = "/textures/pizza/pizza_base_height.png"

    // Optional real Blender / Photogrammetry GLB support when provided
    if (customGlbUrl) {
      const gltfLoader = new GLTFLoader()
      gltfLoader.load(
        customGlbUrl,
        (gltf) => {
          const model = gltf.scene
          const box = new THREE.Box3().setFromObject(model)
          const sz = box.getSize(new THREE.Vector3())
          const maxDim = Math.max(sz.x, sz.z) || 1
          const scale = 3.85 / maxDim
          model.scale.setScalar(scale)
          model.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              obj.castShadow = true
              obj.receiveShadow = true
            }
          })
          pizzaShellMesh.visible = false
          pizzaRoot.add(model)
          setIsReady(true)
        },
        undefined,
        () => {
          // Graceful fallback to watertight PBR sculpted shell if .glb not present
        },
      )
    }

    const sauceOverlayMesh = new THREE.Mesh(
      buildSauceSectorGeometry(0, Math.PI * 2, 1.48),
      new THREE.MeshPhysicalMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0.9,
        roughness: 0.16,
        clearcoat: 0.88,
        clearcoatRoughness: 0.14,
        depthWrite: false,
      }),
    )
    sauceOverlayMesh.position.y = 0.145

    const stuffedRimGroup = new THREE.Group()
    const toppingsRoot = new THREE.Group()

    pizzaRoot.add(
      pizzaShellMesh,
      sauceOverlayMesh,
      crustCrownGroup,
      stuffedRimGroup,
      toppingsRoot,
    )
    scene.add(pizzaRoot)

    sceneRefs.current.camera = camera
    sceneRefs.current.controls = controls
    sceneRefs.current.pizzaRoot = pizzaRoot
    sceneRefs.current.pizzaShellMesh = pizzaShellMesh
    sceneRefs.current.shellMat = shellMat
    sceneRefs.current.crumbCutMat = crumbCutMat
    sceneRefs.current.sauceOverlayMesh = sauceOverlayMesh
    sceneRefs.current.stuffedRimGroup = stuffedRimGroup
    sceneRefs.current.toppingsRoot = toppingsRoot
    sceneRefs.current.ovenLight = ovenLight
    sceneRefs.current.loader = loader
    sceneRefs.current.shadowTex = shadowTex
    sceneRefs.current.sausageRimTex = sausageRimTex
    sceneRefs.current.sausageCutTex = sausageCutTex
    sceneRefs.current.cheeseRimTex = cheeseRimTex
    sceneRefs.current.doughRimTex = doughRimTex
    sceneRefs.current.microFoodMap = microFoodMap

    let animFrame = 0
    const clock = new THREE.Clock()
    const animate = () => {
      animFrame = requestAnimationFrame(animate)
      const dt = Math.min(clock.getDelta(), 0.05)

      const curScale = pizzaRoot.scale.x
      const nextScale = THREE.MathUtils.lerp(
        curScale,
        sceneRefs.current.targetScale,
        dt * 7,
      )
      let bounceY = 1
      if (sceneRefs.current.crustBounce > 0) {
        sceneRefs.current.crustBounce = Math.max(
          0,
          sceneRefs.current.crustBounce - dt * 2.6,
        )
        bounceY =
          1 + Math.sin(sceneRefs.current.crustBounce * Math.PI * 2) * 0.09 * sceneRefs.current.crustBounce
      }
      pizzaRoot.scale.set(nextScale, nextScale * bounceY, nextScale)

      if (sceneRefs.current.liftedSliceGroup) {
        // 60fps damped harmonic spring for juicy elastic slice lift + live cheese-web stretching!
        const stiffness = 125
        const damping = 15.5
        const force = (1 - sceneRefs.current.sliceLiftProgress) * stiffness
        sceneRefs.current.sliceSpringVel =
          (sceneRefs.current.sliceSpringVel + force * dt) * Math.exp(-damping * dt)
        sceneRefs.current.sliceLiftProgress += sceneRefs.current.sliceSpringVel * dt
        const p = Math.max(0, sceneRefs.current.sliceLiftProgress)
        if (
          Math.abs(1 - p) > 0.001 ||
          Math.abs(sceneRefs.current.sliceSpringVel) > 0.001
        ) {
          sceneRefs.current.liftedSliceGroup.position
            .copy(sceneRefs.current.sliceTargetOffset)
            .multiplyScalar(p)
          sceneRefs.current.liftedSliceGroup.rotation.set(
            sceneRefs.current.sliceTargetEuler.x * p,
            sceneRefs.current.sliceTargetEuler.y * p,
            sceneRefs.current.sliceTargetEuler.z * p,
          )
          sceneRefs.current.cheeseWebRig?.update(p)
        }
      }

      if (sceneRefs.current.targetCamPos) {
        camera.position.lerp(sceneRefs.current.targetCamPos, dt * 6)
        if (camera.position.distanceTo(sceneRefs.current.targetCamPos) < 0.03) {
          sceneRefs.current.targetCamPos = null
        }
      }

      if (sceneRefs.current.sauceOverlayMesh && sceneRefs.current.sauceSpread < 1) {
        sceneRefs.current.sauceSpread = Math.min(
          1,
          sceneRefs.current.sauceSpread + dt * 2.4,
        )
        const s = 1 - (1 - sceneRefs.current.sauceSpread) ** 3
        sceneRefs.current.sauceOverlayMesh.scale.set(s, 1, s)
        sceneRefs.current.sauceOverlayMesh.rotation.y = (1 - s) * 1.4
      }

      if (sceneRefs.current.ovenFlash > 0) {
        sceneRefs.current.ovenFlash = Math.max(
          0,
          sceneRefs.current.ovenFlash - dt * 1.1,
        )
        ovenLight.intensity =
          0.42 + Math.sin(sceneRefs.current.ovenFlash * Math.PI) * 3.8
      } else {
        // Gentle living woodfire breathing warmth
        ovenLight.intensity = 0.42 + Math.sin(clock.elapsedTime * 1.8) * 0.12
      }

      // Animate subtle rising hot oven steam wisps
      if (sceneRefs.current.steamGroup) {
        for (const obj of sceneRefs.current.steamGroup.children) {
          const sp = obj as THREE.Sprite
          const ud = sp.userData
          ud.phase = (ud.phase + dt * ud.speed) % 1
          const p = ud.phase
          sp.position.set(
            ud.baseX + Math.sin(p * Math.PI * 2 + ud.baseZ) * ud.drift,
            0.35 + p * 1.35,
            ud.baseZ + Math.cos(p * Math.PI * 2 + ud.baseX) * ud.drift,
          )
          const s = 0.45 + p * 0.85
          sp.scale.set(s, s * 1.2, 1)
          ;(sp.material as THREE.SpriteMaterial).opacity =
            Math.sin(p * Math.PI) * 0.22
        }
      }

      const groupsToRemove: THREE.Object3D[] = []
      for (const grp of toppingsRoot.children) {
        const isExiting = Boolean(grp.userData?.exiting)
        let allDone = true
        for (const piece of grp.children) {
          if (piece.userData && !piece.userData.done) {
            allDone = false
            piece.userData.elapsed += dt
            const speed = piece.userData.mode === "exit" ? 3.8 : 3.5
            const t = Math.max(
              0,
              (piece.userData.elapsed - piece.userData.delay) * speed,
            )
            if (t >= 1) {
              piece.position.y = piece.userData.targetY
              piece.userData.done = true
              if (piece.userData.mode === "exit") {
                piece.visible = false
              } else if (piece.userData.baseScale) {
                piece.scale.set(
                  piece.userData.baseScale.x,
                  piece.userData.baseScale.y,
                  piece.userData.baseScale.z,
                )
              }
            } else if (t > 0) {
              if (piece.userData.mode === "exit") {
                const easeIn = t * t
                piece.position.y = THREE.MathUtils.lerp(
                  piece.userData.startY,
                  piece.userData.targetY,
                  easeIn,
                )
                if (piece.userData.baseScale) {
                  const shrink =
                    t > 0.45 ? Math.max(0.01, 1 - (t - 0.45) / 0.55) : 1
                  piece.scale.set(
                    piece.userData.baseScale.x * shrink,
                    piece.userData.baseScale.y * shrink,
                    piece.userData.baseScale.z * shrink,
                  )
                }
              } else {
                // Realistic toss drop with gentle spin & soft landing bounce
                const easeOut = 1 - (1 - t) ** 3
                const bounce = t > 0.72 ? Math.sin(((t - 0.72) / 0.28) * Math.PI) * 0.032 : 0
                piece.position.y =
                  THREE.MathUtils.lerp(
                    piece.userData.startY,
                    piece.userData.targetY,
                    easeOut,
                  ) + bounce
                if (piece.userData.baseRot && typeof piece.userData.spinOffset === "number") {
                  piece.rotation.y =
                    piece.userData.baseRot.y + piece.userData.spinOffset * (1 - easeOut)
                }
                if (piece.userData.baseScale) {
                  piece.scale.set(
                    piece.userData.baseScale.x,
                    piece.userData.baseScale.y,
                    piece.userData.baseScale.z,
                  )
                }
              }
            }
          }
        }
        if (isExiting && allDone) {
          groupsToRemove.push(grp)
        }
      }
      for (const grp of groupsToRemove) {
        toppingsRoot.remove(grp)
      }

      controls.update()
      try {
        composer.render(dt)
      } catch {
        renderer.render(scene, camera)
      }
    }
    animate()

    const onResize = () => {
      if (!el) return
      const w = el.clientWidth || 560
      const h = el.clientHeight || 480
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
      composer.setSize(w, h)
    }
    window.addEventListener("resize", onResize)

    return () => {
      isDisposed = true
      cancelAnimationFrame(animFrame)
      controls.removeEventListener("start", onControlStart)
      renderer.domElement.removeEventListener("pointerdown", onPointerDown)
      renderer.domElement.removeEventListener("pointermove", onPointerMove)
      renderer.domElement.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("resize", onResize)
      controls.dispose()
      envRT.dispose()
      hdrEnvRT?.dispose()
      composer.dispose()
      pmrem.dispose()
      renderer.dispose()
      microFoodMap.dispose()
      steamTex.dispose()
      counterTex.dispose()
      woodTex.dispose()
      shadowTex.dispose()
      sausageRimTex.dispose()
      sausageCutTex.dispose()
      cheeseRimTex.dispose()
      doughRimTex.dispose()
      baseAlbedo.dispose()
      baseNormal.dispose()
      baseRough.dispose()
      for (const cached of Object.values(sceneRefs.current.toppingTexCache)) {
        cached.map.dispose()
        cached.normalMap.dispose()
      }
      sceneRefs.current.toppingTexCache = {}
      for (const sTex of Object.values(sceneRefs.current.sauceTexCache)) {
        sTex?.dispose()
      }
      sceneRefs.current.sauceTexCache = {}
    }
  }, [webglSupported, customGlbUrl])

  // Exact physical size ratio (20cm / 26cm / 32cm)
  useEffect(() => {
    sceneRefs.current.targetScale = PIZZA_SIZE_SPECS[size].scaleRatio
  }, [size])

  // Auto-lift 1 slice gently when choosing stuffed crust so the user immediately sees the filling
  useEffect(() => {
    if (crust === "cheese" || crust === "sausage") {
      setLiftedSliceIndex((prev) => (prev === null ? 1 : prev))
    }
    sceneRefs.current.crustBounce = 1.0
    sceneRefs.current.ovenFlash = 0.65
  }, [crust])

  // Keep slice index valid if pizza size (slice count) changes
  useEffect(() => {
    const count = PIZZA_SIZE_SPECS[size].slices
    sceneRefs.current.currentSliceCount = count
    setLiftedSliceIndex((prev) =>
      prev !== null && prev >= count ? 0 : prev,
    )
  }, [size])

  const saucesKey = sauces ? sauces.join(",") : ""

  // Rebuild watertight 3D crust geometry + interactive lifted slice + brushed sauce layer
  useEffect(() => {
      const {
      pizzaShellMesh,
      shellMat,
      crumbCutMat,
      stuffedRimGroup,
      crustCrownGroup,
      sauceOverlayMesh,
      sausageRimTex,
      sausageCutTex,
      cheeseRimTex,
      heightData,
      heightSize,
    } = sceneRefs.current
    if (!pizzaShellMesh || !stuffedRimGroup) return

    // Distinct crust warmth tint (crisp darker golden thin vs airy light golden thick)
    if (shellMat) {
      shellMat.color.set(
        crust === "thin" ? "#eed6b4" : crust === "thick" ? "#fff6ea" : "#fff0d8",
      )
      shellMat.needsUpdate = true
    }

    const sliceCount = PIZZA_SIZE_SPECS[size].slices
    sceneRefs.current.currentCrust = crust
    sceneRefs.current.currentSliceCount = sliceCount
    sceneRefs.current.currentLiftedSlice = liftedSliceIndex
    const isStuffed = crust === "sausage" || crust === "cheese"
    const sliceSpec =
      liftedSliceIndex !== null
        ? getSliceSpec(liftedSliceIndex, sliceCount)
        : null

    const mainGeo = buildWatertightPizzaGeometry(
      crust,
      heightData,
      heightSize,
      sliceSpec ? sliceSpec.end : 0,
      sliceSpec ? Math.PI * 2 - sliceSpec.span : Math.PI * 2,
    )
    pizzaShellMesh.geometry.dispose()
    pizzaShellMesh.geometry = mainGeo

    while (stuffedRimGroup.children.length > 0) {
      stuffedRimGroup.remove(stuffedRimGroup.children[0])
    }
    if (crustCrownGroup) {
      while (crustCrownGroup.children.length > 0) {
        crustCrownGroup.remove(crustCrownGroup.children[0])
      }
    }
    sceneRefs.current.liftedSliceGroup = undefined
    sceneRefs.current.cheeseWebRig = undefined

    const inferred = inferPizzaBaseFromProduct(productName, category)
    const parsedSauces = saucesKey
      ? (saucesKey.split(",").filter(Boolean) as PizzaSauce3D[])
      : []
    const activeSauces: PizzaSauce3D[] =
      parsedSauces.length > 0
        ? Array.from(new Set<PizzaSauce3D>(parsedSauces)).slice(0, 4)
        : blankCanvasMode
          ? []
          : [sauceOverride ?? inferred.sauce]
    for (const sc of activeSauces) {
      if (!sceneRefs.current.sauceTexCache[sc]) {
        sceneRefs.current.sauceTexCache[sc] = createBrushedSauceTexture(sc)
      }
    }
    const centerSurfaceY = crust === "thin" ? 0.095 : 0.235
    const topDrizzleY = centerSurfaceY + 0.132

    const makeSauceMat = (sc: PizzaSauce3D) =>
      new THREE.MeshPhysicalMaterial({
        map: sceneRefs.current.sauceTexCache[sc] ?? null,
        color: "#ffffff",
        transparent: true,
        opacity: sc === "tomato" ? 0.8 : 0.94,
        roughness: 0.36,
        metalness: 0.0,
        clearcoat: 0.22,
        clearcoatRoughness: 0.36,
        bumpMap: sceneRefs.current.microFoodMap ?? null,
        bumpScale: 0.015,
        depthWrite: false,
      })

    // Hide legacy single-sauce mesh; render 1..4 distinct sauce zones cleanly on main pizza + lifted slice!
    if (sauceOverlayMesh) {
      sauceOverlayMesh.visible = false
    }

    const zoneSpan = activeSauces.length > 0 ? (Math.PI * 2) / activeSauces.length : 0
    if (crustCrownGroup && activeSauces.length > 0) {
      for (let z = 0; z < activeSauces.length; z++) {
        const zStart = z * zoneSpan
        const zEnd = zStart + zoneSpan
        const sc = activeSauces[z]
        const intervals = sliceSpec
          ? subtractAngularInterval(zStart, zEnd, sliceSpec.start, sliceSpec.end)
          : ([[zStart, zEnd]] as Array<[number, number]>)
        const mat = makeSauceMat(sc)
        for (const [a, b] of intervals) {
          if (b - a < 0.005) continue
          const secMesh = new THREE.Mesh(
            buildSauceSectorGeometry(a, b - a, 1.56),
            mat,
          )
          secMesh.position.y = centerSurfaceY
          crustCrownGroup.add(secMesh)
        }
      }
      // Chef's glossy spiral sauce drizzle ON TOP of toppings (main pizza portion, 1..4 colors)
      const mainDrizzle = buildSauceDrizzleGroup(
        activeSauces,
        topDrizzleY,
        sliceSpec,
        false,
        sceneRefs.current.microFoodMap,
      )
      crustCrownGroup.add(mainDrizzle)
    }

    // Build unmistakable external crown details for "cheese" (oozing melted cheddar-mozzarella pockets)
    // and "sausage" (16 plump roasted German sausage bites wrapping the entire crust rim!)
    const addCrustCrownBites = (
      targetMain: THREE.Group,
      targetSlice: THREE.Group | null,
    ) => {
      if (!isStuffed) return
      const biteCount = 16
      const biteSpan = (Math.PI * 2) / biteCount

      if (crust === "sausage") {
        const casingMat = new THREE.MeshPhysicalMaterial({
          map: sausageRimTex ?? null,
          color: "#d98c6a",
          roughness: 0.34,
          clearcoat: 0.42,
          clearcoatRoughness: 0.26,
        })
        const cutMat = new THREE.MeshPhysicalMaterial({
          map: sausageCutTex ?? null,
          color: "#f2c6b4",
          roughness: 0.42,
          clearcoat: 0.28,
        })
        const sausageGeo = new THREE.CylinderGeometry(0.145, 0.15, 0.26, 20)
        for (let i = 0; i < biteCount; i++) {
          const ang = (i + 0.5) * biteSpan
          const onLifted =
            sliceSpec !== null && ang >= sliceSpec.start && ang < sliceSpec.end
          const bite = new THREE.Mesh(sausageGeo, [casingMat, cutMat, cutMat])
          const r = 1.72
          bite.position.set(Math.cos(ang) * r, 0.36, Math.sin(ang) * r)
          // Tilt outward slightly so the juicy pink cut face peeks up like real Sausage Bites crust!
          bite.rotation.set(0, -ang + Math.PI * 0.5, Math.PI * 0.36)
          bite.castShadow = true
          bite.receiveShadow = true
          if (onLifted && targetSlice) {
            targetSlice.add(bite)
          } else {
            targetMain.add(bite)
          }
        }
      } else if (crust === "cheese") {
        const moltenCrownMat = new THREE.MeshPhysicalMaterial({
          map: cheeseRimTex ?? null,
          color: "#f0c868",
          roughness: 0.38,
          metalness: 0.0,
          clearcoat: 0.24,
          clearcoatRoughness: 0.32,
          bumpMap: sceneRefs.current.microFoodMap ?? null,
          bumpScale: 0.012,
        })
        const glbCheese = sceneRefs.current.glbAssets.Topping_extra_cheese
        const fallbackGeo = new THREE.SphereGeometry(0.18, 16, 12)
        for (let i = 0; i < biteCount; i++) {
          const ang = (i + 0.5) * biteSpan
          const onLifted =
            sliceSpec !== null && ang >= sliceSpec.start && ang < sliceSpec.end
          const ooze = glbCheese
            ? glbCheese.clone(true)
            : new THREE.Mesh(fallbackGeo, moltenCrownMat)
          ooze.traverse((c) => {
            if ((c as THREE.Mesh).isMesh) {
              ;(c as THREE.Mesh).material = moltenCrownMat
              c.castShadow = true
              c.receiveShadow = true
            }
          })
          const r = 1.66
          ooze.position.set(Math.cos(ang) * r, 0.42, Math.sin(ang) * r)
          ooze.scale.set(0.76, 0.92, 0.62)
          ooze.rotation.set(0.16, -ang + Math.PI * 0.5, 0)
          if (onLifted && targetSlice) {
            targetSlice.add(ooze)
          } else {
            targetMain.add(ooze)
          }
        }
      }
    }

    if (sliceSpec && shellMat) {
      const sliceGroup = new THREE.Group()
      const sliceGeo = buildWatertightPizzaGeometry(
        crust,
        heightData,
        heightSize,
        sliceSpec.start,
        sliceSpec.span,
      )
      const sliceMesh = new THREE.Mesh(
        sliceGeo,
        crumbCutMat ? [shellMat, crumbCutMat] : shellMat,
      )
      sliceMesh.castShadow = true
      sliceMesh.receiveShadow = true
      sliceGroup.add(sliceMesh)

      // Matching 1..4 sauce sector(s) on the lifted slice so exact sauce flavor(s) lift WITH the slice!
      if (activeSauces.length > 0) {
        for (let z = 0; z < activeSauces.length; z++) {
          const zStart = z * zoneSpan
          const zEnd = zStart + zoneSpan
          const a = Math.max(zStart, sliceSpec.start)
          const b = Math.min(zEnd, sliceSpec.end)
          if (b - a < 0.005) continue
          const sliceSauceMesh = new THREE.Mesh(
            buildSauceSectorGeometry(a, b - a, 1.56),
            makeSauceMat(activeSauces[z]),
          )
          sliceSauceMesh.position.y = centerSurfaceY
          sliceGroup.add(sliceSauceMesh)
        }

        // Matching top sauce drizzle on the lifted slice (1..4 colors)
        const sliceDrizzle = buildSauceDrizzleGroup(
          activeSauces,
          topDrizzleY,
          sliceSpec,
          true,
          sceneRefs.current.microFoodMap,
        )
        sliceGroup.add(sliceDrizzle)
      }

      if (crustCrownGroup) {
        addCrustCrownBites(crustCrownGroup, sliceGroup)
      }

      const cheesePullMat = createSSSCheeseMaterial(
        cheeseRimTex ?? null,
        sceneRefs.current.microFoodMap ?? null,
      )

      if (isStuffed) {
        if (crust === "sausage") {
          if (sausageRimTex) {
            sausageRimTex.repeat.set(3, 1)
            sausageRimTex.needsUpdate = true
          }
          const casingMat = new THREE.MeshPhysicalMaterial({
            map: sausageRimTex ?? null,
            color: "#d99d80",
            roughness: 0.46,
            metalness: 0.0,
            clearcoat: 0.18,
            clearcoatRoughness: 0.38,
          })
          const cutFaceMat = new THREE.MeshPhysicalMaterial({
            map: sausageCutTex ?? null,
            color: "#f2cfc0",
            roughness: 0.52,
            metalness: 0.0,
            clearcoat: 0.16,
            clearcoatRoughness: 0.42,
            side: THREE.DoubleSide,
          })

          const sliceSausage = buildStuffedCrustCoreGroup(
            sliceSpec.start - 0.003,
            sliceSpec.end + 0.003,
            1.65,
            0.105,
            0.23,
            casingMat,
            cutFaceMat,
          )
          sliceGroup.add(sliceSausage)

          const mainFrontSausage = buildStuffedCrustCoreGroup(
            sliceSpec.end - 0.003,
            sliceSpec.end + 0.16,
            1.65,
            0.105,
            0.23,
            casingMat,
            cutFaceMat,
          )
          const mainBackSausage = buildStuffedCrustCoreGroup(
            sliceSpec.start - 0.16,
            sliceSpec.start + 0.003,
            1.65,
            0.105,
            0.23,
            casingMat,
            cutFaceMat,
          )
          stuffedRimGroup.add(mainFrontSausage, mainBackSausage)
        } else {
          const sliceCheeseCore = buildStuffedCrustCoreGroup(
            sliceSpec.start - 0.003,
            sliceSpec.end + 0.003,
            1.65,
            0.095,
            0.23,
            cheesePullMat,
            cheesePullMat,
          )
          sliceGroup.add(sliceCheeseCore)

          const mainFrontCheese = buildStuffedCrustCoreGroup(
            sliceSpec.end - 0.003,
            sliceSpec.end + 0.14,
            1.65,
            0.095,
            0.23,
            cheesePullMat,
            cheesePullMat,
          )
          const mainBackCheese = buildStuffedCrustCoreGroup(
            sliceSpec.start - 0.14,
            sliceSpec.start + 0.003,
            1.65,
            0.095,
            0.23,
            cheesePullMat,
            cheesePullMat,
          )
          stuffedRimGroup.add(mainFrontCheese, mainBackCheese)
        }
      }

      // Start at 0 and spring smoothly upward with live dynamic SSS cheese-pull web!
      sliceGroup.position.set(0, 0, 0)
      sliceGroup.rotation.set(0, 0, 0)
      sceneRefs.current.liftedSliceGroup = sliceGroup
      sceneRefs.current.sliceTargetOffset.copy(sliceSpec.offset)
      sceneRefs.current.sliceTargetEuler.copy(sliceSpec.euler)
      sceneRefs.current.sliceLiftProgress = 0.04
      sceneRefs.current.sliceSpringVel = 0
      stuffedRimGroup.add(sliceGroup)

      const baseCheeseAnchorY = centerSurfaceY + 0.014
      const webRig = buildDynamicCheeseWebRig(
        sliceSpec,
        baseCheeseAnchorY,
        cheesePullMat,
      )
      sceneRefs.current.cheeseWebRig = webRig
      stuffedRimGroup.add(webRig.group)
    } else if (crustCrownGroup) {
      addCrustCrownBites(crustCrownGroup, null)
    }
  }, [
    crust,
    size,
    liftedSliceIndex,
    productName,
    category,
    sauceOverride,
    saucesKey,
    blankCanvasMode,
  ])

  // Recipe-accurate, incremental 3D topping placement:
  // - Only newly added toppings drop down
  // - Only removed toppings fly up and disappear
  // - Existing toppings remain untouched in place
  useEffect(() => {
    const { toppingsRoot, loader, shadowTex, toppingTexCache } = sceneRefs.current
    if (!toppingsRoot || !loader || !shadowTex) return

    const baseToppings: ToppingKey3D[] = blankCanvasMode
      ? []
      : inferPizzaBaseFromProduct(productName, category).baseToppings
    // Keep recipe base toppings (`base:key`) separate from customer-added extra toppings (`extra:key`)
    // so ticking "Thêm ớt chuông" / "Thêm hành tây tím" ALWAYS drops an extra portion even when
    // the pizza's base recipe already includes them, and unticking lifts ONLY that extra portion!
    const desiredEntries: Array<{ id: string; key: ToppingKey3D; isExtra: boolean }> = [
      ...Array.from(new Set<ToppingKey3D>(baseToppings)).map((key) => ({
        id: `base:${key}`,
        key,
        isExtra: false,
      })),
      ...Array.from(new Set<ToppingKey3D>(toppings)).map((key) => ({
        id: `extra:${key}`,
        key,
        isExtra: true,
      })),
    ]
    const desiredSet = new Set<string>(desiredEntries.map((e) => e.id))
    const portionMult = PIZZA_SIZE_SPECS[size].portionMultiplier
    const sliceCount = PIZZA_SIZE_SPECS[size].slices
    const baseCheeseY = crust === "thin" ? 0.098 : 0.238
    const productKey = blankCanvasMode
      ? `builder::glb${blenderPackReady}`
      : `${productName}::${category ?? ""}::glb${blenderPackReady}`

    // Full reset only when navigating to a different pizza product
    if (sceneRefs.current.lastProductKey !== productKey) {
      while (toppingsRoot.children.length > 0) {
        toppingsRoot.remove(toppingsRoot.children[0])
      }
      sceneRefs.current.lastProductKey = productKey
    }

    // 1. Update existing groups: adjust crust height / lifted slice placement, reverse mid-exit if re-selected, or lift-off if removed
    const activeNames = new Set<string>()
    type OccupiedSpot = { x: number; z: number; r: number; yTop: number }
    const occupiedAll: OccupiedSpot[] = []

    for (const grp of toppingsRoot.children) {
      const entryId = grp.name
      const prevBaseY =
        typeof grp.userData?.baseCheeseY === "number"
          ? grp.userData.baseCheeseY
          : baseCheeseY
      const prevLifted =
        grp.userData?.liftedSliceIndex !== undefined
          ? (grp.userData.liftedSliceIndex as number | null)
          : null
      const prevSliceCount =
        typeof grp.userData?.sliceCount === "number"
          ? grp.userData.sliceCount
          : sliceCount
      const crustChanged =
        Math.abs(baseCheeseY - prevBaseY) > 0.0001 ||
        prevLifted !== liftedSliceIndex ||
        prevSliceCount !== sliceCount

      if (desiredSet.has(entryId)) {
        activeNames.add(entryId)
        if (grp.userData?.exiting) {
          // User re-added a topping while it was flying up: drop it smoothly back into place
          grp.userData.exiting = false
          grp.userData.baseCheeseY = baseCheeseY
          grp.userData.liftedSliceIndex = liftedSliceIndex
          grp.userData.sliceCount = sliceCount
          grp.children.forEach((piece, idx) => {
            const spot = piece.userData.baseSpot as
              | { x: number; z: number; yLocal: number }
              | undefined
            const resolved = spot
              ? resolveToppingTransform(
                  spot.x,
                  spot.z,
                  baseCheeseY + spot.yLocal,
                  liftedSliceIndex,
                  sliceCount,
                )
              : {
                  x: piece.position.x,
                  y:
                    typeof piece.userData.restY === "number"
                      ? piece.userData.restY
                      : piece.position.y,
                  z: piece.position.z,
                  onLiftedSlice: false,
                  liftEuler: new THREE.Euler(0, 0, 0),
                }
            piece.position.x = resolved.x
            piece.position.z = resolved.z
            if (piece.userData.baseRot) {
              piece.rotation.set(
                piece.userData.baseRot.x + resolved.liftEuler.x,
                piece.userData.baseRot.y,
                piece.userData.baseRot.z + resolved.liftEuler.z,
              )
            }
            piece.visible = true
            piece.userData = {
              ...piece.userData,
              mode: "enter",
              restY: resolved.y,
              targetY: resolved.y,
              startY: Math.max(piece.position.y, resolved.y + 0.35),
              delay: idx * 0.02,
              elapsed: 0,
              done: false,
            }
          })
        } else if (crustChanged) {
          // Crust thickness or lifted-slice changed: reposition toppings flush on pizza/lifted slice without re-dropping
          grp.userData.baseCheeseY = baseCheeseY
          grp.userData.liftedSliceIndex = liftedSliceIndex
          grp.userData.sliceCount = sliceCount
          for (const piece of grp.children) {
            const spot = piece.userData.baseSpot as
              | { x: number; z: number; yLocal: number }
              | undefined
            if (!spot) continue
            const resolved = resolveToppingTransform(
              spot.x,
              spot.z,
              baseCheeseY + spot.yLocal,
              liftedSliceIndex,
              sliceCount,
            )
            const prevTargetY =
              typeof piece.userData.targetY === "number"
                ? piece.userData.targetY
                : piece.position.y
            const dy = resolved.y - prevTargetY
            piece.position.set(resolved.x, piece.position.y + dy, resolved.z)
            if (piece.userData.baseRot) {
              piece.rotation.set(
                piece.userData.baseRot.x + resolved.liftEuler.x,
                piece.userData.baseRot.y,
                piece.userData.baseRot.z + resolved.liftEuler.z,
              )
            }
            piece.userData.targetY = resolved.y
            piece.userData.restY = resolved.y
            if (typeof piece.userData.startY === "number") {
              piece.userData.startY += dy
            }
          }
        }
        if (Array.isArray(grp.userData?.spots)) {
          for (const sp of grp.userData.spots as OccupiedSpot[]) {
            occupiedAll.push(sp)
          }
        }
      } else if (!grp.userData?.exiting) {
        // Topping was removed: animate ONLY this topping flying upward and vanishing
        grp.userData.exiting = true
        grp.children.forEach((piece, idx) => {
          const restY =
            typeof piece.userData.restY === "number"
              ? piece.userData.restY
              : piece.position.y
          piece.userData = {
            ...piece.userData,
            mode: "exit",
            restY,
            startY: piece.position.y,
            targetY: piece.position.y + 1.35 + (idx % 3) * 0.14,
            delay: idx * 0.02,
            elapsed: 0,
            done: false,
          }
        })
      }
    }

    // Mitchell's Best-Candidate Placement + Automatic Physical Y-Stacking:
    // Always lands in the emptiest open gap across ALL existing toppings; if crowded,
    // automatically stacks cleanly ON TOP of underlying toppings so nothing ever clips or disappears!
    const findSpot = (
      rand: () => number,
      minDist: number,
      maxR: number,
      baseYLocal: number,
      pieceHeight: number,
      groupSpots: OccupiedSpot[],
    ): { x: number; z: number; yLocal: number } => {
      const myR = minDist * 0.52
      let bestX = 0
      let bestZ = 0
      let bestScore = -Infinity

      const candidates = 56
      for (let attempt = 0; attempt < candidates; attempt++) {
        const rad = Math.sqrt(rand()) * maxR
        const ang = rand() * Math.PI * 2
        const x = Math.cos(ang) * rad
        const z = Math.sin(ang) * rad

        let minClearance = 999
        for (const p of occupiedAll) {
          const d = Math.hypot(x - p.x, z - p.z) - (myR + p.r)
          if (d < minClearance) minClearance = d
        }
        // Slight preference for balanced spread (avoid hugging exact center 0,0)
        const score = minClearance + (rad > 0.22 ? 0.04 : 0)
        if (score > bestScore) {
          bestScore = score
          bestX = x
          bestZ = z
          // Fast-path if completely clear with comfortable margin
          if (minClearance > 0.08) break
        }
      }

      // Compute physical stack height so any touching piece rests cleanly ON TOP of pieces below
      let yLocal = baseYLocal
      for (const p of occupiedAll) {
        const d = Math.hypot(bestX - p.x, bestZ - p.z)
        if (d < (myR + p.r) * 0.96) {
          yLocal = Math.max(yLocal, p.yTop + 0.008)
        }
      }

      const sp: OccupiedSpot = {
        x: bestX,
        z: bestZ,
        r: myR,
        yTop: yLocal + pieceHeight,
      }
      occupiedAll.push(sp)
      groupSpots.push(sp)
      return { x: bestX, z: bestZ, yLocal }
    }

    // 2. Spawn ONLY newly added toppings so existing toppings stay completely still
    for (const { id: entryId, key, isExtra } of desiredEntries) {
      if (activeNames.has(entryId)) continue

      const layerSpec = getToppingLayerTier(key)
      const grp = new THREE.Group()
      grp.name = entryId
      const groupSpots: OccupiedSpot[] = []
      grp.userData = {
        exiting: false,
        baseCheeseY,
        liftedSliceIndex,
        sliceCount,
        tier: layerSpec.tier,
        spots: groupSpots,
      }
      const rand = seededRandom(
        key.length * 197 + key.charCodeAt(0) * 53 + (isExtra ? 911 : 0),
      )

      if (key === "extra_cheese") {
        const count = Math.round((isExtra ? 6 : 8) * portionMult)
        const glbCheese = sceneRefs.current.glbAssets.Topping_extra_cheese
        const mat = new THREE.MeshPhysicalMaterial({
          color: "#fff5da",
          roughness: 0.26,
          clearcoat: 0.55,
          clearcoatRoughness: 0.28,
        })
        const geo = new THREE.SphereGeometry(0.22, 16, 12)
        for (let i = 0; i < count; i++) {
          const spot = findSpot(rand, 0.48, 1.28, layerSpec.yOffset, 0.026, groupSpots)
          const m = glbCheese
            ? glbCheese.clone(true)
            : new THREE.Mesh(geo, mat)
          const yLocal = spot.yLocal
          const resolved = resolveToppingTransform(
            spot.x,
            spot.z,
            baseCheeseY + yLocal,
            liftedSliceIndex,
            sliceCount,
          )
          const sx = glbCheese ? 0.92 + rand() * 0.36 : 1.1 + rand() * 0.45
          const sy = glbCheese ? 0.9 + rand() * 0.3 : 0.14
          const sz = glbCheese ? 0.92 + rand() * 0.36 : 0.9 + rand() * 0.4
          const baseRotY = rand() * Math.PI * 2
          m.scale.set(sx, sy, sz)
          m.position.set(resolved.x, resolved.y + 0.85, resolved.z)
          m.rotation.set(
            resolved.liftEuler.x,
            baseRotY,
            resolved.liftEuler.z,
          )
          m.castShadow = true
          m.receiveShadow = true
          m.userData = {
            mode: "enter",
            baseSpot: { x: spot.x, z: spot.z, yLocal },
            baseRot: { x: 0, y: baseRotY, z: 0 },
            spinOffset: (rand() - 0.5) * 1.8,
            restY: resolved.y,
            targetY: resolved.y,
            startY: m.position.y,
            baseScale: { x: sx, y: sy, z: sz },
            delay: i * 0.025,
            elapsed: 0,
            done: false,
          }
          grp.add(m)
        }
      } else {
        const cfg = TOPPING_CONFIGS[key]
        const rawCount = Math.round(cfg.baseCountM * portionMult)
        const count = Math.max(4, isExtra ? Math.round(rawCount * 0.7) : rawCount)
        const glbPrimary = sceneRefs.current.glbAssets[`Topping_${key}`]
        const glbAlt =
          key === "bell_pepper"
            ? sceneRefs.current.glbAssets.Topping_bell_pepper_red
            : undefined

        const shadowMat = new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
        })
        const shadowGeo = new THREE.PlaneGeometry(cfg.baseSize * 0.84, cfg.baseSize * 0.84)
        shadowGeo.rotateX(-Math.PI / 2)

        const pieceThick = Math.max(0.035, cfg.thickness * 1.45)

        if (glbPrimary) {
          for (let i = 0; i < count; i++) {
            const spot = findSpot(
              rand,
              cfg.minSpacing,
              1.32,
              layerSpec.yOffset,
              pieceThick,
              groupSpots,
            )
            const piece = new THREE.Group()
            const srcMesh = glbAlt && i % 2 === 1 ? glbAlt : glbPrimary
            const meshClone = srcMesh.clone(true)
            meshClone.castShadow = true
            meshClone.receiveShadow = true

            const contactShadow = new THREE.Mesh(shadowGeo, shadowMat)
            contactShadow.position.y = -0.002

            piece.add(contactShadow, meshClone)

            const s = 0.88 + rand() * 0.24
            const szScale = s * (0.94 + rand() * 0.12)
            const baseRotX = (rand() - 0.5) * 0.06
            const baseRotY = rand() * Math.PI * 2
            const baseRotZ = (rand() - 0.5) * 0.06
            const yLocal = spot.yLocal + rand() * 0.004
            const resolved = resolveToppingTransform(
              spot.x,
              spot.z,
              baseCheeseY + yLocal,
              liftedSliceIndex,
              sliceCount,
            )
            piece.scale.set(s, s * 1.15, szScale)
            piece.rotation.set(
              baseRotX + resolved.liftEuler.x,
              baseRotY,
              baseRotZ + resolved.liftEuler.z,
            )
            piece.position.set(resolved.x, resolved.y + 0.85 + rand() * 0.3, resolved.z)
            piece.userData = {
              mode: "enter",
              baseSpot: { x: spot.x, z: spot.z, yLocal },
              baseRot: { x: baseRotX, y: baseRotY, z: baseRotZ },
              spinOffset: (rand() - 0.5) * 2.4,
              restY: resolved.y,
              targetY: resolved.y,
              startY: piece.position.y,
              baseScale: { x: s, y: s * 1.15, z: szScale },
              delay: i * 0.028,
              elapsed: 0,
              done: false,
            }
            grp.add(piece)
          }
        } else {
          let topMat: THREE.MeshPhysicalMaterial
          let sideMat: THREE.MeshStandardMaterial
          let altTopMat: THREE.MeshPhysicalMaterial | null = null
          let altSideMat: THREE.MeshStandardMaterial | null = null

          const loadToppingPair = (fileName: string) => {
            if (!toppingTexCache[fileName]) {
              const cacheBust = "v=20261228b"
              const map = loader.load(`/textures/pizza/${fileName}.png?${cacheBust}`)
              map.colorSpace = THREE.SRGBColorSpace
              map.anisotropy = 8
              const normalMap = loader.load(
                `/textures/pizza/${fileName}_normal.png?${cacheBust}`,
              )
              normalMap.anisotropy = 8
              toppingTexCache[fileName] = { map, normalMap }
            }
            const { map, normalMap } = toppingTexCache[fileName]
            return {
              top: new THREE.MeshPhysicalMaterial({
                map,
                normalMap,
                normalScale: new THREE.Vector2(1.75, 1.75),
                roughness: cfg.roughness,
                clearcoat: cfg.clearcoat,
                clearcoatRoughness: 0.3,
                alphaTest: key === "bell_pepper" ? 0.45 : 0.72,
                side: THREE.DoubleSide,
              }),
              side: new THREE.MeshStandardMaterial({
                map,
                color: key === "bell_pepper" ? "#e8e2dc" : "#9e8170",
                roughness: 0.75,
                alphaTest: key === "bell_pepper" ? 0.48 : 0.75,
                side: THREE.DoubleSide,
              }),
            }
          }

          if (cfg.file) {
            const primary = loadToppingPair(cfg.file)
            topMat = primary.top
            sideMat = primary.side
            if (key === "bell_pepper") {
              const redVariant = loadToppingPair("bell_pepper_red")
              altTopMat = redVariant.top
              altSideMat = redVariant.side
            }
          } else {
            topMat = new THREE.MeshPhysicalMaterial({
              color: cfg.fallbackColor || "#d98276",
              roughness: cfg.roughness,
              clearcoat: cfg.clearcoat,
              side: THREE.DoubleSide,
            })
            sideMat = new THREE.MeshStandardMaterial({
              color: cfg.fallbackColor || "#b56a5e",
              roughness: 0.75,
            })
          }

          const curvedGeo = createCurvedToppingGeometry(cfg.baseSize, cfg.style)

          for (let i = 0; i < count; i++) {
            const spot = findSpot(
              rand,
              cfg.minSpacing,
              1.32,
              layerSpec.yOffset,
              pieceThick,
              groupSpots,
            )
            const piece = new THREE.Group()
            const useAlt = altTopMat !== null && altSideMat !== null && i % 2 === 1
            const pieceTopMat = useAlt ? altTopMat! : topMat
            const pieceSideMat = useAlt ? altSideMat! : sideMat

            const topLayer = new THREE.Mesh(curvedGeo, pieceTopMat)
            topLayer.position.y = cfg.thickness
            topLayer.castShadow = true
            topLayer.receiveShadow = true

            const midLayer = new THREE.Mesh(curvedGeo, pieceSideMat)
            midLayer.position.y = cfg.thickness * 0.5

            const botLayer = new THREE.Mesh(curvedGeo, pieceSideMat)
            botLayer.position.y = 0

            const contactShadow = new THREE.Mesh(shadowGeo, shadowMat)
            contactShadow.position.y = -0.003

            piece.add(contactShadow, botLayer, midLayer, topLayer)

            const s = 0.84 + rand() * 0.28
            const szScale = s * (0.92 + rand() * 0.16)
            const baseRotX = (rand() - 0.5) * 0.1
            const baseRotY = rand() * Math.PI * 2
            const baseRotZ = (rand() - 0.5) * 0.1
            const yLocal = cfg.yOffset + rand() * 0.008
            const resolved = resolveToppingTransform(
              spot.x,
              spot.z,
              baseCheeseY + yLocal,
              liftedSliceIndex,
              sliceCount,
            )
            piece.scale.set(s, 1, szScale)
            piece.rotation.set(
              baseRotX + resolved.liftEuler.x,
              baseRotY,
              baseRotZ + resolved.liftEuler.z,
            )
            piece.position.set(resolved.x, resolved.y + 0.85 + rand() * 0.3, resolved.z)
            piece.userData = {
              mode: "enter",
              baseSpot: { x: spot.x, z: spot.z, yLocal },
              baseRot: { x: baseRotX, y: baseRotY, z: baseRotZ },
              spinOffset: (rand() - 0.5) * 2.2,
              restY: resolved.y,
              targetY: resolved.y,
              startY: piece.position.y,
              baseScale: { x: s, y: 1, z: szScale },
              delay: i * 0.028,
              elapsed: 0,
              done: false,
            }
            grp.add(piece)
          }
        }
      }

      toppingsRoot.add(grp)
    }
  }, [
    productName,
    category,
    crust,
    size,
    toppings,
    liftedSliceIndex,
    blenderPackReady,
    blankCanvasMode,
  ])

  const setCameraView = (preset: "hero" | "top" | "side" | "crust") => {
    setCameraPreset(preset)
    if (preset === "hero") {
      sceneRefs.current.targetCamPos = new THREE.Vector3(0, 4.6, 4.8)
    } else if (preset === "top") {
      sceneRefs.current.targetCamPos = new THREE.Vector3(0, 6.2, 0.25)
    } else if (preset === "side") {
      sceneRefs.current.targetCamPos = new THREE.Vector3(0.2, 0.85, 4.9)
    } else {
      sceneRefs.current.targetCamPos = new THREE.Vector3(2.3, 1.35, 2.2)
    }
  }

  const handleZoom = (factor: number) => {
    const cam = sceneRefs.current.camera
    if (!cam) return
    sceneRefs.current.targetCamPos = null
    cam.position.multiplyScalar(factor)
    cam.position.clampLength(2.0, 8.2)
  }

  if (!webglSupported) {
    return (
      <div className="relative overflow-hidden rounded-2xl border bg-stone-900">
        <img
          src={fallbackImageUrl || "/images/pizza-margherita.svg"}
          alt={productName}
          className={`w-full object-cover ${heightClass}`}
        />
        <div className="bg-black/75 px-4 py-2 text-xs text-amber-200">
          Trình duyệt chưa hỗ trợ WebGL — đang hiển thị ảnh sản phẩm thực tế.
        </div>
      </div>
    )
  }

  const sizeSpec = PIZZA_SIZE_SPECS[size]

  return (
    <div className="relative overflow-hidden rounded-2xl border border-amber-500/20 bg-[radial-gradient(ellipse_at_center,_#2b1810_0%,_#140e0c_60%,_#090706_100%)] shadow-2xl">
      {/* Top Studio Overlay */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
        <Badge className="gap-1 bg-red-600/95 font-semibold text-white shadow">
          <Sparkles className="size-3" />
          {blenderPackReady > 0 ? "Blender 3D PBR" : "Mô hình 3D PBR"}
        </Badge>
        <Badge
          variant="secondary"
          className="border border-white/10 bg-black/65 text-amber-100 backdrop-blur"
        >
          Size {size} ({sizeSpec.diameterCm}cm · {sizeSpec.slices} miếng) ·{" "}
          {crust === "thin"
            ? "Đế mỏng giòn"
            : crust === "thick"
              ? "Đế dày thủ công"
              : crust === "cheese"
                ? "Viền phô mai"
                : "Viền xúc xích"}
        </Badge>
        <Badge
          variant="outline"
          className="border-amber-400/30 bg-black/55 text-[11px] text-amber-200 backdrop-blur"
        >
          {dragToppingMode
            ? "Chế độ kéo topping · Kéo miếng topping tới vị trí bất kỳ"
            : liftedSliceIndex !== null
              ? `Đang giở miếng #${liftedSliceIndex + 1} · Nhấp lại để đặt xuống`
              : "Nhấp miếng bánh để giở · Kéo để xoay 360°"}
        </Badge>
      </div>

      {!isReady && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-stone-950/90 text-amber-200">
          <Flame className="size-7 animate-pulse text-orange-500" />
          <p className="text-xs font-medium">
            Đang tải mô hình 3D &amp; vật liệu PBR độ phân giải cao...
          </p>
        </div>
      )}

      {/* 3D WebGL Canvas */}
      <div
        ref={containerRef}
        data-testid="pizza-3d-canvas"
        className={`w-full cursor-grab active:cursor-grabbing ${heightClass}`}
      />

      {/* Interactive Camera & Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/60 px-3 py-2 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant={cameraPreset === "top" ? "default" : "ghost"}
            className={`h-7 px-2 text-xs ${cameraPreset === "top" ? "bg-red-600 text-white hover:bg-red-700" : "text-stone-200 hover:bg-white/15"}`}
            onClick={() => setCameraView("top")}
          >
            <Layers className="mr-1 size-3.5" />
            Trên xuống
          </Button>
          <Button
            type="button"
            size="sm"
            variant={cameraPreset === "hero" ? "default" : "ghost"}
            className={`h-7 px-2 text-xs ${cameraPreset === "hero" ? "bg-red-600 text-white hover:bg-red-700" : "text-stone-200 hover:bg-white/15"}`}
            onClick={() => setCameraView("hero")}
          >
            <Eye className="mr-1 size-3.5" />
            Góc 45°
          </Button>
          <Button
            type="button"
            size="sm"
            variant={cameraPreset === "side" ? "default" : "ghost"}
            className={`h-7 px-2 text-xs ${cameraPreset === "side" ? "bg-red-600 text-white hover:bg-red-700" : "text-stone-200 hover:bg-white/15"}`}
            onClick={() => setCameraView("side")}
          >
            <MoveHorizontal className="mr-1 size-3.5" />
            Góc ngang
          </Button>
          <Button
            type="button"
            size="sm"
            variant={cameraPreset === "crust" ? "default" : "ghost"}
            className={`h-7 px-2 text-xs ${cameraPreset === "crust" ? "bg-red-600 text-white hover:bg-red-700" : "text-stone-200 hover:bg-white/15"}`}
            onClick={() => setCameraView("crust")}
          >
            Cận cảnh
          </Button>
          <Button
            type="button"
            size="sm"
            variant={liftedSliceIndex !== null ? "secondary" : "ghost"}
            className={`h-7 px-2 text-xs ${liftedSliceIndex !== null ? "bg-amber-500 text-stone-950 hover:bg-amber-400" : "text-amber-200 hover:bg-white/15"}`}
            onClick={() => {
              setDragToppingMode(false)
              setLiftedSliceIndex((prev) =>
                prev === null
                  ? 1
                  : prev + 1 < sizeSpec.slices
                    ? prev + 1
                    : null,
              )
            }}
            title="Giở từng miếng bánh kèm kéo sợi phô mai"
          >
            <Hand className="mr-1 size-3.5" />
            {liftedSliceIndex !== null
              ? `Miếng #${liftedSliceIndex + 1}/${sizeSpec.slices}`
              : "Giở miếng"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={dragToppingMode ? "secondary" : "ghost"}
            className={`h-7 px-2 text-xs ${dragToppingMode ? "bg-emerald-500 text-stone-950 hover:bg-emerald-400" : "text-stone-200 hover:bg-white/15"}`}
            onClick={() => {
              setDragToppingMode((v) => !v)
              if (!dragToppingMode) {
                setCameraView("top")
                setLiftedSliceIndex(null)
              }
            }}
            title="Kéo thả tự do vị trí từng miếng topping trên mặt bánh"
          >
            <Move className="mr-1 size-3.5" />
            {dragToppingMode ? "Đang kéo topping" : "Kéo topping"}
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 text-stone-200 hover:bg-white/15"
            onClick={() => handleZoom(0.84)}
            title="Phóng to"
          >
            <ZoomIn className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 text-stone-200 hover:bg-white/15"
            onClick={() => handleZoom(1.18)}
            title="Thu nhỏ"
          >
            <ZoomOut className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-stone-200 hover:bg-white/15"
            onClick={() => {
              setCameraView("top")
              setLiftedSliceIndex(null)
              setAutoRotate(true)
            }}
            title="Đưa về góc nhìn thẳng từ trên xuống"
          >
            <Home className="mr-1 size-3" />
            Đặt lại
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={
              autoRotate
                ? "h-7 bg-white px-2.5 text-xs font-semibold text-stone-950 hover:bg-stone-200 hover:text-stone-950"
                : "h-7 bg-white/10 px-2.5 text-xs font-medium text-stone-100 hover:bg-white/20 hover:text-white"
            }
            onClick={() => setAutoRotate((v) => !v)}
          >
            <RotateCcw className="mr-1 size-3" />
            {autoRotate ? "Đang xoay" : "Tự xoay"}
          </Button>
        </div>
      </div>
    </div>
  )
}
