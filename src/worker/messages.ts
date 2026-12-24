import type { Collection, SourceDocument } from "../core/collect.ts";

export type Request =
  | { id: number; type: "read"; files: File[] }
  | { id: number; type: "excel"; collection: Collection }
  | { id: number; type: "samples" };

export type Reply =
  | { id: number; type: "progress"; done: number }
  | { id: number; type: "read"; documents: SourceDocument[] }
  | { id: number; type: "file"; bytes: ArrayBuffer }
  | { id: number; type: "error" };
