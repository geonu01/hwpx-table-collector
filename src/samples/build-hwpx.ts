// 예시용 HWPX 문서를 만든다. 데모, 테스트, samples 폴더의 파일이 모두 이 함수에서 나온다.
// 한글 프로그램에서도 열리는 문서가 되도록 쪽 설정·글꼴·테두리 정보까지 갖춘다.
import { strToU8, zipSync, type Zippable } from "fflate";

export interface CellSpec {
  text: string;
  /** 앞 칸 바로 뒤가 아닌 자리에 놓을 때만 적는다. */
  x?: number;
  w?: number;
  h?: number;
}

export interface TableSpec {
  rows: (string | CellSpec)[][];
  /** 열 너비의 비율 */
  widths: number[];
  /** 회색 바탕을 넣을 머리글 줄 수 */
  headerRows?: number;
  align?: "full" | "right";
}

export type Block = { p: string; style?: "title" | "center" | "right" } | { table: TableSpec };

const NS = {
  hp: "http://www.hancom.co.kr/hwpml/2011/paragraph",
  hs: "http://www.hancom.co.kr/hwpml/2011/section",
  hc: "http://www.hancom.co.kr/hwpml/2011/core",
  hh: "http://www.hancom.co.kr/hwpml/2011/head",
  ha: "http://www.hancom.co.kr/hwpml/2011/app",
  hpf: "http://www.hancom.co.kr/schema/2011/hpf",
  opf: "http://www.idpf.org/2007/opf/",
};
const xmlns = (...names: (keyof typeof NS)[]) => names.map((n) => `xmlns:${n}="${NS[n]}"`).join(" ");
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A4 세로, 좌우 여백 30mm. 단위는 HWPUNIT(1/7200인치)이다.
const BODY_WIDTH = 42520;
const ROW_HEIGHT = 2000;

const PARA = { left: 0, center: 1, right: 2 } as const;
const CHAR = { body: 0, title: 1, cell: 2, heading: 3 } as const;
const BORDER = { none: 1, solid: 2, heading: 3 } as const;

const paragraph = (inner: string, para: number, char: number) =>
  `<hp:p id="0" paraPrIDRef="${para}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${char}">${inner}</hp:run></hp:p>`;

const textNode = (text: string) => `<hp:t>${escapeXml(text).replace(/\n/g, "<hp:lineBreak/>")}</hp:t>`;

/** 표 하나의 XML. attributes로 일부러 틀린 값을 넣어 예외 상황을 시험할 수 있다. */
export function tableXml({ rows, widths, headerRows = 1, align = "full" }: TableSpec, id = 1): string {
  const total = align === "full" ? BODY_WIDTH : Math.round(BODY_WIDTH * 0.42);
  const unit = total / widths.reduce((a, b) => a + b, 0);
  const span = (x: number, w: number) => Math.round(widths.slice(x, x + w).reduce((a, b) => a + b, 0) * unit);
  const body = rows
    .map((row, y) => {
      let next = 0;
      const cells = row.map((input) => {
        const { text, x = next, w = 1, h = 1 } = typeof input === "string" ? { text: input } : input;
        next = x + w;
        const isHeading = y < headerRows;
        const char = isHeading ? CHAR.heading : CHAR.cell;
        const para = !isHeading && /^\d[\d,]*(만?원)?(\(.+\))?$/.test(text) ? PARA.right : PARA.center;
        return (
          `<hp:tc name="" header="${isHeading ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${isHeading ? BORDER.heading : BORDER.solid}">` +
          `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">` +
          `${paragraph(textNode(text), para, char)}</hp:subList>` +
          `<hp:cellAddr colAddr="${x}" rowAddr="${y}"/><hp:cellSpan colSpan="${w}" rowSpan="${h}"/>` +
          `<hp:cellSz width="${span(x, w)}" height="${ROW_HEIGHT * h}"/><hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>`
        );
      });
      return `<hp:tr>${cells.join("")}</hp:tr>`;
    })
    .join("");
  return (
    `<hp:tbl id="${1_000_000 + id}" zOrder="${id}" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" ` +
    `rowCnt="${rows.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="${BORDER.solid}" noAdjust="0">` +
    `<hp:sz width="${total}" widthRelTo="ABSOLUTE" height="${ROW_HEIGHT * rows.length}" heightRelTo="ABSOLUTE" protect="0"/>` +
    `<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>` +
    `<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="510" right="510" top="141" bottom="141"/>${body}</hp:tbl>`
  );
}

