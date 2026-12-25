import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import readExcelFile from "read-excel-file/node";

const sampleButton = (page: Page) => page.getByRole("button", { name: "예시 문서로 해 보기" });
const resultTitle = (page: Page) => page.locator("#result-title");

async function openResult(page: Page) {
  await page.goto("./");
  await sampleButton(page).click();
  await expect(resultTitle(page)).toHaveText("문서 8개에서 25줄을 모았습니다");
}

async function downloadExcel(page: Page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 받기" }).click()]);
  return { name: download.suggestedFilename(), sheets: await readExcelFile(readFileSync(await download.path())) };
}

test("한 번 눌러 모은 표와 확인할 곳을 보고 엑셀을 받는다", async ({ page }) => {
  await openResult(page);
  await expect(page.locator(".figure")).toContainText("7,081,000원");
  await expect(page.locator(".issue")).toHaveCount(6);
  await expect(page.locator(".data tbody tr")).toHaveCount(25);

  const { name, sheets } = await downloadExcel(page);
  expect(name).toMatch(/^모은표_\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(sheets.map((s) => s.sheet)).toEqual(["모은 표", "확인할 곳", "원문", "문서별 결과"]);
  const onScreen = await page.locator(".data tbody tr").evaluateAll((rows) => rows.map((r) => r.querySelector("td:nth-of-type(3)")!.textContent));
  expect(sheets[0]!.data.slice(1).map((row) => row[5])).toEqual(onScreen);
});

test("확인할 곳을 고르면 원본과 모은 표의 같은 자리를 짚는다", async ({ page }) => {
  await openResult(page);
  await page.getByRole("button", { name: /금액을 숫자로 읽지 못했습니다/ }).last().click();
  await expect(page.locator(".issue[data-open=true] .source-table .mark-ink")).toHaveText("567,000원(예정)");
  await expect(page.locator(".data tr[data-selected=true]")).toContainText("E-502");

  // 표에서 겹친 번호를 누르면 두 문서의 원본이 함께 나온다.
  await page.locator(".data").getByRole("button", { name: /B-202/ }).first().click();
  await expect(page.locator(".issue[data-open=true] figcaption")).toHaveText(["원본 · 비품신청서_영업팀.hwpx", "원본 · 비품신청서_매장팀.hwpx"]);
});

test("문서를 고르면 맞춘 내용과 원본이 나오고, 뺀 표를 넣을 수 있다", async ({ page }) => {
  await openResult(page);
  const list = page.locator(".documents");
  await list.getByRole("button", { name: /물류팀/ }).click();
  await expect(list).toContainText("열 순서를 다른 문서에 맞췄습니다");
  await expect(page.locator(".original .source-table")).toContainText("전동 운반차 배터리");
  await expect(page.locator(".data tbody tr")).toHaveCount(3);

  await list.getByRole("checkbox", { name: /표 2/ }).uncheck();
  await expect(resultTitle(page)).toHaveText("문서 7개에서 22줄을 모았습니다");
  await list.getByRole("checkbox", { name: /표 2/ }).check();
  await expect(resultTitle(page)).toHaveText("문서 8개에서 25줄을 모았습니다");
});

test("내 파일을 고르거나 끌어다 놓을 수 있고, 깨진 파일이 섞여도 계속한다", async ({ page }) => {
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles([
    { name: "비품신청서_총무팀.hwpx", mimeType: "application/octet-stream", buffer: readFileSync("samples/비품신청서_총무팀.hwpx") },
    { name: "깨진 파일.hwpx", mimeType: "application/octet-stream", buffer: Buffer.from("PK\u0003\u0004 망가진 내용") },
  ]);
  await expect(resultTitle(page)).toHaveText("문서 1개에서 4줄을 모았습니다");
  await expect(page.locator(".issues")).toContainText("HWPX 파일이 아니거나 손상된 파일입니다");

  await page.getByRole("button", { name: "새로 시작" }).click();
  const bytes = [...readFileSync("samples/비품신청서_영업팀.hwpx")];
  const data = await page.evaluateHandle((content) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(content)], "영업팀.hwpx"));
    return transfer;
  }, bytes);
  await page.dispatchEvent(".app", "dragover", { dataTransfer: data });
  await expect(page.locator(".drop-cover")).toBeVisible();
  await page.dispatchEvent(".app", "drop", { dataTransfer: data });
  await expect(resultTitle(page)).toHaveText("문서 1개에서 3줄을 모았습니다");
});

