import { expect, test } from "@playwright/test";

test("처음 연 뒤에는 어떤 요청도 보내지 않고, 인터넷이 끊겨도 끝까지 된다", async ({ page, context }) => {
  const requests: string[] = [];
  await page.goto("./");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  // blob:은 브라우저 안에서 만든 주소라 네트워크로 나가지 않는다.
  context.on("request", (request) => !request.url().startsWith("blob:") && requests.push(`${request.method()} ${request.url()}`));
  await context.setOffline(true);

  await page.getByRole("button", { name: "예시 문서로 해 보기" }).click();
  await expect(page.locator("#result-title")).toContainText("25줄");
  await page.getByRole("button", { name: /물류팀/ }).first().click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 받기" }).click()]);
  expect(await download.failure()).toBeNull();
  await page.getByRole("button", { name: "내 파일로 하기" }).waitFor();
  expect(requests).toEqual([]);
});

test("처음 여는 요청도 모두 이 사이트에서만 받는다", async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("./");
  await page.waitForLoadState("networkidle");
  expect(requests.length).toBeGreaterThan(3);
  expect(requests.filter((url) => !url.startsWith(baseURL!) && !url.startsWith("blob:"))).toEqual([]);
});

test("코드가 외부로 보내려 해도 페이지와 워커 양쪽에서 막힌다", async ({ page, context }) => {
  const reached: string[] = [];
  await context.route("https://example.com/**", (route) => {
    reached.push(route.request().url());
    return route.fulfill({ status: 200, body: "닿음", headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto("./");
  await expect.poll(() => page.workers().length).toBe(1);

  const attempt = async (url: string) => {
    try {
      await fetch(url, { method: "POST", body: "문서 내용" });
      return "닿음";
    } catch {
      return "막힘";
    }
  };
  expect(await page.evaluate(attempt, "https://example.com/page")).toBe("막힘");
  expect(await page.workers()[0]!.evaluate(attempt, "https://example.com/worker")).toBe("막힘");
  expect(
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          const image = new Image();
          image.onload = () => resolve("닿음");
          image.onerror = () => resolve("막힘");
          image.src = "https://example.com/pixel.png?q=1";
        }),
    ),
  ).toBe("막힘");
  await page.evaluate(() => navigator.sendBeacon("https://example.com/beacon", "문서 내용"));
  await page.waitForTimeout(300);
  expect(reached).toEqual([]);
});

test("쿠키나 저장소에 아무것도 남기지 않는다", async ({ page, context }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "예시 문서로 해 보기" }).click();
  await expect(page.locator("#result-title")).toBeVisible();
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length, (await caches.keys()).length])).toEqual([0, 0, 0, 0]);
});
