import { useRef } from "react";
import { LockIcon } from "./icons.tsx";
import { SOURCE_URL } from "./links.ts";

export function PrivacyNote() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="privacy-button" onClick={() => dialog.current?.showModal()}>
        <LockIcon />
        <span>
          파일은 이 브라우저 밖으로 <span className="nowrap">나가지 않습니다</span>
        </span>
      </button>
      <dialog
        ref={dialog}
        className="dialog"
        aria-labelledby="privacy-title"
        onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      >
        <div className="dialog-body">
          <h2 id="privacy-title">파일을 보내지 않습니다</h2>
          <p>넣은 문서는 지금 보고 있는 브라우저 안에서만 읽습니다. 서버가 없고, 방문 기록이나 통계도 모으지 않습니다.</p>
          <h3>직접 확인하는 방법</h3>
          <ol>
            <li>이 화면을 연 다음 인터넷을 끊고 써 보세요. 엑셀을 받는 것까지 그대로 됩니다.</li>
            <li>
              이 페이지의 보안 정책은 다른 서버로 자료를 보내는 연결을 모두 막습니다. 페이지 소스에서 <code>connect-src 'none'</code>을 확인할 수 있습니다.
            </li>
            <li>
              모든 코드를 <a href={SOURCE_URL}>공개</a>해 두었습니다.
            </li>
          </ol>
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            닫기
          </button>
        </div>
      </dialog>
    </>
  );
}