test("키보드만으로 처음부터 엑셀까지 쓴다", async ({ page }) => {
  await page.goto("./");
  await expect(sampleButton(page)).toBeVisible();
  const focusByTab = async (name: RegExp, limit = 80) => {
    for (let i = 0; i < limit; i++) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement;
        const outline = getComputedStyle(e).outlineStyle;
        return { text: e.textContent!.replace(/\s+/g, " ").trim(), visible: outline !== "none" };
      });
      if (name.test(focused.text)) {
        expect(focused.visible, "초점 테두리가 보여야 한다").toBe(true);
        return;
      }
    }
    throw new Error(`Tab으로 닿지 않습니다: ${name}`);
  };
  await focusByTab(/^예시 문서로 해 보기$/);
  await page.keyboard.press("Enter");
  await expect(resultTitle(page)).toBeFocused();
  await focusByTab(/^엑셀로 받기$/);
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  expect(download.suggestedFilename()).toContain("모은표");
  // Firefox는 스크롤되는 영역에도 초점을 준다. 번호로 시작하는 글이 목록의 단추다.
  await focusByTab(/^4적힌 합계가 줄의 합과 다릅니다/);
  await page.keyboard.press("Space");
  await expect(page.locator(".issue[data-open=true]")).toContainText("662,000원");
});

test("합계인지 애매한 줄은 그 자리에서 정하고, 정한 대로 합계와 엑셀이 바뀐다", async ({ page }) => {
  const { hwpx, inParagraph, simpleTable } = await import("../tests/helpers.ts");
  const rows = [["품명", "수량", "금액"], ["책상", "2", "1,000,000"], ["의자", "4", "500,000"], [{ text: "결제하실 금액", w: 2 }, { text: "1,500,000", x: 2 }]];
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles({ name: "견적.hwpx", mimeType: "application/zip", buffer: Buffer.from(hwpx(inParagraph(simpleTable(rows)))) });

  const figure = page.locator(".figure");
  const issue = page.locator(".issue[data-open=true]");
  await expect(figure).toContainText("1,500,000원");
  await expect(figure).toContainText("합계인지 확인할 줄 1개");
  await expect(issue).toContainText("'결제하실 금액' 줄을 합계로 보고 뺐습니다");
  await expect(issue.getByRole("button", { name: "합계로 보고 빼기" })).toHaveAttribute("aria-pressed", "true");

  await issue.getByRole("button", { name: "자료로 넣기" }).click();
  await expect(figure).toContainText("3,000,000원");
  await expect(figure).not.toContainText("확인할 줄");
  await expect(issue).toContainText("직접 정했습니다");
  await issue.getByRole("button", { name: "합계로 보고 빼기" }).click();
  await expect(figure).toContainText("1,500,000원");
  const { sheets } = await downloadExcel(page);
  expect(sheets[0]!.data).toHaveLength(3);
  expect(sheets[1]!.data).toHaveLength(1);
});

test("한 번에 묻는 줄이 많아도 무엇을 묻는지 제목부터 보인다", async ({ page }) => {
  const { hwpx, inParagraph, simpleTable } = await import("../tests/helpers.ts");
  const rows = [["지점", "금액"], ["강남 합계", "1,000,000"], ["서초 합계", "2,000,000"], ["송파 합계", "3,000,000"], ["마포 합계", "4,000,000"]];
  // 카드가 패널에 겨우 들어갈 때와 패널보다 길 때 스크롤되는 방식이 다르다.
  for (const count of [3, 4]) {
    await page.goto("./");
    await page.locator("input[type=file]").setInputFiles({ name: "지점.hwpx", mimeType: "application/zip", buffer: Buffer.from(hwpx(inParagraph(simpleTable(rows.slice(0, count + 1))))) });
    const title = page.locator(".issue[data-open=true] .issue-title");
    await expect(title).toContainText("'강남 합계'");
    // 고정된 머리 밑에 깔린 것은 화면 안에 있어도 보이지 않으므로, 그 자리에 실제로 무엇이 보이는지 묻는다.
    const isShown = () =>
      title.evaluate((el) => {
        const { left, top, bottom } = el.getBoundingClientRect();
        return [top + 3, bottom - 3].every((y) => el.contains(document.elementFromPoint(left + 4, y)));
      });
    await expect.poll(isShown, { message: `${count}줄을 한 번에 물을 때` }).toBe(true);
  }
});

