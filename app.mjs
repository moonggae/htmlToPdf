import fs from "fs";
import path from "path";
import puppeteer from "puppeteer";
import { PDFDocument } from "pdf-lib";

/**
 * 설정
 */
const INPUT_DIR = path.resolve("./slides");   // HTML들이 있는 폴더
const OUTPUT_PDF = path.resolve("./out/output.pdf");

// 원하는 페이지(=슬라이드) 크기: 1280x720 px
const PAGE_PX = { width: 1280, height: 720 };

// Puppeteer PDF는 "인쇄" 엔진이라 보통 inch 단위를 씁니다.
// 96dpi 기준 px -> inch 변환 (크롬 print에서 흔히 쓰는 가정)
const DPI = 96;
const pageIn = {
  width: `${PAGE_PX.width / DPI}in`,
  height: `${PAGE_PX.height / DPI}in`,
};

// HTML 파일 목록 읽기 (파일명 정렬)
function listHtmlFiles(dir) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(".html"))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

async function htmlToSinglePagePdfBuffer(browser, htmlPath) {
  const page = await browser.newPage();

  // 화면 viewport도 1280x720로 (레이아웃이 화면 기준이면 중요)
  await page.setViewport({ width: PAGE_PX.width, height: PAGE_PX.height, deviceScaleFactor: 1 });

  const fileUrl = `file://${htmlPath}`;
  await page.goto(fileUrl, { waitUntil: "networkidle0" });

  // 페이지 사이즈를 확실히 고정하고 싶으면 @page를 주입 + preferCSSPageSize 사용
//   await page.addStyleTag({
//     content: `
//       @page { size: ${PAGE_PX.width}px ${PAGE_PX.height}px; margin: 0; }
//       html, body { margin: 0 !important; padding: 0 !important; }
//     `,
//   });

    await page.addStyleTag({
    content: `
        @page { size: ${PAGE_PX.width}px ${PAGE_PX.height}px; margin: 0; }

        @media print {
        /* 모든 요소의 박스 쉐도우 제거 */
        *, *::before, *::after {
            box-shadow: none !important;
        }

        /* (선택) 텍스트 그림자도 제거 */
        *, *::before, *::after {
            text-shadow: none !important;
        }

        /* (선택) filter: drop-shadow도 쓰는 경우가 있어 같이 제거 */
        *, *::before, *::after {
            filter: none !important;
        }
        }
    `
    });



  // PDF 생성 (배경 포함)
  const pdfBuffer = await page.pdf({
    printBackground: true,
    preferCSSPageSize: true,
    // 혹시 preferCSSPageSize가 먹지 않는 경우를 대비한 백업:
    width: pageIn.width,
    height: pageIn.height,
    margin: { top: "0in", right: "0in", bottom: "0in", left: "0in" },
    pageRanges: "1",
  });

  await page.close();
  return pdfBuffer;
}

async function mergePdfBuffers(buffers) {
  const merged = await PDFDocument.create();

  for (const buf of buffers) {
    const doc = await PDFDocument.load(buf);
    const pages = await merged.copyPages(doc, doc.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
  }

  return await merged.save();
}

async function main() {
  const files = listHtmlFiles(INPUT_DIR);
  if (files.length === 0) {
    console.error(`No .html files found in: ${INPUT_DIR}`);
    process.exit(1);
  }

  const browser = await puppeteer.launch({
    headless: "new",
    // 로컬 file:// 안에서 리소스 로딩이 필요한 경우 도움
    args: ["--allow-file-access-from-files"],
  });

  try {
    const pdfBuffers = [];
    for (const f of files) {
      const full = path.join(INPUT_DIR, f);
      console.log(`Rendering: ${f}`);
      pdfBuffers.push(await htmlToSinglePagePdfBuffer(browser, full));
    }

    const mergedBytes = await mergePdfBuffers(pdfBuffers);
    fs.writeFileSync(OUTPUT_PDF, mergedBytes);
    console.log(`✅ Done: ${OUTPUT_PDF}`);
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
