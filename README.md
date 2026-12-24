# 한글 표 모으기

여러 한글 문서(HWPX)에 흩어진 표를 엑셀 한 개로 모읍니다.
빈 칸, 읽을 수 없는 금액, 두 번 들어온 신청처럼 **사람이 봐야 할 곳은 원본의 그 칸까지 짚어 줍니다.**

### [▶ 데모 열기](https://geonu01.github.io/hwpx-table-collector/)

설치도 가입도 필요 없습니다. "예시 문서로 해 보기"를 한 번 누르면 결과가 바로 나옵니다.

<a href="https://geonu01.github.io/hwpx-table-collector/"><picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/images/scene-narrow-dark.png">
  <source media="(max-width: 600px)" srcset="docs/images/scene-narrow-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/scene-dark.png">
  <img src="docs/images/scene-light.png" width="100%" alt="양식이 조금씩 다른 비품 구매 신청서 석 장이 엑셀 표 한 개로 모인 모습. 비어 있는 수량과 '예정'이라고 적힌 금액에 형광펜 표시와 번호가 붙어 있다.">
</picture></a>

개인 프로젝트이고, AI 도구를 활용해 개발했습니다. 화면에 나오는 문서는 모두 지어낸 자료입니다.

## 어떤 일이 번거로웠나

부서나 지점에서 한글 신청서를 받으면 누군가는 문서를 하나씩 열어 표를 복사하고 엑셀에 붙입니다. 같은 양식을 나눠 줘도 돌아오는 문서는 조금씩 다릅니다.

- 열 순서가 바뀌어 있거나, 머리글이 '금액'이 아니라 '금  액'입니다.
- 어떤 문서는 원, 어떤 문서는 만원이나 천원으로 적습니다.
- 수량이 비어 있거나 금액 자리에 '예정'이라고 적혀 있습니다.
- 같은 신청이 두 문서에 들어 있습니다.

옮기는 일보다 이런 곳을 눈으로 찾는 일이 더 오래 걸리고, 놓치면 합계가 틀립니다.

## 무엇이 달라지나

| 손으로 하던 일 | 이 도구로 하면 |
|---|---|
| 문서를 하나씩 열어 복사하고 붙여 넣기 | 문서를 한 번에 넣으면 같은 열끼리 모읍니다 |
| 열 순서와 단위를 눈으로 맞추기 | 알아서 맞추고, 문서마다 무엇을 맞췄는지 적어 둡니다 |
| 빠진 값, 틀린 합계, 겹친 신청을 눈으로 찾기 | 번호를 붙여 모은 표와 원본의 같은 칸을 나란히 보여 줍니다 |
| 틀린 값을 고치고 합계 다시 내기 | 받은 엑셀에서 금액을 고치면 합계가 따라 바뀝니다 |

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/images/result-narrow-dark.png">
  <source media="(max-width: 600px)" srcset="docs/images/result-narrow-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/result-dark.png">
  <img src="docs/images/result-light.png" width="100%" alt="문서 여덟 개에서 25줄을 모은 결과 화면. 왼쪽에 문서 목록, 가운데에 모은 표, 오른쪽에 확인할 곳 여섯 군데와 원본 표가 있다.">
</picture>

받는 엑셀은 이렇게 생겼습니다. 노란 칸이 사람이 확인할 곳이고, 맨 오른쪽에 이유가 적혀 있습니다.

<img src="docs/images/excel.png" width="100%" alt="내려받은 엑셀의 '모은 표' 시트. 비어 있는 수량, 읽지 못한 금액, 겹친 신청번호가 노란색으로 칠해져 있고 이유가 적혀 있다.">

**모르는 값은 채우지 않습니다.** 빈 칸은 빈 칸으로, '567,000원(예정)'은 적힌 그대로 두고 합계에서 뺀 뒤 알려 줍니다.

## 파일은 밖으로 나가지 않습니다

넣은 문서는 지금 보는 브라우저 안에서만 읽습니다. 올려 두는 서버가 없고, 방문 통계도 모으지 않습니다. 데모를 연 다음 인터넷을 끊고 써 보면 엑셀을 받는 것까지 그대로 됩니다.

## 같은 방식으로 맡길 수 있는 일

- 신청서나 보고서에서 필요한 칸만 뽑아 엑셀 대장으로 만들기
- 지점이나 거래처가 보낸 제각각인 표를 한 양식으로 맞추고, 빠진 값과 겹친 줄 찾기
- 엑셀 자료로 모양이 정해진 문서나 보고서 만들기
- 자료를 회사 밖으로 보내지 않고 쓰는 업무 화면 만들기