test("합계를 적은 뒤에 더한 줄은 넣어 두고 알리며, 그 자리에서 뺄 수 있다", async ({ page }) => {
  const { hwpx, inParagraph, simpleTable } = await import("../tests/helpers.ts");
  const rows = [["품명", "단위(EA)", "수량", "금액"], ["책상", "EA", "2", "700,000"], ["의자", "EA", "1", "280,000"], ["합계", "", "", "980,000"], ["배송 설치비", "식", "1", "900,000"]];
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles({ name: "내역서.hwpx", mimeType: "application/zip", buffer: Buffer.from(hwpx(inParagraph(simpleTable(rows)))) });

  const figure = page.locator(".figure");
  const issue = page.locator(".issue[data-open=true]");
  await expect(page.locator(".data thead")).toContainText("단위(EA)");
  await expect(figure).toContainText("1,880,000원");
  await expect(figure).toContainText("적힌 합계에 없는 줄 1개를 더한 값");
  await expect(issue).toContainText("'배송 설치비' 줄은 적힌 합계에 들어 있지 않습니다");
  await expect(issue).toContainText("적힌 합계는 금액 980,000원, 모은 줄의 합은 1,880,000원");
  await issue.getByRole("button", { name: "빼기", exact: true }).click();
  await expect(figure).toContainText("980,000원");
  await expect(figure).not.toContainText("더한 값");
});

test("다른 줄의 합과 같은 줄은 총액 옆에서 알리고, 눌러서 그 자리에서 뺄 수 있다", async ({ page }) => {
  const { hwpx, inParagraph, simpleTable } = await import("../tests/helpers.ts");
  const rows = [["사업", "사업비", "국비"], ["도로 정비", "7,000,000", "4,200,000"], ["1공구", "3,000,000", "1,800,000"], ["2공구", "4,000,000", "2,400,000"], ["공원 조성", "3,000,000", "1,800,000"]];
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles({ name: "재원표.hwpx", mimeType: "application/zip", buffer: Buffer.from(hwpx(inParagraph(simpleTable(rows)))) });

  const figure = page.locator(".figure");
  const issue = page.locator(".issue[data-open=true]");
  await expect(page.locator("#issues-title")).toContainText("확인할 곳 0");
  await expect(issue).toHaveCount(0);
  await expect(page.locator(".issues")).not.toContainText("찾은 곳은 없습니다");
  await figure.getByRole("button", { name: "두 번 더했는지 볼 곳 1군데" }).click();
  await expect(issue).toContainText("'도로 정비' 줄이 바로 아래 2줄의 합과 같습니다");
  await expect(page.locator(".data tr[data-selected=true]")).toContainText("도로 정비");
  await issue.getByRole("button", { name: "합계로 보고 빼기" }).click();
  await expect(figure).not.toContainText("볼 곳");
  await expect(page.locator(".data tbody tr")).toHaveCount(3);
  await expect(issue).toContainText("직접 정했습니다");
});

