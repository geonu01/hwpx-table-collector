import type { Collection, Issue, Place, Value } from "../core/collect.ts";
import { formatNumber } from "../core/values.ts";

/** '고객지원팀 · 1번째 줄' */
export function placeLabel(collection: Collection, place: Place): string {
  const doc = collection.documents[place.document]!;
  if (place.row !== null) return `${doc.label} · ${collection.rows[place.row]!.line}번째 줄`;
  if (place.y !== null) return `${doc.label} · 합계 줄`;
  return place.table === null || doc.tables.length < 2 ? doc.label : `${doc.label} · 표 ${place.table}`;
}

export const issueNumber = (issue: Issue) => issue.id + 1;

/** 숫자로 바꾸면서 모양이 달라진 값이면 원문을 함께 보여 준다. */
export function originalNote(value: Value): string | null {
  if (value.number === null) return null;
  const written = value.text.replace(/\s/g, "");
  const shown = formatNumber(value.number);
  return written === shown || written === `${shown}원` || written === String(value.number) || written === `${value.number}원` ? null : value.text;
}

export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function today(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