문의: https://github.com/geonu01

---

## 개발 담당자에게

### 구조

```
파일 ─▶ core/hwpx.ts ─▶ core/collect.ts ─▶ ui/          화면
        ZIP·XML을 풀어    열을 맞추고       └▶ core/excel.ts  엑셀
        칸의 자리와 글자    확인할 곳을 찾음
```

| 위치 | 하는 일 |
|---|---|
| `src/core` | 화면을 모르는 핵심부. Node.js와 브라우저에서 똑같이 동작한다 |
| `src/worker` | 큰 파일을 읽는 동안 화면이 멈추지 않게 하는 웹 워커 |
| `src/ui` | React 화면 |
| `src/samples`, `samples` | 예시 문서를 만드는 코드와 만든 결과. 데모와 테스트가 같은 문서를 쓴다 |
| `tests`, `e2e` | 핵심부 단위 검사와 배포본 브라우저 검사 |

### 기술 결정

| 정한 것 | 고르지 않은 것 | 이유 |
|---|---|---|
| 브라우저 안에서만 처리 | 서버에 올려서 처리 | 업무 문서를 받아 두는 순간 보관과 유출 책임이 생긴다. 필요한 계산은 브라우저로 충분하다 |
| 정해진 규칙으로 읽기 | AI로 열과 값을 추정 | 같은 문서는 언제나 같은 결과가 나와야 하고, 틀렸을 때 이유를 짚을 수 있어야 한다. 문서를 밖으로 보낼 필요도 없다 |
| 워커를 `blob:`으로 띄우기 | 워커를 별도 파일로 두기 | GitHub Pages는 응답 머리말을 바꿀 수 없어 보안 정책을 `<meta>`로 넣는다. 별도 파일인 워커는 이 정책을 물려받지 않아 워커 안에서 외부 전송이 된다. `blob:` 워커는 물려받는다. `e2e/privacy.spec.ts`가 양쪽을 검사한다 |
| ZIP을 조금씩 풀며 실제 크기 재기 | ZIP에 적힌 크기 믿기 | 적힌 크기는 속일 수 있다. 상한을 넘는 순간 멈춘다 |
| `<hp:t>` 안의 글자만 읽기 | 칸 안의 글자를 전부 이어 붙이기 | 메모, 누름틀 설정값, 그림 설명도 XML에는 글자로 들어 있다. 이어 붙이면 화면에 없던 글이 값에 섞인다 |
| 문서의 글자는 엑셀 '텍스트' 형식으로 저장 | 앞에 작은따옴표 붙이기 | `=1+1`이 실행되지 않는 것은 같지만, 작은따옴표를 붙이면 `-2,000` 같은 값의 모양까지 바뀐다 |
| write-excel-file | ExcelJS | 쓰기만 필요하다. ExcelJS의 마지막 정식판은 2023년 10월에 나온 4.4.0이고 직접 의존하는 패키지가 9개다 |
| React | 직접 DOM 다루기 | 고른 곳 하나가 표, 목록, 원본 세 군데에 함께 나타난다. 상태를 한곳에 두는 편이 단순하다 |

보안 정책(CSP)은 `connect-src 'none'`으로 전송을 막습니다. 다만 링크를 눌러 다른 페이지로 이동하는 것까지 막는 정책은 아닙니다. 이 페이지의 바깥 링크는 GitHub 주소뿐이고 문서 내용을 싣지 않습니다.

### 값을 읽는 규칙

- **열 맞추기**: 띄어쓰기를 뺀 이름이 같으면 같은 열로 봅니다. 가장 많은 문서가 쓰는 표를 기준으로 삼고, 열이 절반도 겹치지 않는 표(결재란 등)는 모으지 않습니다. 화면에서 바꿀 수 있습니다.
- **금액**: `1,200원` `3만원` `15만 원` `△2,000` `-2,000`처럼 뜻이 하나인 모양만 숫자로 읽습니다. `1,20,000원` `약 3만원` `(2,000)`은 그대로 두고 알립니다.
- **단위**: 머리글의 `(천원)`은 곱해서 원으로 바꿉니다. 표 위에 적힌 `(단위: 천원)`도 곱하지만, 그 표에 붙은 말인지 확실하지 않으므로 확인할 곳에 남깁니다. `(단위: 천)`처럼 원으로 바꿀 수 없으면 곱하지 않고 알립니다.
- **합친 칸**: 글자는 줄마다 채우고, 금액은 한 번만 적어 합계가 부풀지 않게 합니다.
- **합계 줄**: 모으지 않고, 줄을 더한 값과 맞는지 대조합니다.
- **겹침**: 신청번호 같은 번호 열이 있으면 여러 문서에 같은 번호가 있을 때, 없으면 줄 전체가 같을 때 알립니다. 한 문서에서 번호 하나에 품목이 여러 줄 달린 것은 겹침으로 보지 않습니다.

