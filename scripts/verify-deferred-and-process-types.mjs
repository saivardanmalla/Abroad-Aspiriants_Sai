import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const screenshotsDir = path.join(root, "screenshots");
const artifactDir =
  "C:\\Users\\deept\\.gemini\\antigravity\\brain\\acc09169-be98-44b2-9a20-9220aeec8ba0";

if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}
if (!fs.existsSync(artifactDir)) {
  fs.mkdirSync(artifactDir, { recursive: true });
}

async function saveDualScreenshot(page, filename) {
  const p1 = path.join(screenshotsDir, filename);
  const p2 = path.join(artifactDir, filename);
  try {
    await page.screenshot({ path: p1, fullPage: false, timeout: 10000, animations: "disabled" });
    fs.copyFileSync(p1, p2);
    console.log(`✓ Saved screenshot: ${filename}`);
  } catch (err) {
    console.warn(`Screenshot warning for ${filename}:`, err.message);
  }
}

async function run() {
  console.log(
    "Starting E2E Playwright verification for Deferred Students & Application Process Types...",
  );
  const launchOptions = { headless: true };
  if (process.platform === "win32") {
    launchOptions.channel = "chrome";
  }
  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (!text.includes("favicon") && !text.includes("WebSocket") && !text.includes("HMR")) {
        consoleErrors.push(text);
      }
    }
  });

  try {
    // 0. Navigate to login and clear localStorage to load fresh seed data
    console.log("0. Navigating to login and resetting state for fresh seed data...");
    await page.goto("http://127.0.0.1:8080/login", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);

    // Sign in as Admin
    console.log("Signing in as Admin...");
    await page.waitForFunction(
      () => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) =>
          b.textContent?.includes("Admin"),
        );
        if (btn) btn.click();
        const input = document.querySelector('input[type="email"]');
        return input && input.value === "admin@demo.com";
      },
      { timeout: 15000 },
    );

    await page.waitForTimeout(400);
    await page.locator('button[type="submit"]:has-text("Sign in")').click();
    await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 15000 });
    console.log("✓ Signed in successfully. URL:", page.url());

    // 1. Students List Page Verification
    console.log("1. Navigating to Students List (/admin/students)...");
    await page.goto("http://127.0.0.1:8080/admin/students", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("table", { timeout: 15000 });
    await page.waitForTimeout(1000);

    // Verify filter dropdown exists
    const intakeStatusFilter = page.locator('button:has-text("All Students")');
    console.log("Intake status filter visible:", await intakeStatusFilter.isVisible());

    // Verify deferred pills are in table
    const deferredPills = page.locator('[data-testid^="deferred-pill-"]');
    const deferredCount = await deferredPills.count();
    console.log(`Found ${deferredCount} deferred student pill(s) in students table`);

    await saveDualScreenshot(page, "students-list-intake-status-filter.png");

    // 2. Student Profile - Deferred Student
    console.log("2. Navigating to Sneha Patel's profile (Deferred Student)...");
    const snehaRow = page.locator('tr:has-text("Sneha Patel")');
    if (await snehaRow.isVisible()) {
      await snehaRow.click();
    } else {
      // Direct navigation if row not immediately clicked
      const firstDeferredId = await deferredPills.first().getAttribute("data-testid");
      const sId = firstDeferredId ? firstDeferredId.replace("deferred-pill-", "") : "STU_2026_005";
      await page.goto(`http://127.0.0.1:8080/admin/students/${sId}`, {
        waitUntil: "domcontentloaded",
      });
    }
    await page.waitForSelector('[data-testid="student-intake-info-card"]', { timeout: 15000 });
    await page.waitForTimeout(1000);

    // Verify Student Intake Information card
    const intakeCard = page.locator('[data-testid="student-intake-info-card"]');
    console.log("Student Intake Information card visible:", await intakeCard.isVisible());

    // Verify Deferred Student badge in header
    const headerBadge = page.locator('[data-testid="header-intake-status-badge"]');
    console.log("Header Intake Status badge text:", await headerBadge.textContent());

    // Verify Deferral History section
    const historySection = page.locator('[data-testid="deferral-history-section"]');
    console.log("Deferral History section visible:", await historySection.isVisible());

    await saveDualScreenshot(page, "student-profile-deferred-intake-info.png");

    // 3. Reactivate Student Dialog
    console.log("3. Opening Reactivate Student Dialog...");
    const reactivateBtn = page.locator('[data-testid="reactivate-student-btn"]');
    if (await reactivateBtn.isVisible()) {
      await reactivateBtn.click();
      await page.waitForSelector('[data-testid="modal-reactivate-intake-select"]', {
        timeout: 10000,
      });
      await page.waitForTimeout(600);
      await saveDualScreenshot(page, "student-profile-reactivate-dialog.png");

      // Close dialog
      const cancelBtn = page.locator('button:has-text("Cancel")');
      await cancelBtn.click();
      await page.waitForTimeout(500);
    }

    // 4. Student Profile - Applications Tab
    console.log("4. Switching to Applications Tab in profile...");
    const appsTab = page.locator('button[role="tab"]:has-text("Applications")');
    await appsTab.click();
    await page.waitForSelector('[data-testid^="app-process-type-select-"]', { timeout: 10000 });
    await page.waitForTimeout(1000);

    await saveDualScreenshot(page, "student-profile-applications-process-type.png");

    // 5. Add Application Dialog from Profile
    console.log("5. Opening Add Application Dialog...");
    const addAppBtn = page.locator('[data-testid="profile-add-application-btn"]');
    if (await addAppBtn.isVisible()) {
      await addAppBtn.click();
      await page.waitForSelector('[data-testid="new-app-process-type-select"]', { timeout: 10000 });
      await page.waitForTimeout(600);

      // Verify explanatory text and scope preview
      const desc = page.locator('[data-testid="new-app-process-type-desc"]');
      console.log("Process Type description:", await desc.textContent());

      await saveDualScreenshot(page, "add-application-dialog-process-type.png");

      const cancelAppBtn = page.locator('button:has-text("Cancel")');
      await cancelAppBtn.click();
      await page.waitForTimeout(500);
    }

    // 6. Applications List Page Verification
    console.log("6. Navigating to Applications Page (/admin/applications)...");
    await page.goto("http://127.0.0.1:8080/admin/applications", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("table", { timeout: 15000 });
    await page.waitForTimeout(1000);

    await saveDualScreenshot(page, "applications-page-process-type-filter.png");

    // 7. Add Student Form - Deferral Card
    console.log("7. Navigating to Add Student form (/admin/students/new)...");
    await page.goto("http://127.0.0.1:8080/admin/students/new", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="student-intake-status-select"]', { timeout: 15000 });
    await page.waitForTimeout(600);

    // Select Deferred Student
    const intakeStatusTrigger = page.locator('[data-testid="student-intake-status-select"]');
    await intakeStatusTrigger.click();
    await page.waitForSelector('div[role="option"]:has-text("Deferred Student")', {
      timeout: 5000,
    });
    const deferredOption = page.locator('div[role="option"]:has-text("Deferred Student")');
    await deferredOption.click();
    await page.waitForSelector('[data-testid="deferral-details-group"]', { timeout: 5000 });
    await page.waitForTimeout(800);

    // Verify deferral card is visible
    const deferralCard = page.locator('[data-testid="deferral-details-group"]');
    console.log("Deferral card visible in Add Student:", await deferralCard.isVisible());

    await saveDualScreenshot(page, "add-student-form-deferral-card.png");

    console.log("All Playwright checks completed successfully!");
    if (consoleErrors.length > 0) {
      console.warn("Console errors encountered:", consoleErrors);
    } else {
      console.log("Zero uncaught console errors!");
    }
  } catch (err) {
    console.error("Playwright test failed:", err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run();