const PAGE_SETUP = (() => {
  const note = (tag: string, place: string) =>
    `<hp:${tag}><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/>` +
    `<hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="${place}" beneathText="0"/></hp:${tag}>`;
  const border = ["BOTH", "EVEN", "ODD"]
    .map(
      (type) =>
        `<hp:pageBorderFill type="${type}" borderFillIDRef="${BORDER.none}" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>`,
    )
    .join("");
  return (
    `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="0" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">` +
    `<hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>` +
    `<hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/>` +
    `<hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>` +
    `<hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY"><hp:margin header="4252" footer="4252" gutter="0" left="8504" right="8504" top="5668" bottom="4252"/></hp:pagePr>` +
    `${note("footNotePr", "EACH_COLUMN")}${note("endNotePr", "END_OF_DOCUMENT")}${border}</hp:secPr>` +
    `<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>`
  );
})();

function sectionXml(blocks: Block[]): string {
  const body = blocks.map((block, i) => {
    if ("table" in block) return paragraph(`${tableXml(block.table, i)}<hp:t/>`, block.table.align === "right" ? PARA.right : PARA.left, CHAR.body);
    const para = block.style === "right" ? PARA.right : block.style ? PARA.center : PARA.left;
    return paragraph(textNode(block.p), para, block.style === "title" ? CHAR.title : CHAR.body);
  });
  return wrapSection(paragraph(PAGE_SETUP, PARA.left, CHAR.body) + body.join(""));
}

export const wrapSection = (inner: string) => `${XML}<hs:sec ${xmlns("hs", "hp", "hc")}>${inner}</hs:sec>`;

const HEADER = (() => {
  const LANGUAGES = ["HANGUL", "LATIN", "HANJA", "JAPANESE", "OTHER", "SYMBOL", "USER"];
  const each = (value: string | number) => LANGUAGES.map((l) => `${l.toLowerCase()}="${value}"`).join(" ");
  const font = (id: number, face: string) =>
    `<hh:font id="${id}" face="${face}" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" weight="8" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/></hh:font>`;
  const fonts = LANGUAGES.map((l) => `<hh:fontface lang="${l}" fontCnt="2">${font(0, "함초롬돋움")}${font(1, "함초롬바탕")}</hh:fontface>`).join("");
  const side = (type: string) =>
    ["left", "right", "top", "bottom"].map((s) => `<hh:${s}Border type="${type}" width="0.12 mm" color="#000000"/>`).join("");
  const borderFill = (id: number, line: string, fill = "") =>
    `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${side(line)}<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>${
      fill && `<hc:fillBrush><hc:winBrush faceColor="${fill}" hatchColor="#FF000000" alpha="0"/></hc:fillBrush>`
    }</hh:borderFill>`;
  const charPr = (id: number, height: number, face: number, bold = false) =>
    `<hh:charPr id="${id}" height="${height}" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="${BORDER.none}">` +
    `<hh:fontRef ${each(face)}/><hh:ratio ${each(100)}/><hh:spacing ${each(0)}/><hh:relSz ${each(100)}/><hh:offset ${each(0)}/>${bold ? "<hh:bold/>" : ""}` +
    `<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#B2B2B2" offsetX="10" offsetY="10"/></hh:charPr>`;
  const paraPr = (id: number, align: string) =>
    `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0"><hh:align horizontal="${align}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/>` +
    `<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="BREAK_WORD" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/>` +
    `<hh:margin>${["intent", "left", "right", "prev", "next"].map((m) => `<hc:${m} value="0" unit="HWPUNIT"/>`).join("")}</hh:margin><hh:lineSpacing type="PERCENT" value="150" unit="HWPUNIT"/>` +
    `<hh:border borderFillIDRef="${BORDER.none}" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`;
  return (
    `${XML}<hh:head ${xmlns("hh", "hc", "hp")} version="1.4" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>` +
    `<hh:fontfaces itemCnt="7">${fonts}</hh:fontfaces>` +
    `<hh:borderFills itemCnt="3">${borderFill(BORDER.none, "NONE")}${borderFill(BORDER.solid, "SOLID")}${borderFill(BORDER.heading, "SOLID", "#E8E8E8")}</hh:borderFills>` +
    `<hh:charProperties itemCnt="4">${charPr(CHAR.body, 1050, 1)}${charPr(CHAR.title, 1800, 0, true)}${charPr(CHAR.cell, 950, 1)}${charPr(CHAR.heading, 950, 0, true)}</hh:charProperties>` +
    `<hh:tabProperties itemCnt="1"><hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/></hh:tabProperties>` +
    `<hh:paraProperties itemCnt="3">${paraPr(PARA.left, "JUSTIFY")}${paraPr(PARA.center, "CENTER")}${paraPr(PARA.right, "RIGHT")}</hh:paraProperties>` +
    `<hh:styles itemCnt="1"><hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/></hh:styles></hh:refList>` +
    `<hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument><hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption></hh:head>`
  );
})();

