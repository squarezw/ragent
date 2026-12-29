import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import JSZip from "jszip";

const require = createRequire(import.meta.url);
function load(name, mocks) {
  const src = readFileSync(new URL("../lib/" + name + ".ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  new Function("require", "exports", outputText)(id => mocks[id] ?? require(id), exports);
  return exports;
}

const parts = ["header1", "footer1", "header2", "footer2", "header3", "footer3"];
async function fixture(names = parts) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    names.map(n => `<Override PartName="/word/${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${n.slice(0,-1)}+xml"/>`).join("") + "</Types>");
  for (const n of names) zip.file("word/" + n + ".xml", "company address");
  zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/><w:sectPr/></w:pPr><w:r><w:t>标题</w:t></w:r></w:p><w:tbl/><w:sectPr/></w:body></w:document>');
  zip.file("word/media/shared.png", Buffer.from([1, 2, 3]));
  return zip.generateAsync({ type: "nodebuffer" });
}

function setup({ keep, mapping = null, fail = false, missing = false } = {}) {
  const uploads = [], deleted = [], posts = [], cache = [];
  const mocks = {
    "@/lib/db": { query: async sql => ({ rows: missing && sql.includes("FROM datasets") ? [] : [sql.includes("FROM users") ? { id: 1 } : { keep }] }) },
    "@/lib/documentFileVersions": {
      getLatestVersion: async () => ({ version: 5, objectKey: "original" }),
      getSignedUrl: async key => key,
      ensureVersionPdf: async (...args) => { cache.push(args); return "oa.pdf"; },
    },
    "@/lib/ossClient": { ossClient: {
      upload: async obj => { uploads.push(obj); return obj.filename; },
      delete: async ({ objectKey }) => deleted.push(objectKey),
      sign: async ({ objectKey }) => ({ url: objectKey }),
    } },
    "@/lib/docxToPdf": {
      downloadDocx: async key => { assert.equal(key, "original"); return fixture(); },
      convertDownloadedDocx: async (url, bytes) => {
        assert.equal(url, uploads[0].filename);
        assert.deepEqual(Buffer.from(uploads[0].content), bytes);
        if (fail) throw new Error("conversion failed");
        return Buffer.from("pdf");
      },
    },
    "@/lib/tenantMapping": { getTenantIdByCompanyCode: () => 1, getDatasetIdByCompanyCode: () => "target" },
    "@/lib/znKbSyncClient": { getKbSync: async () => mapping, putKbSync: async () => {} },
    "@/lib/mimeTypes": { stripDocxExtension: s => s },
    jsonwebtoken: { sign: () => "test" },
    axios: { post: async (url, body) => { posts.push([url, body]); return { data: { success: true, file_id: 7 } }; } },
  };
  const helper = load("knowledgeProcessPdf", mocks);
  const service = load("knowledgeAutoUpload", { ...mocks, "@/lib/knowledgeProcessPdf": helper });
  const run = () => service.uploadApprovedDocToKnowledgeBase({ documentId: "doc", documentName: "policy", companyCode: "test" });
  return { ...helper, run, uploads, deleted, posts, cache };
}

test("clears all six Word parts without changing source, body or shared media", async () => {
  const { clearWordMargins } = setup();
  const src = await fixture();
  const original = Buffer.from(src);
  const zip = await JSZip.loadAsync(await clearWordMargins(src));
  assert.deepEqual(src, original);
  for (const n of parts) {
    const xml = await zip.file("word/" + n + ".xml").async("string");
    assert.doesNotMatch(xml, /company address/);
    assert.match(xml, n.startsWith("header") ? /^<w:hdr / : /^<w:ftr /);
  }
  const before = await JSZip.loadAsync(src);
  for (const path of ["word/document.xml", "word/media/shared.png"]) {
    assert.deepEqual(await zip.file(path).async("nodebuffer"), await before.file(path).async("nodebuffer"));
  }
  assert.equal(await clearWordMargins(await fixture([])), null);
  await assert.rejects(clearWordMargins(Buffer.from("broken")));
});

const existing = { datasetId: "target", kbFileId: 7 };
for (const [keep, mapping] of [[undefined, null], [false, existing], ["true", null]]) {
  test(`separate KB PDF for ${JSON.stringify(keep)} on ${mapping ? "replace" : "register"}`, async () => {
    const s = setup({ keep, mapping });
    await s.run();
    assert.deepEqual(s.cache, []);
    assert.deepEqual(s.deleted, [s.uploads[0].filename]);
    assert.match(s.posts[0][0], mapping ? /replace$/ : /register$/);
    assert.equal(s.posts[0][1].object_key, s.uploads[1].filename);
    assert.match(s.posts[0][1].object_key, /_kb_.*\.pdf$/);
  });
}
test("opt in reuses the exact OA version", async () => {
  const s = setup({ keep: true });
  await s.run();
  assert.deepEqual(s.cache, [["doc", 5]]);
  assert.equal(s.posts[0][1].object_key, "oa.pdf");
  assert.equal(s.uploads.length, 0);
});
test("conversion failure cleans temporary copy and never replaces the KB file", async () => {
  const s = setup({ fail: true, mapping: existing });
  await assert.rejects(s.run(), /conversion failed/);
  assert.deepEqual(s.deleted, [s.uploads[0].filename]);
  assert.deepEqual(s.posts, []);
  assert.deepEqual(s.cache, []);
});
test("missing dataset or stale mapping stops before conversion", async () => {
  for (const opts of [{ missing: true }, { mapping: { ...existing, datasetId: "other" } }]) {
    const s = setup(opts);
    await assert.rejects(s.run(), /dataset/);
    assert.deepEqual(s.uploads, []);
  }
});
