import { expect, test } from "@playwright/test";

test.describe("폰 뒤로 가기", () => {
  test.use({ storageState: "qa/.auth/minu.json" });

  test("시트가 열려 있을 때 뒤로 가기를 누르면 시트만 닫히고 앱에 남는다", async ({ page }) => {
    await page.goto("/");
    const tabbar = page.getByRole("button", { name: "일정", exact: true });
    await expect(tabbar).toBeVisible();
    await page.getByRole("button", { name: "일정 추가", exact: true }).click();
    await expect(page.locator(".sheet")).toBeVisible();

    await page.goBack();
    await expect(page.locator(".sheet")).toHaveCount(0);
    await expect(tabbar).toBeVisible();
  });

  test("다른 시트로 넘어간 뒤 뒤로 가기는 지금 시트만 닫는다", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "일정 추가", exact: true }).click();
    const direct = page.getByRole("button", { name: /직접 추가/ });
    await direct.or(page.locator("#item-title")).first().waitFor();
    test.skip(!(await direct.isVisible()), "no add menu for this account");
    await direct.click();
    await expect(page.locator("#item-title")).toBeVisible();

    await page.goBack();
    await expect(page.locator(".sheet")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "일정", exact: true })).toBeVisible();
  });

  test("버튼으로 닫은 시트는 방문 기록을 남기지 않는다", async ({ page }) => {
    await page.goto("/");
    const start = await page.evaluate(() => history.length);
    for (let k = 0; k < 3; k++) {
      await page.getByRole("button", { name: "일정 추가", exact: true }).click();
      await expect(page.locator(".sheet")).toBeVisible();
      await page.locator(".sheet").getByRole("button", { name: "닫기" }).click();
      await expect(page.locator(".sheet")).toHaveCount(0);
    }
    // the guard entry is dropped again, so back now leaves the app as before
    await expect.poll(() => page.evaluate(() => history.state?.overlay ?? false)).toBe(false);
    expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(start + 1);
  });
});
