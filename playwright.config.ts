import { defineConfig } from "@playwright/test";

const PORT = 4173;

// 배포본을 GitHub Pages처럼 하위 경로에서 열어 검사한다. 먼저 npm run build가 필요하다.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}/hwpx-table-collector/`,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, testMatch: /screens/ },
    { name: "firefox", use: { browserName: "firefox", viewport: { width: 1440, height: 900 } } },
    { name: "webkit", use: { browserName: "webkit", viewport: { width: 1440, height: 900 } } },
  ],
  webServer: { command: "npm run preview", url: `http://localhost:${PORT}/hwpx-table-collector/`, reuseExistingServer: !process.env.CI },
});
