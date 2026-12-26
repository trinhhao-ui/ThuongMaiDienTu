import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { expect, type Page, test } from "@playwright/test"

test.use({ storageState: { cookies: [], origins: [] } })

function resolveVnpayHashSecret(): string {
  if (process.env.VNPAY_HASH_SECRET?.trim()) {
    return process.env.VNPAY_HASH_SECRET.trim()
  }
  const envPath = path.resolve(process.cwd(), "..", ".env")
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
      const match = line.match(/^\s*VNPAY_HASH_SECRET\s*=\s*(.*)\s*$/)
      if (match?.[1]?.trim()) {
        return match[1].trim().replace(/^["']|["']$/g, "")
      }
    }
  }
  return "UNOPIZZA_SANDBOX_SECRET_KEY_123456"
}

function signVnpayQuery(
  params: Record<string, string>,
  secret: string,
): string {
  const hashData = Object.entries(params)
    .filter(
      ([k, v]) =>
        k !== "vnp_SecureHash" && k !== "vnp_SecureHashType" && v !== "",
    )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%20/g, "+")}`)
    .join("&")
  const secureHash = crypto
    .createHmac("sha512", secret)
    .update(hashData, "utf-8")
    .digest("hex")
  return `${hashData}&vnp_SecureHash=${secureHash}`
}

async function loginAs(page: Page, email: string, password: string) {
  await page.goto("/login")
  await page.getByTestId("email-input").fill(email)
  await page.getByTestId("password-input").fill(password)
  await page.getByRole("button", { name: "Đăng nhập" }).click()
  await page.waitForURL("/")
  await expect(page.getByText("Cửa hàng Pizza & Đối tác DIY")).toBeVisible()
}

async function logout(page: Page) {
  await page.getByTestId("user-menu").click()
  await page.getByRole("menuitem", { name: "Đăng xuất" }).click()
  await page.waitForURL("/login")
}

async function clearMyCarts(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem("access_token"))
  for (const cartType of ["INSTANT", "STANDARD"]) {
    const res = await page.request.delete(`/api/v1/carts/${cartType}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.ok()).toBeTruthy()
  }
  await page.reload()
  await expect(page.getByText("Cửa hàng Pizza & Đối tác DIY")).toBeVisible()
}

