import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = join(fileURLToPath(new URL("..", import.meta.url)));
const outputDir = join(projectRoot, "client", "src", "content", "full-textbooks");
const correctedManifestPath = join(projectRoot, ".tmp-knowledge-corpus", "corrected", "manifest.json");

const expectedSources = {
  "source-1": { chunkCount: 21, sourceLines: 1210, minCharacters: 120000 },
  "source-2": { chunkCount: 40, sourceLines: 1563, minCharacters: 250000 },
  "source-3": { chunkCount: 29, sourceLines: 975, minCharacters: 185000 },
};

function fail(message) {
  throw new Error(`[教材完整性驗證失敗] ${message}`);
}

function parseChunkPath(path) {
  const match = path.match(/(source-\d+)-chunk-(\d+)\.txt$/);
  if (!match) fail(`無法解析分段檔名：${path}`);
  return { sourceId: match[1], chunk: Number(match[2]) };
}

function extractCorrectedBody(markdown, sourcePath) {
  const startMarker = "## 完整校訂本文";
  const endMarker = "\n## 校訂紀錄";
  const start = markdown.indexOf(startMarker);
  if (start < 0) fail(`校訂檔缺少「完整校訂本文」標記：${sourcePath}`);
  const afterStart = markdown.slice(start + startMarker.length).replace(/^\s+/, "");
  const end = afterStart.indexOf(endMarker);
  return (end >= 0 ? afterStart.slice(0, end) : afterStart).trim();
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const textbookManifest = JSON.parse(await readFile(join(outputDir, "manifest.json"), "utf8"));
if (!Array.isArray(textbookManifest) || textbookManifest.length !== Object.keys(expectedSources).length) {
  fail("輸出 manifest 必須只列出三本教材");
}

const correctedManifestAvailable = await exists(correctedManifestPath);
const correctedManifest = correctedManifestAvailable ? JSON.parse(await readFile(correctedManifestPath, "utf8")) : [];
const correctedBySource = new Map();
for (const item of correctedManifest) {
  const { sourceId, chunk } = parseChunkPath(item.sourceChunkPath);
  const entries = correctedBySource.get(sourceId) ?? [];
  entries.push({ ...item, chunk });
  correctedBySource.set(sourceId, entries);
}

const results = [];
for (const [sourceId, requirements] of Object.entries(expectedSources)) {
  const manifestItem = textbookManifest.find(item => item.sourceId === sourceId);
  if (!manifestItem) fail(`輸出 manifest 缺少 ${sourceId}`);
  if (manifestItem.chunkCount !== requirements.chunkCount) fail(`${sourceId} 的分段數應為 ${requirements.chunkCount}，實際為 ${manifestItem.chunkCount}`);

  const outputPath = join(outputDir, `${sourceId}.md`);
  const fullText = await readFile(outputPath, "utf8");
  if (fullText.length !== manifestItem.characterCount) fail(`${sourceId} 的 manifest 字數與檔案不一致`);
  if (fullText.length < requirements.minCharacters) fail(`${sourceId} 的內容長度低於最低完整性門檻`);
  if (!fullText.startsWith(`# ${sourceId} 校訂全文教材`)) fail(`${sourceId} 缺少全文教材標題`);
  if (!fullText.includes("保留可辨識原意與來源行號")) fail(`${sourceId} 缺少校訂與來源追溯揭露`);
  if (/(?:^|\n)\s*(?:以下省略|\[?同上\]?|\[?略\]?)\s*(?=\n|$)/m.test(fullText)) {
    fail(`${sourceId} 出現疑似省略內容的獨立佔位文字`);
  }

  const entries = correctedBySource.get(sourceId) ?? [];
  if (correctedManifestAvailable) {
    if (entries.length !== requirements.chunkCount) fail(`${sourceId} 在校訂 manifest 中的分段數不完整`);
    const orderedEntries = [...entries].sort((a, b) => a.chunk - b.chunk);
    let previousEnd = 0;
    let previousMarkerIndex = -1;
    for (const [index, entry] of orderedEntries.entries()) {
      const [startLine, endLine] = entry.sourceLineRange.split("-").map(Number);
      if (startLine !== previousEnd + 1) fail(`${sourceId} 的來源行號在 ${entry.sourceLineRange} 前不連續`);
      previousEnd = endLine;
      const marker = `<!-- source:${sourceId}; lines:${entry.sourceLineRange}; chunk:${entry.chunk}/${requirements.chunkCount} -->`;
      const markerIndex = fullText.indexOf(marker);
      if (markerIndex < 0) fail(`${sourceId} 缺少 ${entry.sourceLineRange} 的來源標記`);
      if (fullText.indexOf(marker, markerIndex + marker.length) >= 0) fail(`${sourceId} 的 ${entry.sourceLineRange} 來源標記重複`);
      if (markerIndex <= previousMarkerIndex) fail(`${sourceId} 的來源分段順序錯誤`);
      previousMarkerIndex = markerIndex;
      const correctedBody = extractCorrectedBody(await readFile(entry.correctedFilePath, "utf8"), entry.correctedFilePath);
      if (!fullText.includes(correctedBody)) fail(`${sourceId} 的 ${entry.sourceLineRange} 校訂本文未完整組裝`);
      if (index + 1 === orderedEntries.length && endLine !== requirements.sourceLines) {
        fail(`${sourceId} 最終來源行號應為 ${requirements.sourceLines}，實際為 ${endLine}`);
      }
    }
  } else {
    const markers = [...fullText.matchAll(new RegExp(`<!-- source:${sourceId}; lines:[^;]+; chunk:(\\d+)\\/${requirements.chunkCount} -->`, "g"))];
    if (markers.length !== requirements.chunkCount) fail(`${sourceId} 在發行版中找不到全部 ${requirements.chunkCount} 個來源標記`);
  }

  results.push({ sourceId, characters: fullText.length, chunks: requirements.chunkCount, sourceLines: requirements.sourceLines });
}

console.log(JSON.stringify({ status: "ok", correctionManifest: correctedManifestAvailable ? "逐段校訂驗證" : "發行版標記驗證", textbooks: results }, null, 2));
