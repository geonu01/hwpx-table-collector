// 큰 문서를 읽는 동안에도 화면이 멈추지 않도록 파일 처리는 모두 여기서 한다.
import { zipSync } from "fflate";
import { buildExcel } from "../core/excel.ts";
import { readFiles } from "../core/read-files.ts";
import { sampleFiles } from "../samples/documents.ts";
import type { Reply, Request } from "./messages.ts";

const reply = (message: Reply, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const { id } = data;
  try {
    if (data.type === "read") {
      const documents = await readFiles(data.files, (done) => reply({ id, type: "progress", done }));
      reply({ id, type: "read", documents });
    } else if (data.type === "excel") {
      const bytes = await buildExcel(data.collection);
      reply({ id, type: "file", bytes }, [bytes]);
    } else {
      const zip = zipSync(Object.fromEntries(sampleFiles().map((f) => [f.name, f.bytes])), { level: 0 });
      const bytes = zip.slice().buffer;
      reply({ id, type: "file", bytes }, [bytes]);
    }
  } catch {
    reply({ id, type: "error" });
  }
};
