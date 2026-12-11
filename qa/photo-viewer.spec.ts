import { expect, test, type Page } from "@playwright/test";

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `qa-screens/${test.info().project.name}-${name}.png`, fullPage: false });

test.describe("여행 중 사진 보기", () => {
  test.use({ storageState: "qa/.auth/minu.json" });

  test("지나간 일정의 사진을 크게 열면 배경이 비치지 않고, 뒤로 가기로 닫힌다", async ({ page }) => {
    // 2026-12-04 23:30 in Hanoi: every item of day 3 is already past
    await page.clock.setFixedTime(new Date("2026-12-04T16:30:00Z"));
    await page.goto("/");
    await page.getByRole("button", { name: "일정 추가", exact: true }).click();
    const direct = page.getByRole("button", { name: /직접 추가/ });
    await direct.or(page.locator("#item-title")).first().waitFor();
    if (await direct.isVisible()) await direct.click();
    await page.locator("#item-title").fill("QA 지난 사진");
    await page.locator("#item-time").fill("07:00");
    await page.locator(".photo-add input[type=file]").setInputFiles("qa/fixtures/photo.png");
    await page.getByRole("button", { name: "추가", exact: true }).click();

    const row = page.locator(".tl-row", { hasText: "QA 지난 사진" });
    await expect(row).toHaveClass(/past/);
    await row.getByRole("button", { name: "사진 1 크게 보기" }).click();
    const viewer = page.getByRole("dialog", { name: "사진 보기" });
    await expect(viewer.locator("img")).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, "photo-viewer-past");

    // viewer must be fully opaque and on top of everything
    const state = await viewer.evaluate((el) => {
      let opacity = 1;
      for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
      const hits = [[10, 10], [innerWidth - 10, innerHeight - 10], [innerWidth / 2, innerHeight - 30]]
        .map(([x, y]) => el.contains(document.elementFromPoint(x, y)));
      return { opacity, hits };
    });
    expect(state.opacity).toBe(1);
    expect(state.hits).toEqual([true, true, true]);

    // phone back closes the viewer and stays on the schedule
    await page.goBack();
    await expect(viewer).toHaveCount(0);
    await expect(row).toBeVisible();

    // visible back button also closes it
    await row.getByRole("button", { name: "사진 1 크게 보기" }).click();
    await viewer.getByRole("button", { name: "뒤로" }).click();
    await expect(viewer).toHaveCount(0);
    await expect(row).toBeVisible();

    // clean up
    await row.getByRole("button", { name: "QA 지난 사진" }).click();
    await page.getByRole("button", { name: "삭제" }).click();
    await page.getByRole("button", { name: "삭제하기" }).click();
    await expect(row).toHaveCount(0);
  });
});
