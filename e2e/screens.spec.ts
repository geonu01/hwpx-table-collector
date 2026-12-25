import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import axe from "axe-core";

const AXE = readFileSync("node_modules/axe-core/axe.min.js", "utf8");

async function violations(page: Page) {
  // 보안 정책이 끼워 넣은 스크립트를 막으므로 개발 도구 통로로 실행한다.
  await page.evaluate(AXE);
  const found = await page.evaluate(() =>
    (window as unknown as { axe: typeof axe }).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }),
  );
  return found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const colorScheme of ["light", "dark"] as const)
  test(`${colorScheme === "light" ? "밝은" : "어두운"} 화면에서 접근성 문제와 가로 넘침이 없다`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("./");
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole("link", { name: "소스 코드" })).toBeInViewport();
    expect(await violations(page)).toEqual([]);
    expect(await noSideScroll(page)).toBe(true);

    await page.getByRole("button", { name: "예시 문서로 해 보기" }).click();
    await expect(page.locator("#result-title")).toBeVisible();
    const panes = info.project.name === "phone" ? [/^확인할 곳/, /^모은 표/, /^문서 /] : [null];
    for (const pane of panes) {
      if (pane) await page.locator(".pane-switch").getByRole("button", { name: pane }).click();
      expect(await violations(page)).toEqual([]);
      expect(await noSideScroll(page)).toBe(true);
    }
    await page.getByRole("button", { name: /나가지 않습니다/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

test("320px 너비(1280px 화면을 400% 확대한 크기)에서도 옆으로 넘치지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("./");
  expect(await noSideScroll(page)).toBe(true);
  await page.getByRole("button", { name: "예시 문서로 해 보기" }).click();
  await expect(page.locator("#result-title")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("총액 옆의 알림과 표를 묻는 카드에도 접근성 문제와 가로 넘침이 없다", async ({ page }, info) => {
  const { hwpx, inParagraph, simpleTable } = await import("../tests/helpers.ts");
  const file = (name: string, ...tables: string[][][]) => ({ name, mimeType: "application/zip", buffer: Buffer.from(hwpx(tables.map((rows) => inParagraph(simpleTable(rows))).join(""))) });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles([
    file("재원표.hwpx", [["구분", "예산액"], ["도로 정비", "7,000,000"], ["1공구", "3,000,000"], ["2공구", "4,000,000"], ["공원 조성", "900,000"], ["안내판", "150,000"], ["표지판", "150,000"]]),
    file("예산안.hwpx", [["구분", "예산액"], ["인건비", "3,000,000"], ["운영비", "2,000,000"]], [["구분", "예산액"], ["급여", "2,500,000"], ["수당", "500,000"], ["임차료", "1,200,000"], ["통신비", "800,000"]]),
  ]);
  await expect(page.locator(".figure")).toContainText("총괄표로 보고 뺀 표 1개");
  expect(await violations(page)).toEqual([]);
  for (const name of [/두 번 더했는지 볼 곳/, /금액이 같은 이웃 줄/]) {
    await page.locator(".figure").getByRole("button", { name }).click();
    if (info.project.name === "phone") await expect(page.locator(".pane-switch").getByRole("button", { name: /^확인할 곳/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".issue[data-open=true] .decision")).toBeVisible();
    expect(await violations(page)).toEqual([]);
    expect(await noSideScroll(page)).toBe(true);
  }
});
