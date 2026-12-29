import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { SaxesParser } from "saxes";
import pool from "@/lib/db";
import { ensureVersionPdf, getSignedUrl, type FileVersion } from "@/lib/documentFileVersions";
import { convertDownloadedDocx, downloadDocx } from "@/lib/docxToPdf";
import { ossClient } from "@/lib/ossClient";

const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const PART_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.";

// 按 DOCX 部件类型清空所有节的首页、奇偶页和默认页眉页脚。
// 保留正文、节设置、关系和共享图片，避免误删正文中复用的资源。
export async function clearWordMargins(source: Buffer): Promise<Buffer | null> {
  const zip = await JSZip.loadAsync(source);
  const manifest = zip.file("[Content_Types].xml");
  if (!manifest || !zip.file("word/document.xml")) throw new Error("Invalid process DOCX");
  let changed = false;
  const parser = new SaxesParser({ xmlns: true });
  parser.on("opentag", ({ local, attributes }) => {
    if (local !== "Override") return;
    const type = attributes.ContentType?.value;
    const root = type === PART_TYPE + "header+xml" ? "hdr"
      : type === PART_TYPE + "footer+xml" ? "ftr" : null;
    if (!root) return;
    const path = attributes.PartName?.value.slice(1);
    if (!path || !zip.file(path) || path === "word/document.xml") {
      throw new Error("Invalid Word header/footer part");
    }
    zip.file(path, `<w:${root} xmlns:w="${WORD_NS}"><w:p/></w:${root}>`);
    changed = true;
  });
  parser.write(await manifest.async("string")).close();
  return changed ? zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) : null;
}

export async function knowledgeProcessPdf(
  documentId: string,
  version: Pick<FileVersion, "version" | "objectKey">,
  datasetId: string,
  fileId?: number
): Promise<string> {
  const { rows } = await pool.query(
    `SELECT settings->'includeWordHeadersFooters' AS keep
     FROM datasets d WHERE d.id = $1 AND ($2::bigint IS NULL OR EXISTS (
       SELECT 1 FROM knowledge_files f WHERE f.id = $2 AND f.dataset_id = d.id
     ))`,
    [datasetId, fileId ?? null]
  );
  if (!rows.length) throw new Error("Process knowledge dataset or file not found");
  if (rows[0].keep === true) return ensureVersionPdf(documentId, version.version);

  const deadline = Date.now() + 120_000;
  const source = await downloadDocx(await getSignedUrl(version.objectKey), deadline);
  const cleaned = await clearWordMargins(source);
  if (!cleaned) return ensureVersionPdf(documentId, version.version);

  // OnlyOffice 需要可下载的 URL。临时 Word 和知识库 PDF 均独立于 OA 版本缓存。
  const name = `${documentId}_v${version.version}_kb_${randomUUID()}`;
  const objectKey = await ossClient.upload({
    filename: name + ".docx",
    content: new Uint8Array(cleaned),
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    category: "process-documents",
  });
  try {
    const pdf = await convertDownloadedDocx(await getSignedUrl(objectKey, 300), cleaned, deadline);
    return await ossClient.upload({
      filename: name + ".pdf",
      content: new Uint8Array(pdf),
      contentType: "application/pdf",
      category: "process-documents",
    });
  } finally {
    await ossClient.delete({ objectKey }).catch(() => {
      console.warn("[KB AutoUpload] Failed to remove temporary Word file", objectKey);
    });
  }
}
