// README에 쓰는 화면을 배포본에서 다시 찍는다. npm run build 다음에 실행한다.
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const server = await preview({ base: "/hwpx-table-collector/", preview: { port: 4174, strictPort: true } });
const url = server.resolvedUrls!.local[0]!;
const browser = await chromium.launch();
mkdirSync("docs/images", { recursive: true });

// 장면만 오려 내 GitHub의 밝은 바탕과 어두운 바탕에 모두 얹을 수 있게 한다.
const TRANSPARENT = ":root, body { background: transparent !important } .desk { padding: 12px 12px 48px }";

for (const colorScheme of ["light", "dark"] as const) {
  // bypassCSP는 촬영용 스타일을 넣기 위한 것이다. 배포본의 정책은 바뀌지 않는다.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, colorScheme, reducedMotion: "reduce", bypassCSP: true });
  const page = await context.newPage();
  const shot = (name: string) => `docs/images/${name}-${colorScheme}.png`;

  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: TRANSPARENT });
  await page.locator(".desk").screenshot({ path: shot("scene"), omitBackground: true });

  await page.reload();
  await page.getByRole("button", { name: "예시 문서로 해 보기" }).click();
  await page.locator("#result-title").waitFor();
  await page.mouse.move(700, 100);
  await page.screenshot({ path: shot("result") });

  await context.close();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme, reducedMotion: "reduce", isMobile: true, bypassCSP: true });
  const small = await phone.newPage();
  await small.goto(url);
  await small.evaluate(() => document.fonts.ready);
  const style = await small.addStyleTag({ content: TRANSPARENT });
  await small.locator(".desk").screenshot({ path: shot("scene-narrow"), omitBackground: true });
  await style.evaluate((element) => (element as Element).remove());
  await small.getByRole("button", { name: "예시 문서로 해 보기" }).click();
  await small.locator("#result-title").waitFor();
  await small.screenshot({ path: shot("result-narrow") });
  await phone.close();
}

// 주소를 공유할 때 보이는 그림. 배포본에 들어가므로 바뀌면 다시 빌드한다.
const share = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "light", reducedMotion: "reduce", bypassCSP: true });
await share.goto(url);
await share.evaluate(() => document.fonts.ready);
await share.addStyleTag({
  content: `.topbar, .footer, .actions, .hint, .scope, .start .text-button { display: none !important }
    .start { grid-template-columns: 400px 1fr; gap: 24px; padding: 0 24px 0 64px }
    .start h1 { font-size: 48px } .lead { font-size: 21px } .desk { padding-top: 24px }`,
});
await share.screenshot({ path: "public/preview.png" });

await browser.close();
await server.close();
