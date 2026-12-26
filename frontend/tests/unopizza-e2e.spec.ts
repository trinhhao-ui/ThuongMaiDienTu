import { expect, type Page, test } from "@playwright/test"

test.use({ storageState: { cookies: [], origins: [] } })

async function loginAs(page: Page, email: string, password: string) {
  await page.goto("/login")
  await page.getByTestId("email-input").fill(email)
  await page.getByTestId("password-input").fill(password)
  await page.getByRole("button", { name: "Log In" }).click()
  await page.waitForURL("/")
  await expect(page.getByText("Cửa hàng Pizza & Đối tác DIY")).toBeVisible()
}

async function logout(page: Page) {
  await page.getByTestId("user-menu").click()
  await page.getByRole("menuitem", { name: "Log Out" }).click()
  await page.waitForURL("/login")
}

test.describe("Unopizza Live E2E Verification", () => {
  test("Customer, Merchant, and Admin end-to-end flows with zero runtime/network errors", async ({
    page,
  }) => {
    test.setTimeout(90_000)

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

    // Ensure clean starting carts so E2E is repeatable across runs
    const token = await page.evaluate(() =>
      localStorage.getItem("access_token"),
    )
    for (const cartType of ["INSTANT", "STANDARD"]) {
      const res = await page.request.delete(`/api/v1/carts/${cartType}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      expect(res.ok()).toBeTruthy()
    }
    await page.reload()
    await expect(page.getByText("Cửa hàng Pizza & Đối tác DIY")).toBeVisible()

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
    await expect(page.getByText(/Match \d+%/).first()).toBeVisible()

    // 1b. Store Browse -> Napoli Woodfire Pizzeria
    const napoliCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Napoli Woodfire Pizzeria" })
      .filter({ has: page.getByRole("link", { name: "Vào thực đơn" }) })
      .first()
    await expect(napoliCard).toBeVisible()
    await napoliCard.getByRole("link", { name: "Vào thực đơn" }).click()
    await expect(page).toHaveURL(/\/stores\//)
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

    // 1e. Checkout + Store Voucher Preview + Mock Payment
    await expect(page.getByText("Thông báo Sandbox học thuật")).toBeVisible()
    await expect(
      page.getByText(
        /1x Pizza Margherita Phô Mai Tươi \/ ½ Pizza Pepperoni Cổ Điển/,
      ),
    ).toBeVisible()

    await page
      .getByPlaceholder("Mã giảm giá riêng của quán (vd: NAPOLI15)")
      .fill("NAPOLI15")
    await page.getByRole("button", { name: "Kiểm tra" }).first().click()
    await expect(page.getByText(/Ước tính giảm voucher quán/)).toBeVisible()

    await page.getByRole("button", { name: "Xác nhận đặt hàng" }).click()
    await expect(page).toHaveURL(/\/orders/)
    await expect(page.getByText("Đơn hàng của tôi").first()).toBeVisible()
    await expect(page.getByText("Chờ xác nhận").first()).toBeVisible()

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
    // 2. MERCHANT FLOW
    // ------------------------------------------------------------------
    await loginAs(page, "napoli@unopizza.vn", "Password123!")
    await page.getByRole("link", { name: "Kênh Người Bán" }).click()
    await expect(page).toHaveURL("/merchant")
    await expect(
      page.getByRole("heading", { name: "Napoli Woodfire Pizzeria" }),
    ).toBeVisible()
    await expect(page.getByText("Thực nhận Merchant (Payout)")).toBeVisible()

    // Transition the newly created PENDING INSTANT sub-order -> PREPARING -> DELIVERING -> COMPLETED
    const pendingRow = page
      .locator("tbody tr")
      .filter({ hasText: "INSTANT" })
      .filter({ hasText: "Chờ xác nhận" })
      .first()
    await expect(pendingRow).toBeVisible()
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
    await trackedRow.getByRole("button", { name: "→ Đang giao hàng" }).click()
    await expect(trackedRow.getByText("Đang giao hàng")).toBeVisible()

    await trackedRow.getByRole("button", { name: "→ Hoàn thành" }).click()
    await expect(trackedRow.getByText("Hoàn thành")).toBeVisible()

    // Verify Merchant Menu & Ledger tabs render cleanly
    await page.getByRole("tab", { name: /Menu & Tồn kho/ }).click()
    await expect(page.getByText("Thêm sản phẩm mới")).toBeVisible()
    await page.getByRole("tab", { name: /Lịch sử Đối soát/ }).click()
    await expect(page.getByText("Lịch sử Đối soát")).toBeVisible()

    await logout(page)

    // ------------------------------------------------------------------
    // 3. ADMIN FLOW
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

    // Check Store List tab
    await page.getByRole("tab", { name: /Duyệt Gian hàng/ }).click()
    await expect(page.getByText("Napoli Woodfire Pizzeria")).toBeVisible()
    await expect(page.getByText("Saigon Craft Pizza & DIY")).toBeVisible()
    await expect(page.getByText("Rome Artisan Kitchen")).toBeVisible()

    // Check Vouchers & Users tabs render cleanly
    await page.getByRole("tab", { name: "Voucher Sàn" }).click()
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
})
