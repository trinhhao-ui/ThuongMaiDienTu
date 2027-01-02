import { Flame } from "lucide-react"

export function FreshlyBakedSeal({
  className = "size-20",
  variant = "light",
}: {
  className?: string
  variant?: "light" | "dark"
}) {
  const stroke = variant === "dark" ? "#FFF4E5" : "#922820"
  const accent = variant === "dark" ? "#F4C27F" : "#D9362B"

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 120 120"
        className="uno-stamp-spin h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <path
            id="uno-seal-circle"
            d="M 60, 60 m -42, 0 a 42,42 0 1,1 84,0 a 42,42 0 1,1 -84,0"
          />
        </defs>
        <circle
          cx="60"
          cy="60"
          r="54"
          fill="none"
          stroke={stroke}
          strokeWidth="1.5"
          strokeDasharray="4 4"
          opacity="0.55"
        />
        <circle
          cx="60"
          cy="60"
          r="32"
          fill="none"
          stroke={accent}
          strokeWidth="1.2"
          opacity="0.65"
        />
        <text
          fill={stroke}
          fontSize="10.5"
          fontWeight="800"
          letterSpacing="2.4"
        >
          <textPath href="#uno-seal-circle" startOffset="0%">
            FRESHLY BAKED • UNOPIZZA • CRAFT KITCHEN •
          </textPath>
        </text>
      </svg>
      <div
        className="absolute flex size-9 items-center justify-center rounded-full shadow-sm"
        style={{
          backgroundColor: variant === "dark" ? "#D9362B" : "#FFF4E5",
          color: variant === "dark" ? "#FFFFFF" : "#D9362B",
          border: `1.5px solid ${accent}`,
        }}
      >
        <Flame className="size-4" />
      </div>
    </div>
  )
}

export function PizzaSlicePattern({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1440 48"
      fill="none"
      preserveAspectRatio="none"
      className={`block h-6 w-full sm:h-8 ${className}`}
      aria-hidden="true"
    >
      <path
        d="M0 48V24C240 -8 480 -8 720 24C960 56 1200 56 1440 24V48H0Z"
        fill="currentColor"
      />
    </svg>
  )
}
