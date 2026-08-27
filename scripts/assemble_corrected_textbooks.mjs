import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(scriptsDir, "..");
const correctedDir = join(projectRoot, ".tmp-knowledge-corpus", "corrected");
const outputDir = join(projectRoot, "client", "src", "content", "full-textbooks");
const manifest = JSON.parse(await readFile(join(correctedDir, "manifest.json"), "utf8"));

function sourceIdFromPath(path) {
  const match = path.match(/(source-\d+)-chunk-/);
  if (!match) throw new Error(`Cannot determine source id from ${path}`);
  return match[1];
}

function chunkOrder(path) {
  const match = path.match(/chunk-(\d+)\.txt$/);
  if (!match) throw new Error(`Cannot determine chunk order from ${path}`);
  return Number(match[1]);
}

function extractCorrectedBody(markdown, sourcePath) {
  const startMarker = "## 完整校訂本文";
  const endMarker = "\n## 校訂紀錄";
  const start = markdown.indexOf(startMarker);
  if (start < 0) throw new Error(`Missing corrected body start marker in ${sourcePath}`);
  const afterStart = markdown.slice(start + startMarker.length).replace(/^\s+/, "");
  const end = afterStart.indexOf(endMarker);
  return (end >= 0 ? afterStart.slice(0, end) : afterStart).trim();
}

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

const grouped = new Map();
for (const item of manifest) {
  const sourceId = sourceIdFromPath(item.sourceChunkPath);
  const list = grouped.get(sourceId) ?? [];
  list.push(item);
  grouped.set(sourceId, list);
}

const textbookManifest = [];
for (const [sourceId, chunks] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const ordered = chunks.sort((a, b) => chunkOrder(a.sourceChunkPath) - chunkOrder(b.sourceChunkPath));
  const bodies = [];
  for (const chunk of ordered) {
    const corrected = await readFile(chunk.correctedFilePath, "utf8");
    const body = extractCorrectedBody(corrected, chunk.correctedFilePath);
    bodies.push(
      `<!-- source:${sourceId}; lines:${chunk.sourceLineRange}; chunk:${chunkOrder(chunk.sourceChunkPath)}/${ordered.length} -->\n\n${body}`,
    );
  }

  const fullText = [
    `# ${sourceId} 校訂全文教材`,
    "",
    "> 本文依使用者提供的語音辨識原稿逐段校訂而成；保留可辨識原意與來源行號。`【待核對】` 代表無法在不補造意思的前提下可靠校訂之處。原文主張、名稱或數字不代表本網站背書。",
    "",
    ...bodies,
    "",
  ].join("\n");
  const outputPath = join(outputDir, `${sourceId}.md`);
  await writeFile(outputPath, fullText, "utf8");
  textbookManifest.push({
    sourceId,
    outputPath,
    chunkCount: ordered.length,
    characterCount: fullText.length,
  });
}

await writeFile(join(outputDir, "manifest.json"), JSON.stringify(textbookManifest, null, 2), "utf8");
console.log(JSON.stringify(textbookManifest, null, 2));
