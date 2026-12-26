export function Footer() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="border-t py-4 px-6">
      <div className="flex flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
        <p className="text-muted-foreground text-sm">
          Unopizza — Hybrid O2O &amp; E-Commerce Pizza Marketplace ©{" "}
          {currentYear}
        </p>
        <p className="text-muted-foreground text-xs">
          Môi trường học thuật &amp; Thanh toán Sandbox — Không phát sinh giao
          dịch thật.
        </p>
      </div>
    </footer>
  )
}
