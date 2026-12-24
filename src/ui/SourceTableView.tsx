// 원본 문서의 표를 합친 칸까지 그대로 다시 그린다. 확인할 칸 주변의 줄만 보여 줄 수 있다.
import { Fragment, type ReactNode } from "react";
import type { Cell, SourceTable } from "../core/hwpx.ts";
import { Mark } from "./Mark.tsx";

export interface SourceMark {
  y: number;
  /** 없으면 줄 전체 */
  x: number | null;
  number?: number;
}

interface Props {
  table: SourceTable;
  headerRows: number;
  marks?: SourceMark[];
  /** 이 줄의 앞뒤만 보여 준다. 없으면 전부 보여 준다. */
  around?: number | null;
  caption: string;
}

const CONTEXT = 2;
const MAX_ROWS = 12;

export function SourceTableView({ table, headerRows, marks = [], around = null, caption }: Props) {
  const rows = visibleRows(table.height, headerRows, around);
  const total = table.columnWidths.reduce((sum, w) => sum + w, 0);
  const marked = (cell: Cell) =>
    marks.find((m) => (m.x === null ? cell.y <= m.y && m.y < cell.y + cell.h && cell.x === 0 : m.x === cell.x && cell.y <= m.y && m.y < cell.y + cell.h));

  return (
    <table className="source-table">
      <caption className="visually-hidden">{caption}</caption>
      <colgroup>
        {table.columnWidths.map((width, x) => (
          <col key={x} style={{ width: `${(width / total) * 100}%` }} />
        ))}
      </colgroup>
      <tbody>
        {rows.map((y, i) => {
          const before = rows[i - 1];
          const skipped = before !== undefined ? y - before - 1 : 0;
          return [
            skipped > 0 && (
              <tr key={`gap-${y}`} className="source-gap">
                <td colSpan={table.width}>{skipped}줄 줄임</td>
              </tr>
            ),
            <tr key={y}>
              {table.cells
                .filter((c) => c.y <= y && y < c.y + c.h && (c.y === y || before === undefined || before < c.y || skipped > 0))
                .sort((a, b) => a.x - b.x)
                .map((cell) => {
                  const mark = marked(cell);
                  const heading = y < headerRows;
                  const Tag = heading ? "th" : "td";
                  return (
                    <Tag key={cell.x} colSpan={cell.w} rowSpan={spanFrom(cell, rows, i)} className={[!heading && isNumeric(cell.text) && "numeric", isShort(cell.text) && "short"].filter(Boolean).join(" ") || undefined}>
                      {mark ? <Mark number={mark.number}>{breakable(cell.text)}</Mark> : breakable(cell.text)}
                    </Tag>
                  );
                })}
            </tr>,
          ];
        })}
      </tbody>
    </table>
  );
}

/** 띄어쓰기가 없는 짧은 글자는 중간에서 줄을 바꾸지 않는다. */
const isShort = (text: string) => text.length <= 12 && !/[\s(]/.test(text);

/** 좁은 자리에서는 괄호 앞에서 줄을 바꿀 수 있게 한다. */
const breakable = (text: string): ReactNode =>
  text.split(/(?=\()/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));

const isNumeric = (text: string) => /^[-△]?\d[\d,]*(만?원)?(\(.+\))?$/.test(text);

function visibleRows(height: number, headerRows: number, around: number | null): number[] {
  const all = Array.from({ length: height }, (_, y) => y);
  if (height <= headerRows + CONTEXT * 2 + 2) return all;
  if (around === null) return all.slice(0, MAX_ROWS);
  return all.filter((y) => y < headerRows || Math.abs(y - around) <= CONTEXT);
}

/** 줄을 건너뛰어 보여 줄 때는 이어진 줄까지만 세로로 합친다. */
function spanFrom(cell: Cell, rows: number[], at: number): number {
  let span = 1;
  while (rows[at + span] === rows[at]! + span && rows[at + span]! < cell.y + cell.h) span += 1;
  return span;
}