const item = (id: string, href: string) => `<opf:item id="${id}" href="${href}" media-type="application/xml"/>`;

/** 본문 XML과 문서 정보를 HWPX(ZIP)로 묶는다. extra로 항목을 더하거나 바꿔 예외 문서를 만든다. */
export function packHwpx(sections: string[], title = "", extra: Zippable = {}): Uint8Array {
  const files: Zippable = {
    // 형식 표준은 mimetype을 맨 앞에, 압축하지 않고 두게 한다.
    mimetype: [strToU8("application/hwp+zip"), { level: 0 }],
    "version.xml": strToU8(
      `${XML}<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="0" micro="5" buildNumber="0" os="1" xmlVersion="1.4" application="hwpx-table-collector sample" appVersion="1.0"/>`,
    ),
    "settings.xml": strToU8(`${XML}<ha:HWPApplicationSetting ${xmlns("ha")}><ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>`),
    "META-INF/container.xml": strToU8(
      `${XML}<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" ${xmlns("hpf")}><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/></ocf:rootfiles></ocf:container>`,
    ),
    "META-INF/manifest.xml": strToU8(`${XML}<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`),
    "Contents/content.hpf": strToU8(
      `${XML}<opf:package ${xmlns("opf")} version="" unique-identifier="" id=""><opf:metadata><opf:title>${escapeXml(title)}</opf:title><opf:language>ko</opf:language></opf:metadata>` +
        `<opf:manifest>${item("header", "Contents/header.xml")}${sections.map((_, i) => item(`section${i}`, `Contents/section${i}.xml`)).join("")}${item("settings", "settings.xml")}</opf:manifest>` +
        `<opf:spine><opf:itemref idref="header" linear="yes"/>${sections.map((_, i) => `<opf:itemref idref="section${i}" linear="yes"/>`).join("")}</opf:spine></opf:package>`,
    ),
    "Contents/header.xml": strToU8(HEADER),
  };
  sections.forEach((xml, i) => (files[`Contents/section${i}.xml`] = strToU8(xml)));
  // 만들 때마다 파일이 달라지지 않도록 시각을 고정한다.
  return zipSync({ ...files, ...extra }, { mtime: new Date(2027, 0, 4, 9) });
}

export const buildHwpx = (title: string, blocks: Block[]) => packHwpx([sectionXml(blocks)], title);
