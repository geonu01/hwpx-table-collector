// samples 폴더의 예시 문서를 다시 만든다. 데모가 쓰는 것과 같은 파일이다.
import { mkdirSync, writeFileSync } from "node:fs";
import { sampleFiles } from "../src/samples/documents.ts";

mkdirSync("samples", { recursive: true });
const files = sampleFiles();
for (const { name, bytes } of files) writeFileSync(`samples/${name}`, bytes);
console.log(`예시 문서 ${files.length}개를 samples 폴더에 만들었습니다.`);
