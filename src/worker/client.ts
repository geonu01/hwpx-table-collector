// 워커를 파일로 두지 않고 blob으로 띄운다(?inline).
// 파일로 띄운 워커는 페이지의 보안 정책을 물려받지 않아서, 워커 안에서는 외부 전송이 막히지 않는다.
// blob으로 띄운 워커는 페이지의 정책을 그대로 물려받는다.
import type { Collection, SourceDocument } from "../core/collect.ts";
import type { Reply, Request } from "./messages.ts";
import ReaderWorker from "./reader.worker.ts?worker&inline";

type Pending = { resolve: (reply: Reply) => void; reject: (error: Error) => void; onProgress?: (done: number) => void };

const pending = new Map<number, Pending>();
let worker: Worker | null = null;
let lastId = 0;

/** 페이지를 열 때 미리 띄운다. 이후에는 인터넷이 끊겨도 모든 기능이 동작한다. */
export function startWorker(): Worker {
  if (worker) return worker;
  worker = new ReaderWorker();
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const waiting = pending.get(data.id);
    if (!waiting) return;
    if (data.type === "progress") return waiting.onProgress?.(data.done);
    pending.delete(data.id);
    if (data.type === "error") waiting.reject(new Error("처리하지 못했습니다."));
    else waiting.resolve(data);
  };
  worker.onerror = () => {
    for (const waiting of pending.values()) waiting.reject(new Error("처리하지 못했습니다."));
    pending.clear();
    worker = null;
  };
  return worker;
}

type RequestBody = Request extends infer R ? (R extends Request ? Omit<R, "id"> : never) : never;

function ask(body: RequestBody, onProgress?: (done: number) => void): Promise<Reply> {
  const id = ++lastId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    startWorker().postMessage({ id, ...body });
  });
}

export async function readInWorker(files: File[], onProgress: (done: number) => void): Promise<SourceDocument[]> {
  const reply = await ask({ type: "read", files }, onProgress);
  return reply.type === "read" ? reply.documents : [];
}

export async function excelInWorker(collection: Collection): Promise<Blob> {
  const reply = await ask({ type: "excel", collection });
  if (reply.type !== "file") throw new Error("처리하지 못했습니다.");
  return new Blob([reply.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export async function samplesInWorker(): Promise<Blob> {
  const reply = await ask({ type: "samples" });
  if (reply.type !== "file") throw new Error("처리하지 못했습니다.");
  return new Blob([reply.bytes], { type: "application/zip" });
}
