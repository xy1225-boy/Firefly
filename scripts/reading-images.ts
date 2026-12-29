import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { glob } from "glob";
import type { Element, Root } from "hast";
import { fromHtml } from "hast-util-from-html";
import sharp from "sharp";
import { resolveSiteRoot } from "./site-root";

const root = resolveSiteRoot();
const output = join(root, "_astro", "reading");
const variants = new Map<string, string>();
const dimensions = new Map<string, string>();
const widths = [480, 800, 1200, 1800];

// Only process local raster images in the published output. The original src
// stays available for Fancybox, sharing, and browsers without srcset.
async function sources(src: string) {
	if (variants.has(src)) return variants.get(src);
	variants.set(src, "");
	const file = join(root, decodeURIComponent(src));
	if ((await stat(file)).size < 120_000) return;
	const bytes = await readFile(file);
	const image = sharp(bytes);
	const meta = await image.metadata();
	if (meta.pages && meta.pages > 1) return;
	const { width, height } = meta.autoOrient;
	dimensions.set(src, ` width="${width}" height="${height}"`);
	const id = createHash("sha256").update(bytes).digest("hex").slice(0, 18);
	const candidates = [];
	for (const size of widths) {
		const w = Math.min(size, width);
		const resized = await image
			.clone()
			.autoOrient()
			.resize({ width: w })
			.webp({ quality: 82 })
			.toBuffer();
		if (resized.length >= bytes.length) {
			if (candidates.length) candidates.push(`${encodeURI(src)} ${width}w`);
			break;
		}
		const name = `${id}-${w}.webp`;
		await writeFile(join(output, name), resized);
		candidates.push(`/_astro/reading/${name} ${w}w`);
		if (w === width) break;
	}
	if (!candidates.length) return;
	const result = candidates.join(", ");
	variants.set(src, result);
	return result;
}

function* images(tree: Root | Element): Generator<Element> {
	for (const node of tree.children) {
		if (node.type !== "element") continue;
		if (node.tagName === "template" && node.content)
			yield* images(node.content);
		else if (node.tagName === "img") yield node;
		else if (node.tagName !== "picture") yield* images(node);
	}
}

await mkdir(output, { recursive: true });
// The inline music player also loads a cover independently of article cards.
// Match only local cover entries, never audio URLs or remote resources.
const coverIcons = new Map<string, string>();
for (const file of await glob("assets/music/cover/*.{png,jpg,jpeg,webp}", {
	cwd: root,
	posix: true,
})) {
	const src = `/${file}`;
	try {
		const set = await sources(src);
		if (set) coverIcons.set(src, set.split(" ")[0]);
	} catch {
		console.warn("Keeping original cover:", src);
	}
}

function useIcons(html: string) {
	if (!coverIcons.size || !html.includes("localPlaylist")) return html;
	return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (script) => {
		if (!script.includes("managerConfigStr")) return script;
		return script.replace(
			/"pic":("\/assets\/music\/cover\/(?:[\w.-]|\\u[0-9a-fA-F]{4}|[\p{L}\p{N}])+?")/gu,
			(original, value: string) => {
				const icon = coverIcons.get(JSON.parse(value));
				return icon ? `"pic":${JSON.stringify(icon)}` : original;
			},
		);
	});
}

let count = 0;
for (const file of await glob(`${root}/**/*.html`, {
	ignore: [`${root}/admin/**`],
})) {
	const html = await readFile(file, "utf8");
	if (!html.includes("<img")) continue;
	let updated = "";
	let cursor = 0;
	for (const img of images(fromHtml(html))) {
		const { src, srcSet, sizes } = img.properties;
		const start = img.position?.start.offset;
		if (start === undefined || typeof src !== "string" || srcSet || sizes)
			continue;
		if (
			!/^\/(?:_astro|assets\/images|assets\/music\/cover|gallery)\/(?:[\w-]+\/)*[\p{L}\p{N}_.-]+\.(?:jpe?g|png|webp)$/iu.test(
				src,
			)
		)
			continue;
		try {
			const set = await sources(src);
			if (!set) continue;
			const size = src.startsWith("/assets/images/")
				? "100vw"
				: src.startsWith("/gallery/") && img.properties.loading === "lazy"
					? "(max-width: 640px) 50vw, 400px"
					: "(max-width: 960px) 100vw, 960px";
			const reserve =
				src.startsWith("/gallery/") &&
				!img.properties.width &&
				!img.properties.height
					? (dimensions.get(src) ?? "")
					: "";
			updated += `${html.slice(cursor, start + 4)}${reserve} sizes="${size}" srcset="${set}"`;
			cursor = start + 4;
			count++;
		} catch {
			console.warn("Keeping original image:", src);
		}
	}
	const result = useIcons(updated + html.slice(cursor));
	if (result !== html) await writeFile(file, result);
}
console.log(`Added responsive sources to ${count} images`);
