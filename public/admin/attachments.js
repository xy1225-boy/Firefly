import { base64, blog, blogBranch } from "./github.js?v=fast1";

const MB = 1024 * 1024;
const formats = new Set(
	"pdf doc docx ppt pptx xls xlsx csv tsv txt md tex bib json ipynb dat odp ods odt epub zip rar 7z gz tar mp3 wav m4a mp4 mov png jpg jpeg webp heic avif".split(
		" ",
	),
);

export async function stageFiles(files, pending, report) {
	const additions = new Map();
	let total = [...pending.values()].reduce(
		(n, entry) => n + entry.file.size,
		0,
	);
	for (const file of files) {
		const ext = file.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
		if (!formats.has(ext))
			throw new Error(file.name + " 暂不支持，请压缩成 ZIP 后添加。");
		if (!file.size || file.size > 18 * MB)
			throw new Error(file.name + " 为空或超过单个文件 18 MB 的限制。");
		report("正在准备附件 · " + file.name);
		const hash = new Uint8Array(
			await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
		);
		const id = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(
			"",
		);
		const name =
			Array.from(
				file.name
					.slice(0, -ext.length - 1)
					.normalize("NFC")
					.replace(/[^\p{L}\p{N}_-]+/gu, "-")
					.replace(/^-+|-+$/g, ""),
			)
				.slice(0, 56)
				.join("") || "file";
		const path = "/downloads/" + id + "/" + name + "." + ext;
		if (additions.has(path)) continue;
		if (!pending.has(path)) total += file.size;
		if (total > 60 * MB)
			throw new Error("待上传附件合计不能超过 60 MB，请分次保存。");
		const size =
			file.size < MB
				? Math.ceil(file.size / 1024) + " KB"
				: (file.size / MB).toFixed(1) + " MB";
		const label = file.name
			.replace(/[\p{Cc}\p{Cf}]/gu, "")
			.replace(/[\\[\]<>*_{}`~&$|]/g, "\\$&");
		const link =
			"[下载附件 · " + label + "（" + size + "）](" + encodeURI(path) + ")";
		additions.set(path, pending.get(path) ?? { file, path, link });
	}
	for (const [path, entry] of additions) pending.set(path, entry);
	return [...additions.values()];
}

export function linkedFiles(pending, text) {
	return [...pending.values()].filter(
		({ path }) => text.includes(encodeURI(path)) || text.includes(path),
	);
}

// Publish the Markdown and its downloads in one non-forced branch update.
export async function saveArticle(
	github,
	path,
	source,
	message,
	sha,
	files,
	report,
) {
	if (!files.length) return github.save(path, source, message, sha);
	const read = (route, options) => github.repo(blog, route, options);
	const post = (route, body) => read(route, { method: "POST", body });
	const { commit: head } = await read("/branches/" + blogBranch);
	const current = await read(
		"/contents/" +
			path.split("/").map(encodeURIComponent).join("/") +
			"?ref=" +
			head.sha,
		{ allowMissing: true },
	);
	if ((current?.sha ?? null) !== (sha ?? null))
		throw new Error("这篇文章已在其他设备修改，请先备份正文并重新加载。");
	const tree = [];
	for (const [i, item] of files.entries()) {
		report(
			"正在上传附件 " + (i + 1) + " / " + files.length + " · " + item.file.name,
		);
		if (!item.sha) {
			const bytes = new Uint8Array(await item.file.arrayBuffer());
			item.sha = (
				await post("/git/blobs", { content: base64(bytes), encoding: "base64" })
			).sha;
		}
		tree.push({
			path: "public" + item.path,
			type: "blob",
			mode: "100644",
			sha: item.sha,
		});
	}
	report("正在一起提交文章和附件…");
	const content = await post("/git/blobs", {
		content: source,
		encoding: "utf-8",
	});
	tree.push({ path, type: "blob", mode: "100644", sha: content.sha });
	const next = await post("/git/trees", {
		base_tree: head.commit.tree.sha,
		tree,
	});
	const commit = await post("/git/commits", {
		message,
		tree: next.sha,
		parents: [head.sha],
	});
	await read("/git/refs/heads/" + blogBranch, {
		method: "PATCH",
		body: { sha: commit.sha, force: false },
	});
	return { content, commit };
}
