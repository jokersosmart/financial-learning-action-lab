import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const outputDir = join(root, "..", ".tmp-knowledge-corpus");
const sources = [
  ["source-1", "/home/ubuntu/upload/pasted_content.txt"],
  ["source-2", "/home/ubuntu/upload/pasted_content_2.txt"],
  ["source-3", "/home/ubuntu/upload/pasted_content_3.txt"],
];
const maxCharacters = 6000;

function splitIntoChunks(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const chunks = [];
  let current = [];
  let startLine = 1;
  let currentSize = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const nextSize = currentSize + line.length + 1;
    if (current.length > 0 && nextSize > maxCharacters) {
      chunks.push({ startLine, endLine: index, text: current.join("\n") });
      current = [];
      startLine = index + 1;
      currentSize = 0;
    }
    current.push(line);
    currentSize += line.length + 1;
  }
  if (current.length > 0) {
    chunks.push({ startLine, endLine: lines.length, text: current.join("\n") });
  }
  return chunks;
}

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });
const manifest = [];

for (const [documentId, sourcePath] of sources) {
  const sourceText = await readFile(sourcePath, "utf8");
  const chunks = splitIntoChunks(sourceText);
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    const chunkId = `${documentId}-chunk-${String(index + 1).padStart(3, "0")}`;
    const chunkPath = join(outputDir, `${chunkId}.txt`);
    await writeFile(
      chunkPath,
      `來源文件：${documentId}\n來源行號：${chunk.startLine}-${chunk.endLine}\n工作分段：${index + 1}/${chunks.length}\n\n${chunk.text}`,
      "utf8",
    );
    manifest.push({
      documentId,
      chunkId,
      chunkPath,
      sourcePath,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
      characterCount: chunk.text.length,
    });
  }
}

await writeFile(join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
console.log(JSON.stringify({ outputDir, chunkCount: manifest.length }, null, 2));
