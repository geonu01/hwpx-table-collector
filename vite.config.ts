import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// GitHub Pages는 응답 머리말을 바꿀 수 없어서 보안 정책을 페이지 안에 넣는다.
// connect-src 'none'이 핵심이다. 이 페이지의 코드는 어떤 서버로도 자료를 보낼 수 없다.
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src blob:",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const securityPolicy: Plugin = {
  name: "security-policy",
  apply: "build",
  transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" }],
};

export default defineConfig({
  // 상대 경로로 만들어 https://계정.github.io/저장소/ 같은 하위 경로에서도 그대로 열린다.
  base: "./",
  plugins: [react(), securityPolicy],
  build: {
    target: "es2022",
    // 이 보조 코드는 fetch를 쓰므로 위 정책과 맞지 않는다. 대상 브라우저에는 필요 없다.
    modulePreload: { polyfill: false },
    // 워커를 본문 파일 안에 넣기 때문에(src/worker/client.ts) 기본 경고선을 조금 넘는다.
    chunkSizeWarningLimit: 600,
  },
  worker: { format: "iife" },
});
