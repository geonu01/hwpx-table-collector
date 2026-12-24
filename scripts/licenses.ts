// 배포본에 들어가는 패키지와 글꼴의 라이선스 전문을 public/licenses.txt 한 파일로 모은다.
// 번들러의 목록은 하위 경로로 불러온 패키지를 빠뜨려서 package-lock.json을 기준으로 만든다.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

interface LockedPackage {
  version?: string;
  license?: string;
  dependencies?: Record<string, string>;
}

// Node.js에서 파일로 저장할 때만 쓰는 묶음이라 브라우저용 배포본에는 들어가지 않는다.
const NOT_SHIPPED = new Set(["archiver-node"]);

const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as { packages: Record<string, LockedPackage> };
const shipped = new Set<string>();
const queue = Object.keys(lock.packages[""]!.dependencies ?? {});
for (const name of queue) {
  if (shipped.has(name) || NOT_SHIPPED.has(name)) continue;
  shipped.add(name);
  queue.push(...Object.keys(lock.packages[`node_modules/${name}`]?.dependencies ?? {}));
}
const packages = [...shipped].sort().map((name) => [`node_modules/${name}`, lock.packages[`node_modules/${name}`]!] as const);

const sections = packages.map(([path, { version, license }]) => {
  const file = readdirSync(path).find((name) => /^licen[sc]e/i.test(name));
  const name = path.replace(/^.*node_modules\//, "");
  if (!license) throw new Error(`${name}의 라이선스를 확인할 수 없습니다.`);
  return `${name} ${version} (${license})\n\n${file ? readFileSync(`${path}/${file}`, "utf8").trim() : `라이선스 파일 없이 배포된 패키지입니다. package.json에 적힌 라이선스: ${license}`}`;
});
const fontLicense = "src/assets/fonts/LICENSE.txt";
if (!existsSync(fontLicense)) throw new Error("글꼴 라이선스 파일이 없습니다.");
sections.push(`Pretendard 1.3.9, 글꼴 (OFL-1.1)\n\n${readFileSync(fontLicense, "utf8").trim()}`);

const line = `\n\n${"-".repeat(72)}\n\n`;
const intro = "이 도구가 사용하는 오픈소스 패키지와 글꼴의 라이선스입니다.\nOpen source packages and fonts used by this tool.";
writeFileSync("public/licenses.txt", `\uFEFF${[intro, ...sections].join(line).replace(/\r\n/g, "\n")}\n`);
console.log(`라이선스 ${sections.length}건을 public/licenses.txt에 적었습니다.`);