test.describe("Unopizza Live E2E Verification", () => {
  test.describe.configure({ mode: "serial" })

  test("Customer, Merchant, and Admin end-to-end flows with zero runtime/network errors", async ({
    page,
  }) => {
    test.setTimeout(120_000)

    const consoleErrors: string[] = []
    const pageErrors: string[] = []
    const failedResponses: string[] = []

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text())
      }
    })
    page.on("pageerror", (err) => {
      pageErrors.push(err.message)
    })
    page.on("response", (res) => {
      if (res.status() >= 400) {
        failedResponses.push(
          `${res.status()} ${res.request().method()} ${res.url()}`,
        )
      }
    })

    // ------------------------------------------------------------------
    // 1. CUSTOMER FLOW
    // ------------------------------------------------------------------
    await loginAs(page, "customer@unopizza.vn", "Password123!")
    await clearMyCarts(page)

    // 1a. AI Semantic Search
    await page
      .getByPlaceholder(
        "Mô tả món bạn muốn ăn (vd: pizza phô mai không cay cho bé)...",
      )
      .fill("pizza không cay cho trẻ con")
    await page.getByRole("button", { name: "Tìm AI" }).click()
    await expect(
      page.getByText(/Kết quả ngữ nghĩa cho .*pizza không cay cho trẻ con/),
    ).toBeVisible()
    await expect(page.getByText(/Phù hợp \d+%/).first()).toBeVisible()

    // 1b. Store Browse -> Napoli Woodfire Pizzeria
    const napoliCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Napoli Woodfire Pizzeria" })
      .filter({ has: page.getByRole("link", { name: "Vào thực đơn" }) })
      .first()
    await expect(napoliCard).toBeVisible()
    await napoliCard.getByRole("link", { name: "Vào thực đơn" }).click()
    await expect(page).toHaveURL(/\/stores\//)
    const napoliUrl = page.url()
    await expect(
      page.getByText("Napoli Woodfire Pizzeria", { exact: true }),
    ).toBeVisible()
    await expect(page.getByText("Gợi ý Cross-sell từ quán này")).toBeVisible()

    // 1c. Pizza Configurator Half-and-Half + Cross-sell into STANDARD cart
    const margheritaCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Pizza Margherita Phô Mai Tươi" })
      .first()
    await margheritaCard.getByRole("button", { name: "Tùy biến & Đặt" }).click()

    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await expect(
      dialog.getByText("Ghép Half-and-Half (2 nửa vị)"),
    ).toBeVisible()

    // Enable Half-and-Half and pick Pizza Pepperoni Cổ Điển (195.000 ₫ > 165.000 ₫)
    await dialog.getByRole("checkbox").first().click()
    const halfSelect = dialog.locator("select")
    await expect(halfSelect).toBeVisible()
    const peppOptionValue = await halfSelect
      .locator("option", { hasText: "Pizza Pepperoni Cổ Điển" })
      .getAttribute("value")
    expect(peppOptionValue).toBeTruthy()
    await halfSelect.selectOption(peppOptionValue!)
    await expect(
      dialog.getByRole("button", {
        name: /Thêm vào Giỏ Giao Ngay · 195\.000/,
      }),
    ).toBeVisible()

    // Click Cross-sell inside configurator -> pushes into STANDARD cart
    await dialog
      .getByRole("button", { name: "Giỏ Nguyên Liệu" })
      .first()
      .click()
    await expect(
      page.getByText("Đã thêm vào Giỏ Nguyên Liệu & DIY (STANDARD)!"),
    ).toBeVisible()

    // Add Half-and-Half pizza to INSTANT cart
    await dialog.getByRole("button", { name: /Thêm vào Giỏ Giao Ngay/ }).click()
    await expect(dialog).not.toBeVisible()

    // 1d. Dual Cart Drawer check (1 INSTANT + 1 STANDARD = badge 2)
    await page.getByRole("button", { name: /2 Giỏ hàng/ }).click()
    const sheet = page.getByRole("dialog")
    await expect(sheet).toBeVisible()
    await expect(
      sheet.getByRole("tab", { name: "Giao Ngay (1)" }),
    ).toBeVisible()
    await expect(
      sheet.getByRole("tab", { name: "DIY & Xốt (1)" }),
    ).toBeVisible()
    await expect(
      sheet.getByText(
        "Pizza Margherita Phô Mai Tươi / ½ Pizza Pepperoni Cổ Điển",
      ),
    ).toBeVisible()

    // Verify STANDARD cart tab independently holds the cross-sell item
    await sheet.getByRole("tab", { name: "DIY & Xốt (1)" }).click()
    await expect(
      sheet.getByRole("button", { name: "Thanh toán Nguyên Liệu & DIY" }),
    ).toBeVisible()

    // Switch back to INSTANT tab and go to Checkout
    await sheet.getByRole("tab", { name: "Giao Ngay (1)" }).click()
    await sheet.getByRole("button", { name: "Thanh toán Giao Ngay" }).click()
    await expect(page).toHaveURL(/\/checkout\?type=INSTANT/)

    // 1e. Checkout + Address Book Management + Dynamic 3PL Quote + Decree 13 Notice + Mock Payment
    await expect(page.getByText("Thông báo Sandbox học thuật")).toBeVisible()
    await expect(
      page.getByText("Bảo vệ dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP)"),
    ).toBeVisible()
    await expect(
      page.getByText(
        /1x Pizza Margherita Phô Mai Tươi \/ ½ Pizza Pepperoni Cổ Điển/,
      ),
    ).toBeVisible()

    // Address Book: add a Quận 3 address -> dynamic AhaMove fee recalculates -> then clean up
    await page.getByRole("button", { name: "Thêm địa chỉ mới" }).click()
    const addrDialog = page.getByRole("dialog")
    await expect(addrDialog).toBeVisible()
    await addrDialog.getByPlaceholder("vd: Trần Gia Bảo").fill("Trần E2E")
    await addrDialog.getByPlaceholder("vd: 0909123456").fill("0909333444")
    await addrDialog.getByPlaceholder("vd: 45 Võ Văn Tần").fill("45 Võ Văn Tần")
    await addrDialog.getByPlaceholder("vd: Quận 3").fill("Quận 3")
    await addrDialog.getByRole("button", { name: "Lưu địa chỉ" }).click()
    await expect(addrDialog).not.toBeVisible()
    await expect(page.getByText(/AhaMove Express · 25\.000/)).toBeVisible()

    // Delete temporary E2E address and switch back to default Quận 1 address
    const tempAddrCard = page
      .locator("div.rounded-lg.border")
      .filter({ hasText: "Trần E2E" })
      .first()
    await tempAddrCard.getByRole("button", { name: "Xóa" }).click()
    await expect(
      page.getByText("Đã xóa địa chỉ khỏi sổ địa chỉ!"),
    ).toBeVisible()
    await page
      .locator("button")
      .filter({ hasText: "120 Nguyễn Huệ" })
      .first()
      .click()
    await expect(page.getByText(/AhaMove Express · 18\.000/)).toBeVisible()

    await page
      .getByPlaceholder("Mã giảm giá riêng của quán (vd: NAPOLI15)")
      .fill("NAPOLI15")
    await page.getByRole("button", { name: "Kiểm tra" }).first().click()
    await expect(page.getByText(/Ước tính giảm voucher quán/)).toBeVisible()

    await page.getByRole("button", { name: "Xác nhận đặt hàng" }).click()
    await expect(page).toHaveURL(/\/orders/)
    await expect(page.getByText("Đơn hàng của tôi").first()).toBeVisible()
    await expect(page.getByText("Chờ xác nhận").first()).toBeVisible()
    await expect(page.getByTestId("order-stepper").first()).toBeVisible()

    // Confirm Dual Cart isolation: INSTANT is now 0 while STANDARD cross-sell item remains 1
    await page.getByRole("button", { name: /2 Giỏ hàng/ }).click()
    const sheetAfter = page.getByRole("dialog")
    await expect(
      sheetAfter.getByRole("tab", { name: "Giao Ngay (0)" }),
    ).toBeVisible()
    await expect(
      sheetAfter.getByRole("tab", { name: "DIY & Xốt (1)" }),
    ).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(sheetAfter).not.toBeVisible()

    await logout(page)

    // ------------------------------------------------------------------
    // 2. MERCHANT FLOW (1440px zero overflow + 3PL AhaMove Dispatch + Mock Webhook)
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 1440, height: 900 })
    await loginAs(page, "napoli@unopizza.vn", "Password123!")
    await page.getByRole("link", { name: "Kênh Người Bán" }).click()
    await expect(page).toHaveURL("/merchant")
    await expect(
      page.getByRole("heading", { name: "Napoli Woodfire Pizzeria" }),
    ).toBeVisible()
    await expect(page.getByText("Thực nhận Merchant (Payout)")).toBeVisible()

    // Verify ZERO horizontal overflow at 1440x900
    const overflowMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }))
    expect(
      overflowMetrics.scrollWidth,
      `Merchant page overflowed horizontally at 1440px: ${JSON.stringify(overflowMetrics)}`,
    ).toBeLessThanOrEqual(overflowMetrics.innerWidth)

    // Transition PENDING -> PREPARING -> Dispatch AhaMove -> Mock Webhook PICKED_UP -> DELIVERED (COMPLETED)
    const pendingRow = page
      .locator("tbody tr")
      .filter({ hasText: "INSTANT" })
      .filter({ hasText: "Chờ xác nhận" })
      .first()
    await expect(pendingRow).toBeVisible()
    await expect(pendingRow).toContainText("/ ½ Pizza Pepperoni Cổ Điển")
    await expect(pendingRow).toContainText("Size M (9 inch)")
    const subOrderShortId = (
      await pendingRow.locator("td").first().innerText()
    ).trim()
    await pendingRow.getByRole("button", { name: "→ Đang nướng bánh" }).click()
    await expect(
      page.getByText("Đã cập nhật trạng thái đơn hàng!").first(),
    ).toBeVisible()

    const trackedRow = page
      .locator("tbody tr")
      .filter({ hasText: subOrderShortId })
      .first()
    await expect(trackedRow.getByText("Đang nướng bánh")).toBeVisible()

    // Call 3PL AhaMove Dispatch
    await trackedRow.getByRole("button", { name: "Gọi AhaMove" }).click()
    await expect(trackedRow.getByText("Đang giao hàng")).toBeVisible()
    await expect(trackedRow.getByText(/AHA-/)).toBeVisible()

    // Simulate Driver Webhook: PICKED_UP -> DELIVERED
    await trackedRow
      .getByRole("button", { name: "Webhook: Đã lấy hàng" })
      .click()
    await expect(trackedRow.getByText("Tài xế đã lấy hàng")).toBeVisible()

    await trackedRow
      .getByRole("button", { name: "Webhook: Giao thành công" })
      .click()
    await expect(trackedRow.getByText("Hoàn thành")).toBeVisible()

    // Verify Merchant Menu & Ledger tabs render cleanly
    await page.getByRole("tab", { name: /Menu & Tồn kho/ }).click()
    await expect(page.getByText("Thêm sản phẩm mới")).toBeVisible()
    await page.getByRole("tab", { name: /Lịch sử Đối soát/ }).click()
    await expect(page.getByText("Lịch sử Đối soát")).toBeVisible()

    await logout(page)

    // ------------------------------------------------------------------
    // 2b. CUSTOMER ORDERS: STEPPER + 3PL SHIPMENT CARD + REVIEW + 1-CLICK REORDER
    // ------------------------------------------------------------------
    await loginAs(page, "customer@unopizza.vn", "Password123!")
    await page.getByRole("link", { name: "Đơn hàng của tôi" }).click()
    await expect(page).toHaveURL("/orders")
    await expect(page.getByTestId("order-stepper").first()).toBeVisible()
    await expect(page.getByTestId("shipment-card").first()).toBeVisible()
    await expect(page.getByText(/AHA-/).first()).toBeVisible()

    const reviewText = `Bánh E2E Half-and-Half xuất sắc ${Date.now()}`
    await page.getByRole("button", { name: "Đánh giá" }).first().click()
    const reviewDialog = page.getByRole("dialog")
    await expect(reviewDialog).toBeVisible()
    await reviewDialog
      .getByPlaceholder("Bánh nóng giòn, giao hàng nhanh...")
      .fill(reviewText)
    await reviewDialog.getByRole("button", { name: "Gửi đánh giá" }).click()
    await expect(page.getByText("Cảm ơn bạn đã gửi đánh giá!")).toBeVisible()

    // 1-click Re-order into INSTANT cart -> lands on /checkout?type=INSTANT
    await page.getByRole("button", { name: "Đặt lại đơn" }).first().click()
    await expect(page).toHaveURL(/\/checkout\?type=INSTANT/)
    await expect(page.getByText(/Pizza Margherita Phô Mai Tươi/)).toBeVisible()

    // Navigate to Napoli store page and confirm the review appears immediately
    await page.goto(napoliUrl)
    await page.getByRole("tab", { name: /Đánh giá/ }).click()
    await expect(page.getByText(reviewText)).toBeVisible()

    await logout(page)

    // ------------------------------------------------------------------
    // 3. ADMIN FLOW (GMV + Cancel Reasons Breakdown + 3PL Shipments Monitor)
    // ------------------------------------------------------------------
    await loginAs(page, "admin@unopizza.vn", "Password123!")
    await page.getByRole("link", { name: "Quản trị Sàn" }).click()
    await expect(page).toHaveURL("/admin")
    await expect(
      page.getByRole("heading", { name: "Quản trị Sàn Unopizza" }),
    ).toBeVisible()
    await expect(
      page.getByText("GMV hoàn thành (sau voucher quán)"),
    ).toBeVisible()
    await expect(page.getByText("Sai lệch đối soát / Tỷ lệ hủy")).toBeVisible()
    await expect(page.getByText("Thống kê lý do hủy đơn")).toBeVisible()
    await expect(
      page.getByText("Giám sát Đơn hàng & Vận đơn 3PL gần nhất"),
    ).toBeVisible()

    // Check Store List tab
    await page.getByRole("tab", { name: /Duyệt Gian hàng/ }).click()
    await expect(page.getByText("Napoli Woodfire Pizzeria")).toBeVisible()
    await expect(page.getByText("Saigon Craft Pizza & DIY")).toBeVisible()
    await expect(page.getByText("Rome Artisan Kitchen")).toBeVisible()

    // Check Vouchers & Users tabs render cleanly
    await page.getByRole("tab", { name: /Voucher Sàn/ }).click()
    await expect(page.getByText("UNOPIZZA30K")).toBeVisible()
    await page.getByRole("tab", { name: "Tài khoản" }).click()
    await expect(page.getByText("admin@unopizza.vn").first()).toBeVisible()

    // Assert zero console, uncaught page, or HTTP >= 400 errors across the entire run
    expect(
      consoleErrors,
      `Console errors:\n${consoleErrors.join("\n")}`,
    ).toEqual([])
    expect(pageErrors, `Page errors:\n${pageErrors.join("\n")}`).toEqual([])
    expect(
      failedResponses,
      `Failed HTTP responses:\n${failedResponses.join("\n")}`,
    ).toEqual([])
  })

  test("Multi-store STANDARD split checkout, voucher preview reset, cancel, INSTANT replace_cart, and VNPay return", async ({
    page,
  }) => {
    test.setTimeout(120_000)

    const consoleErrors: string[] = []
    const pageErrors: string[] = []
    const unexpectedFailedResponses: string[] = []
    let allowIntentionalCartConflict = false

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        // Ignore browser-logged 400 from the intentional cross-store conflict probe
        if (allowIntentionalCartConflict && msg.text().includes("400")) {
          return
        }
        consoleErrors.push(msg.text())
      }
    })
    page.on("pageerror", (err) => {
      pageErrors.push(err.message)
    })
    page.on("response", (res) => {
      if (res.status() >= 400) {
        if (
          allowIntentionalCartConflict &&
          res.status() === 400 &&
          res.url().includes("/api/v1/carts/items")
        ) {
          return
        }
        unexpectedFailedResponses.push(
          `${res.status()} ${res.request().method()} ${res.url()}`,
        )
      }
    })

    await loginAs(page, "customer@unopizza.vn", "Password123!")
    await clearMyCarts(page)

    // 1. Add STANDARD items from TWO different stores (Napoli + Saigon Craft)
    const napoliCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Napoli Woodfire Pizzeria" })
      .filter({ has: page.getByRole("link", { name: "Vào thực đơn" }) })
      .first()
    await napoliCard.getByRole("link", { name: "Vào thực đơn" }).click()
    await page.getByRole("tab", { name: /Nguyên Liệu & DIY Kit/ }).click()
    await page
      .getByRole("button", { name: "Thêm Giỏ Nguyên Liệu" })
      .first()
      .click()
    await expect(
      page.getByText("Đã thêm vào Giỏ Nguyên Liệu & DIY (STANDARD)!").first(),
    ).toBeVisible()

    // Also add 1 INSTANT pizza from Napoli to test cross-store conflict later
    await page.getByRole("tab", { name: /Pizza Tươi Giao Ngay/ }).click()
    await page.getByRole("button", { name: "Tùy biến & Đặt" }).first().click()
    const napoliDialog = page.getByRole("dialog")
    await napoliDialog
      .getByRole("button", { name: /Thêm vào Giỏ Giao Ngay/ })
      .click()
    await expect(napoliDialog).not.toBeVisible()

    // Navigate to Saigon Craft Pizza & DIY
    await page.goto("/")
    const craftCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Saigon Craft Pizza & DIY" })
      .filter({ has: page.getByRole("link", { name: "Vào thực đơn" }) })
      .first()
    await craftCard.getByRole("link", { name: "Vào thực đơn" }).click()
    await expect(
      page.getByText("Saigon Craft Pizza & DIY", { exact: true }),
    ).toBeVisible()

    // Add STANDARD item from Saigon Craft (>= 120k so CRAFT20K store voucher applies)
    await page.getByRole("tab", { name: /Nguyên Liệu & DIY Kit/ }).click()
    const diyBoxCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Hộp DIY Tự Làm Pizza Gia Đình (2 bánh)" })
      .first()
    await diyBoxCard
      .getByRole("button", { name: "Thêm Giỏ Nguyên Liệu" })
      .click()
    await expect(
      page.getByText("Đã thêm vào Giỏ Nguyên Liệu & DIY (STANDARD)!").first(),
    ).toBeVisible()

    // 2. Test INSTANT cross-store conflict banner -> replace_cart=true
    await page.getByRole("tab", { name: /Pizza Tươi Giao Ngay/ }).click()
    await page.getByRole("button", { name: "Tùy biến & Đặt" }).first().click()
    const craftDialog = page.getByRole("dialog")
    allowIntentionalCartConflict = true
    await craftDialog
      .getByRole("button", { name: /Thêm vào Giỏ Giao Ngay/ })
      .click()
    await expect(
      craftDialog.getByRole("button", {
        name: "Xóa giỏ quán cũ & thêm bánh này",
      }),
    ).toBeVisible()
    allowIntentionalCartConflict = false
    await craftDialog
      .getByRole("button", { name: "Xóa giỏ quán cũ & thêm bánh này" })
      .click()
    await expect(craftDialog).not.toBeVisible()

    // 3. Multi-store STANDARD checkout + dynamic GHN quotes + voucher preview reset + stacking
    await page.goto("/checkout?type=STANDARD")
    await expect(page.getByText("Napoli Woodfire Pizzeria")).toBeVisible()
    await expect(page.getByText("Saigon Craft Pizza & DIY")).toBeVisible()
    await expect(page.getByText(/Giao Hàng Nhanh \(GHN\) · /)).toHaveCount(2)

    // Preview platform voucher, then clear input and confirm stale preview disappears
    const platInput = page.getByPlaceholder("Mã voucher sàn (vd: UNOPIZZA30K)")
    await platInput.fill("UNOPIZZA30K")
    await page.getByRole("button", { name: "Kiểm tra" }).last().click()
    await expect(page.getByText("Ước tính giảm voucher sàn")).toBeVisible()
    await platInput.fill("")
    await expect(page.getByText("Ước tính giảm voucher sàn")).not.toBeVisible()

    // Stack CRAFT20K store voucher + UNOPIZZA30K platform voucher
    const craftStoreCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Saigon Craft Pizza & DIY" })
      .first()
    await craftStoreCard
      .getByPlaceholder("Mã giảm giá riêng của quán (vd: NAPOLI15)")
      .fill("CRAFT20K")
    await craftStoreCard.getByRole("button", { name: "Kiểm tra" }).click()
    await expect(page.getByText("Ước tính giảm voucher quán")).toBeVisible()

    await platInput.fill("UNOPIZZA30K")
    await page.getByRole("button", { name: "Kiểm tra" }).last().click()
    await expect(page.getByText("Ước tính giảm voucher sàn")).toBeVisible()

    await page.getByRole("button", { name: "Xác nhận đặt hàng" }).click()
    await expect(page).toHaveURL(/\/orders/)
    await expect(
      page.getByText("Đặt hàng thành công (2 đơn con)!"),
    ).toBeVisible()

    // 4. Customer cancels a PENDING sub-order via Cancel Reason Modal from /orders
    const firstOrderCard = page.locator('[data-slot="card"]').first()
    await firstOrderCard
      .getByRole("button", { name: "Hủy đơn" })
      .first()
      .click()
    const cancelDialog = page.getByRole("dialog")
    await expect(cancelDialog).toBeVisible()
    await cancelDialog
      .getByPlaceholder("Nhập chi tiết lý do hủy đơn...")
      .fill("Thay đổi kế hoạch nấu ăn tại nhà")
    await cancelDialog.getByRole("button", { name: "Xác nhận hủy đơn" }).click()
    await expect(
      page.getByText("Đã hủy đơn con (tồn kho & voucher đã được hoàn trả)"),
    ).toBeVisible()
    await expect(
      firstOrderCard.getByText(/Thay đổi kế hoạch nấu ăn tại nhà/),
    ).toBeVisible()

    // 5. VNPay Return Callback Page (/payment/vnpay-return) with real HMAC-SHA512 signature
    const token = await page.evaluate(() =>
      localStorage.getItem("access_token"),
    )
    const checkoutRes = await page.request.post("/api/v1/orders/checkout", {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        fulfillment_type: "INSTANT",
        payment_method: "VNPAY",
        shipping_address: {
          recipient_name: "Nguyễn Minh Anh",
          phone: "0908889999",
          address_line: "120 Nguyễn Huệ",
          district: "Quận 1",
          city: "TP.HCM",
        },
      },
    })
    expect(checkoutRes.status()).toBe(201)
    const vnpOrder = (await checkoutRes.json()) as {
      payment_txn_ref: string
      grand_total: number
    }
    const signedQuery = signVnpayQuery(
      {
        vnp_TxnRef: vnpOrder.payment_txn_ref,
        vnp_Amount: String(vnpOrder.grand_total * 100),
        vnp_ResponseCode: "00",
        vnp_TransactionStatus: "00",
      },
      resolveVnpayHashSecret(),
    )
    await page.goto(`/payment/vnpay-return?${signedQuery}`)
    await expect(
      page.getByText(
        `Thanh toán thành công: PAID (${vnpOrder.payment_txn_ref})`,
      ),
    ).toBeVisible()

    // Click back to /orders and confirm cache was invalidated -> shows PAID immediately
    await page.getByRole("link", { name: "Xem danh sách đơn hàng" }).click()
    await expect(page).toHaveURL("/orders")
    const vnpOrderCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: vnpOrder.payment_txn_ref })
      .first()
    await expect(vnpOrderCard.getByText("Đã thanh toán")).toBeVisible()

    expect(
      consoleErrors,
      `Console errors:\n${consoleErrors.join("\n")}`,
    ).toEqual([])
    expect(pageErrors, `Page errors:\n${pageErrors.join("\n")}`).toEqual([])
    expect(
      unexpectedFailedResponses,
      `Unexpected failed HTTP responses:\n${unexpectedFailedResponses.join("\n")}`,
    ).toEqual([])
  })
})
