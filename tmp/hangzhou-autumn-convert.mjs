import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const inputDir = "C:/Users/USTC/Desktop/something/public-hangzhou";
const outputDir = "D:/code-MS/blog/tmp/hangzhou-autumn-webp-20261214";
const entries = (await fs.readdir(inputDir, { withFileTypes: true }))
	.filter((entry) => entry.isFile() && /\.jpe?g$/i.test(entry.name))
	.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));

await fs.mkdir(outputDir, { recursive: true });
let outputBytes = 0;
for (const [index, entry] of entries.entries()) {
	const output = path.join(outputDir, `${String(index + 1).padStart(3, "0")}.webp`);
	const info = await sharp(path.join(inputDir, entry.name))
		.rotate()
		.resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true })
		.webp({ quality: 84, effort: 5 })
		.toFile(output);
	outputBytes += info.size;
}

console.log(JSON.stringify({ count: entries.length, outputDir, outputMiB: +(outputBytes / 1024 / 1024).toFixed(1) }));
