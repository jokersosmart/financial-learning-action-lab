import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(root, "..");
const sourceIndexPath = "/home/ubuntu/correct_full_transcript_chunks.json";
const outputDir = join(projectRoot, ".tmp-knowledge-corpus", "corrected");

const sourceIndex = JSON.parse(await readFile(sourceIndexPath, "utf8"));
await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

const manifest = [];
for (let index = 0; index < sourceIndex.results.length; index += 1) {
  const item = sourceIndex.results[index];
  const response = await fetch(item.output.corrected_file);
  if (!response.ok) {
    throw new Error(`Unable to download corrected chunk ${index + 1}: ${response.status}`);
  }

  const content = await response.text();
  const sourceName = item.input.split("/").at(-1).replace(/\.txt$/, "");
  const fileName = `${sourceName}-corrected-${String(index + 1).padStart(3, "0")}.md`;
  const filePath = join(outputDir, fileName);
  await writeFile(filePath, content, "utf8");
  manifest.push({
    sourceChunkPath: item.input,
    correctedFilePath: filePath,
    sourceLineRange: item.output.source_line_range,
    correctionCount: item.output.correction_count,
    reviewFlagCount: item.output.review_flag_count,
  });
}

await writeFile(join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
console.log(JSON.stringify({ outputDir, chunkCount: manifest.length }, null, 2));
