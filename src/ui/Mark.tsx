// 이 도구의 표시 하나: 형광펜 자국과 번호.
// 모은 표, 확인할 곳 목록, 원본 문서, 엑셀에서 같은 번호가 같은 곳을 가리킨다.
import type { ReactNode } from "react";

export function Mark({ number, children }: { number?: number; children?: ReactNode }) {
  return (
    <span className="mark">
      <span className="mark-ink">{children}</span>
      {number !== undefined && <span className="mark-number">{number}</span>}
    </span>
  );
}