### 실행

Node.js 24 이상이 필요합니다.

```bash
git clone https://github.com/geonu01/hwpx-table-collector.git
cd hwpx-table-collector
npm ci
npm test
npm run build
npm run preview
```

`http://localhost:4173/hwpx-table-collector/`를 열면 배포본이 나옵니다. 고치면서 볼 때는 `npm run dev`를 씁니다.

### 테스트

```bash
npm run typecheck
npm test                          # 핵심부
npx playwright install chromium   # 처음 한 번
npm run test:e2e                  # 배포본을 실제 브라우저로 검사. 먼저 npm run build
```

- **문서 읽기**: 합친 칸, 칸 안의 표, 메모, 변경 추적, 구역 순서, 끊긴 파일, 암호 문서, 외부 엔티티, 압축 폭탄, 크기를 속인 ZIP
- **값과 합계**: 손으로 더한 값과 비교하고, 음수·단위·합친 금액·소계를 확인합니다
- **엑셀**: 만든 것과 다른 라이브러리로 다시 읽어 모든 칸이 화면과 같은지, 문서의 글자가 계산식이 되지 않는지 확인합니다
- **브라우저**: 처음 연 뒤 네트워크 요청이 없는지, 인터넷을 끊어도 되는지, 페이지와 워커에서 외부 전송이 막히는지, 키보드만으로 쓸 수 있는지, 밝은 화면·어두운 화면·휴대폰 폭에서 접근성 문제와 가로 넘침이 없는지 확인합니다

### 지원하지 않는 것

- 예전 형식(`.hwp`), 암호나 문서보안이 걸린 문서, 스캔한 그림 속의 표
- '이름 | 홍길동'처럼 왼쪽에 항목, 오른쪽에 값을 적는 양식. 열 제목이 위에 있는 표만 모읍니다
- 머리말·꼬리말·각주·메모 속의 표, 그림·도형·수식 속의 글자, 한글이 자동으로 매긴 문단 번호
- 화면에서 값 고치기. 받은 엑셀에서 고치면 합계가 따라 바뀝니다
- 한 파일 12MB, 한 번에 50개, 한 문서의 표 칸 100,000개를 넘는 자료

한글 프로그램의 모든 버전과 양식에서 확인한 것은 아닙니다. 중요한 자료는 '원문' 시트와 견줘 보세요.

### 라이선스

[MIT](LICENSE)입니다. 누구나 가져다 쓰고 고칠 수 있습니다. 맡기기 전에 코드를 마음껏 돌려 보고, 맡긴 뒤에도 제약 없이 이어 쓸 수 있게 하려고 골랐습니다.

| 배포본에 들어가는 것 | 라이선스 |
|---|---|
| React, React DOM | MIT |
| fflate | MIT |
| fast-xml-parser | MIT |
| write-excel-file | MIT |
| Pretendard 글꼴 | SIL Open Font License 1.1 |

이 패키지들이 다시 쓰는 것까지 포함한 전문은 [`public/licenses.txt`](public/licenses.txt)에 있고, 배포본에도 함께 들어갑니다. 개발할 때만 쓰는 도구는 Vite·Vitest·read-excel-file(MIT), TypeScript·Playwright(Apache-2.0), axe-core(MPL-2.0)입니다.

HWPX는 국가표준 KS X 6101(OWPML)로 공개된 형식입니다. 이 프로젝트는 한글과컴퓨터, Microsoft와 관계가 없습니다. 제품 이름은 각 회사의 상표입니다.

---

## English summary

**HWPX Table Collector** gathers tables scattered across many Korean word processor documents (HWPX) into one Excel workbook, entirely inside the browser. It aligns columns whose order, spacing or currency unit differs between documents, never guesses a missing value, and points to the exact source cell for everything a person should check: empty cells, unreadable amounts, duplicate requests, totals that do not add up.

Files never leave the browser: a strict Content Security Policy blocks outgoing connections from both the page and its worker, and end-to-end tests verify it. Personal project, built with the help of AI tools. All sample documents are fictional. MIT licensed.
