import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `qa-screens/${test.info().project.name}-${name}.png`, fullPage: false });

async function openDay(page: Page, n: number) {
  await page.getByRole("button", { name: new RegExp(`^${n}일차`) }).click();
}

test.describe("일정 지도 움직임·게임 모드", () => {
  test.use({ storageState: "qa/.auth/minu.json" });

  test("타임라인 번호를 누르면 그 일정이 강조되고, 날짜를 바꾸면 풀린다", async ({ page }) => {
    await page.goto("/");
    await openDay(page, 1);
    const row = page.locator(".tl-row").filter({ has: page.getByRole("button", { name: "지도에서 2번 보기" }) });
    await row.getByRole("button", { name: "지도에서 2번 보기" }).click();
    await expect(row).toHaveClass(/\bis-focus\b/);
    // asking again keeps it shown
    await row.getByRole("button", { name: "지도에서 2번 보기" }).click();
    await expect(row).toHaveClass(/\bis-focus\b/);
    await openDay(page, 2);
    await expect(page.locator(".tl-row.is-focus")).toHaveCount(0);
  });

  test("게임 버튼을 켜면 도트 지도가 나오고, 번호를 누르면 둘이 걸어가 도착을 알린다", async ({ page }) => {
    await page.goto("/");
    await openDay(page, 1);
    const map = page.locator(".map");
    await map.getByRole("button", { name: "게임 모드 켜기" }).click();
    const game = map.getByRole("img", { name: /게임 모드/ });
    await expect(game).toBeVisible();
    await expect(map.getByRole("button", { name: "지도로 돌아가기" })).toHaveAttribute("aria-pressed", "true");
    await expect(map.locator(".map-route")).toBeHidden();
    await page.waitForTimeout(1200);
    await shot(page, "map-game-open");

    await page.getByRole("button", { name: "지도에서 2번 보기" }).click();
    await expect(map.locator("[aria-live]")).toContainText("도착!", { timeout: 15000 });
    await shot(page, "map-game-arrive");

    // remembered on this phone
    await page.reload();
    await expect(page.locator(".map").getByRole("img", { name: /게임 모드/ })).toBeVisible();

    // another day plays the DAY screen and keeps the game
    await openDay(page, 2);
    await expect(page.locator(".map").getByRole("img", { name: /게임 모드/ })).toBeVisible();

    await page.locator(".map").getByRole("button", { name: "지도로 돌아가기" }).click();
    await expect(page.locator(".map canvas")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("map-game"))).toBe("0");
  });

  test("크게 보기에서도 게임 화면이 지도 칸을 다 채운다", async ({ page }) => {
    await page.goto("/");
    await openDay(page, 1);
    const map = page.locator(".map");
    await map.getByRole("button", { name: "게임 모드 켜기" }).click();
    await map.getByRole("button", { name: "지도 크게 보기" }).click();
    await page.waitForTimeout(600);
    const [box, cv] = await Promise.all([map.boundingBox(), map.locator("canvas").boundingBox()]);
    expect(Math.round(cv!.width)).toBe(Math.round(box!.width));
    expect(Math.round(cv!.height)).toBe(Math.round(box!.height));
    // the drawing keeps square dots (no stretching)
    const ratio = await map.locator("canvas").evaluate((c: HTMLCanvasElement) => (c.width / c.height) / (c.clientWidth / c.clientHeight));
    expect(Math.abs(ratio - 1)).toBeLessThan(0.03);
    await shot(page, "map-game-big");
  });
});

test.describe("Google 지도 핀", () => {
  test.describe.configure({ retries: 1 });
  test.skip(process.env.QA_MAPS !== "1", "needs the real Google key; run with QA_MAPS=1");
  test.use({ storageState: "qa/.auth/minu.json" });

  test("핀이 순서대로 찍히고, 핀이나 번호를 누르면 서로 강조된다", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await openDay(page, 5);
    const map = page.locator(".map");
    await map.scrollIntoViewIfNeeded();
    await expect(map.locator(".gm-style")).toBeVisible({ timeout: 15000 });
    const pins = map.locator(".gpin");
    await expect(pins.first()).toBeVisible({ timeout: 15000 });
    const count = await pins.count();
    expect(count).toBeGreaterThan(1);
    await page.waitForTimeout(1500);
    await shot(page, "map-pins");

    await pins.nth(1).click();
    await expect(pins.nth(1)).toHaveClass(/\bfocus\b/);
    await expect(pins.nth(0)).toHaveClass(/\bdim\b/);
    await expect(page.locator(".tl-row.is-focus")).toHaveCount(1);
    await page.waitForTimeout(700);
    await shot(page, "map-pin-focus");
    // tapping the same pin again shows the whole day
    await pins.nth(1).click();
    await expect(page.locator(".tl-row.is-focus")).toHaveCount(0);
    await expect(pins.nth(0)).not.toHaveClass(/\bdim\b/);

    // the rail number of a stop that has a pin
    const n = (await pins.nth(0).textContent())!.trim();
    await page.getByRole("button", { name: `지도에서 ${n}번 보기` }).click();
    await expect(pins.nth(0)).toHaveClass(/\bfocus\b/);
    // leaving the tab and coming back must not stack a second set of pins on the shared map
    await page.getByRole("button", { name: "장소", exact: true }).click();
    await page.getByRole("button", { name: "일정", exact: true }).click();
    await openDay(page, 5);
    await expect(page.locator(".map .gpin")).toHaveCount(count, { timeout: 15000 });
    expect(errors).toEqual([]);
  });
});