test("총괄표와 세부표를 함께 적은 문서는 한 번만 더하고, 표를 다시 넣을 수 있다", async ({ page }) => {
  const { hwpx, inParagraph, simpleTable } = await import("../tests/helpers.ts");
  const summary = [["구분", "예산액"], ["인건비", "3,000,000"], ["운영비", "2,000,000"], ["합계", "5,000,000"]];
  const detail = [["구분", "산출근거", "예산액"], ["급여", "1명", "2,500,000"], ["수당", "5회", "500,000"], ["임차료", "1개월", "1,200,000"], ["통신비", "8대", "800,000"], ["합계", "", "5,000,000"]];
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles({ name: "예산안.hwpx", mimeType: "application/zip", buffer: Buffer.from(hwpx(inParagraph(simpleTable(summary)) + inParagraph(simpleTable(detail)))) });

  const figure = page.locator(".figure");
  const issue = page.locator(".issue[data-open=true]");
  await expect(figure).toContainText("5,000,000원");
  await expect(figure).toContainText("총괄표로 보고 뺀 표 1개");
  await expect(issue).toContainText("표 1을 총괄표로 보고 뺐습니다");
  await expect(issue.locator("figcaption")).toHaveText(["원본 · 예산안.hwpx · 표 1", "원본 · 예산안.hwpx · 표 2"]);
  await issue.getByRole("button", { name: "모두 더하기" }).click();
  await expect(figure).toContainText("10,000,000원");
  await expect(issue).toContainText("표 1은 직접 정했습니다");
  await issue.getByRole("button", { name: "표 1 빼기" }).click();
  await expect(figure).toContainText("5,000,000원");

  // 두 번 적힌 줄을 빼면 총액은 그 줄의 금액만큼만 줄고, 빠져 있던 총괄표는 돌아오지 않는다.
  const head = ["품명", "수량", "단가", "금액"];
  const parts = [head, ["사무용품", "1식", "500,000", "500,000"], ["가구", "1식", "800,000", "800,000"]];
  const items = [head, ["펜", "10", "10,000", "100,000"], ["펜", "10", "10,000", "100,000"], ["종이", "10", "30,000", "300,000"], ["책상", "2", "250,000", "500,000"], ["의자", "3", "100,000", "300,000"]];
  await page.locator("input[type=file]").setInputFiles({ name: "구매.hwpx", mimeType: "application/zip", buffer: Buffer.from(hwpx(inParagraph(simpleTable(parts)) + inParagraph(simpleTable(items)))) });
  await expect(figure).toContainText("1,300,000원");
  await figure.getByRole("button", { name: "금액이 같은 이웃 줄도 모두 더한 값" }).click();
  await issue.getByRole("button", { name: "앞줄 빼기" }).click();
  await expect(figure).toContainText("1,200,000원");
  await expect(figure).toContainText("총괄표로 보고 뺀 표 1개");
  await expect(issue).toContainText("'펜' 줄은 직접 정했습니다");
  await expect(issue.getByRole("button", { name: "이 줄 빼기" })).toHaveAttribute("aria-pressed", "true");
  const { sheets } = await downloadExcel(page);
  expect(sheets[0]!.data).toHaveLength(5);
  await issue.getByRole("button", { name: "자료로 넣기" }).click();
  await expect(figure).toContainText("1,300,000원");

  // 세부표를 끄면 총괄표를 대신 더하고, 그 사실을 총액 옆에서 알린다.
  await page.locator(".document-row", { hasText: "구매" }).click();
  await page.locator(".table-choice", { hasText: "표 2" }).getByRole("checkbox").uncheck();
  await expect(figure).toContainText("1,300,000원");
  await expect(figure).not.toContainText("총괄표로 보고 뺀 표");
  await figure.getByRole("button", { name: "뺀 세부표 대신 총괄표를 더한 값" }).click();
  await expect(issue).toContainText("표 2를 빼서 총괄표인 표 1을 대신 더했습니다");
  await expect(issue.getByRole("button", { name: "표 1 더하기" })).toHaveAttribute("aria-pressed", "true");
});

test("줄을 모두 빼면 표를 못 찾은 것이 아니라 모은 줄이 없다고 알린다", async ({ page }) => {
  const { hwpx, inParagraph, simpleTable } = await import("../tests/helpers.ts");
  const rows = [["지점", "금액"], ["강남 합계", "1,000,000"], ["서초 합계", "2,000,000"]];
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles({ name: "지점.hwpx", mimeType: "application/zip", buffer: Buffer.from(hwpx(inParagraph(simpleTable(rows)))) });
  await page.locator(".issue[data-open=true]").getByRole("button", { name: "합계로 보고 빼기" }).click();
  await expect(resultTitle(page)).toHaveText("모은 줄이 없습니다");
  await expect(page.locator(".summary-text")).toContainText("다시 넣을 수 있습니다");
  await page.locator(".issue[data-open=true]").getByRole("button", { name: "자료로 넣기" }).click();
  await expect(resultTitle(page)).toHaveText("문서 1개에서 1줄을 모았습니다");
});

test("찾은 곳이 없어도 그대로 써도 된다고 말하지 않는다", async ({ page }) => {
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles({ name: "총무팀.hwpx", mimeType: "application/zip", buffer: readFileSync("samples/비품신청서_총무팀.hwpx") });
  await expect(page.locator(".issues")).toContainText("원본과 견줘 보세요");
  await expect(page.locator("body")).not.toContainText("그대로 쓰면");
});

test("큰 표도 나눠 그리고, 짚은 곳까지 바로 간다", async ({ page }) => {
  const { hwpx, inParagraph, simpleTable } = await import("../tests/helpers.ts");
  const rows = [["신청번호", "품명", "금액"], ...Array.from({ length: 2000 }, (_, i) => [`N-${i}`, `물건 ${i}`, i === 1500 ? "미정" : "1,000"])];
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles({ name: "큰 표.hwpx", mimeType: "application/zip", buffer: Buffer.from(hwpx(inParagraph(simpleTable(rows)))) });
  await expect(resultTitle(page)).toHaveText("문서 1개에서 2,000줄을 모았습니다");
  await expect(page.locator(".data tr[data-selected=true]")).toBeInViewport();
  expect(await page.locator(".data tbody tr").count()).toBeLessThan(2000);
});
