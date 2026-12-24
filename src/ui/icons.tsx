// 선 굵기와 크기를 한 가지로 맞춘 아이콘. 뜻은 항상 옆의 글자로도 전한다.
import type { ReactNode } from "react";

const icon = (path: ReactNode) =>
  function Icon() {
    return (
      <svg className="icon" viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {path}
      </svg>
    );
  };

export const LockIcon = icon(<path d="M4.5 8.25h9v6.5h-9zM6.25 8.25V5.9a2.75 2.75 0 0 1 5.5 0v2.35" />);
export const DownloadIcon = icon(<path d="M9 3v8M5.75 8 9 11.25 12.25 8M3.5 14.75h11" />);
export const CheckIcon = icon(<path d="m4 9.5 3.25 3.25L14 6" />);
export const CrossIcon = icon(<path d="m5 5 8 8M13 5l-8 8" />);
export const SkipIcon = icon(<path d="M4.5 9h9" />);
export const PreviousIcon = icon(<path d="M4.5 11 9 6.5l4.5 4.5" />);
export const NextIcon = icon(<path d="M4.5 7 9 11.5 13.5 7" />);
export const ColumnsIcon = icon(<path d="M3 5.25h5M12.5 5.25H15M3 12.75h2.5M10 12.75h5M10.25 3.5v3.5M7.75 11v3.5" />);

export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <rect x="1.5" y="2.5" width="21" height="19" rx="4" className="logo-sheet" />
      <path d="M1.5 9h21M8.5 9v12.5" className="logo-line" />
      <rect x="10.75" y="12.25" width="9.5" height="4.25" rx="1.25" className="logo-mark" />
    </svg>
  );
}
