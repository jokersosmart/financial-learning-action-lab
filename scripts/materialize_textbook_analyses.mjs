import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(scriptsDir, "..");
const sourceIndex = JSON.parse(await readFile("/home/ubuntu/analyze_transcribed_financial_materials.json", "utf8"));
const outputDir = join(projectRoot, ".tmp-knowledge-corpus", "analyses");

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

const manifest = [];
for (let index = 0; index < sourceIndex.results.length; index += 1) {
  const item = sourceIndex.results[index];
  const response = await fetch(item.output.analysis_file);
  if (!response.ok) throw new Error(`Unable to download source analysis ${index + 1}: ${response.status}`);
  const content = await response.text();
  const sourceId = `source-${index + 1}`;
  const outputPath = join(outputDir, `${sourceId}-analysis.md`);
  await writeFile(outputPath, content, "utf8");
  manifest.push({
    sourceId,
    sourceFile: item.output.document_id,
    characterCount: item.output.character_count,
    sectionCount: item.output.section_count,
    outputPath,
  });
}

await writeFile(join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
console.log(JSON.stringify(manifest, null, 2));
