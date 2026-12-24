// 파일 여러 개를 차례로 읽는다. 한 파일이 실패해도 이유를 남기고 나머지를 계속 읽는다.
import type { SourceDocument } from "./collect.ts";
import { HwpxError, LIMITS, readHwpx } from "./hwpx.ts";

export const MAX_FILES = 50;

export interface FileInput {
  name: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

export async function readFiles(files: FileInput[], onRead?: (done: number) => void): Promise<SourceDocument[]> {
  const names = uniqueNames(files.map((f) => f.name));
  const documents: SourceDocument[] = [];
  for (const [i, file] of files.entries()) {
    documents.push(await readOne(names[i]!, file));
    onRead?.(i + 1);
  }
  return documents;
}

async function readOne(name: string, file: FileInput): Promise<SourceDocument> {
  try {
    // 큰 파일은 메모리에 올리기 전에 거른다.
    if (file.size > LIMITS.fileBytes) throw new HwpxError("TOO_LARGE");
    return { name, tables: readHwpx(file.name, new Uint8Array(await file.arrayBuffer())), failure: null };
  } catch (error) {
    const known = error instanceof HwpxError ? error : new HwpxError("BROKEN");
    return { name, tables: [], failure: { message: known.message, advice: known.advice } };
  }
}

/** 다른 폴더에서 온 같은 이름의 파일을 구분할 수 있게 번호를 붙인다. */
function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : name.replace(/(\.\w+)?$/, ` (${count})$1`);
  });
}
