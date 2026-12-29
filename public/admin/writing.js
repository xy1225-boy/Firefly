import { marked, parseDocument } from "./editor-lib.js";
import { blog, blogBranch, owner } from "./github.js?v=read1";

const keys = ["title", "published", "category", "tags", "description", "image"];
export function readArticle(source) {
	const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n([\s\S]*)$/u.exec(
		source,
	);
	if (!match) throw new Error("文章顶部的 YAML 配置无法识别。");
	const doc = parseDocument(match[1]);
	if (doc.errors.length)
		throw new Error("文章配置错误：" + doc.errors[0].message);
	const data = doc.toJS({ maxAliasCount: 30 });
	const fields = {};
	for (const key of keys)
		fields[key] =
			key === "tags" ? (data.tags || []).join("，") : (data[key] ?? "");
	fields.published = String(fields.published).slice(0, 10);
	return {
		doc,
		fields,
		draft: data.draft === true,
		body: match[2].replace(/^\r?\n/u, ""),
	};
}

export function tags(value) {
	return [
		...new Set(
			value
				.split(/[,，、]/u)
				.map((v) => v.trim())
				.filter(Boolean),
		),
	];
}
export function serialize(values, existing, draft) {
	const doc = existing?.doc.clone() ?? parseDocument("{}");
	if (!existing) doc.contents.flow = false;
	for (const key of keys) {
		const value = values[key].trim();
		if (existing && value === existing.fields[key]) continue;
		doc.set(key, key === "tags" ? tags(value) : value);
	}
	doc.set("draft", draft);
	if (!existing) {
		doc.set("lang", "zh_CN");
		doc.set("slug", values.slug);
	}
	return (
		"---\n" +
		doc.toString({ lineWidth: 0 }) +
		"---\n\n" +
		values.body.trimEnd() +
		"\n"
	);
}

export function imageURL(value) {
	if (!value) return "";
	if (/^https:\/\/[^\s\\]+$/iu.test(value) || /^\/(?!\/)[^\\]*$/u.test(value))
		return value;
	if (
		/^(?:\.\/)?[^:/\\][^:\\]*$/u.test(value) &&
		!value.split("/").includes("..")
	)
		return (
			"https://raw.githubusercontent.com/" +
			owner +
			"/" +
			blog +
			"/" +
			blogBranch +
			"/src/content/posts/" +
			value.replace(/^\.\//u, "").split("/").map(encodeURIComponent).join("/")
		);
	return "";
}

// Build a fresh tree. Never attach raw Markdown HTML, event handlers or IDs to the editor.
const allowed = new Set(
	"P H1 H2 H3 H4 H5 H6 STRONG EM DEL BLOCKQUOTE PRE CODE UL OL LI TABLE THEAD TBODY TR TH TD HR BR IMG A".split(
		" ",
	),
);
function copy(node, parent, downloads) {
	if (node.nodeType === Node.TEXT_NODE) {
		parent.append(node.data);
		return;
	}
	if (!allowed.has(node.tagName)) return;
	const el = document.createElement(node.tagName.toLowerCase());
	if (node.tagName === "IMG") {
		const url = imageURL(node.getAttribute("src"));
		if (!url) return;
		el.loading = "lazy";
		el.alt = node.alt;
		el.src = url;
	}
	if (node.tagName === "A") {
		const href = node.getAttribute("href") ?? "";
		if (/^\/downloads\/[\w%./-]+$/u.test(href) && !href.includes("..")) {
			if (downloads.has(href)) {
				el.append("待上传 · ");
			} else {
				el.href = "https://blog.xusun.eu.cc" + href;
				el.target = "_blank";
				el.rel = "noopener noreferrer";
			}
		} else if (/^https?:\/\//iu.test(href)) {
			el.href = href;
			el.target = "_blank";
			el.rel = "noopener noreferrer";
		}
	}
	for (const child of node.childNodes) copy(child, el, downloads);
	parent.append(el);
}
export function renderPreview(target, title, body, attachments = []) {
	const template = document.createElement("template");
	template.innerHTML = marked.parse(body, { async: false });
	const fragment = document.createDocumentFragment();
	const heading = document.createElement("h1");
	heading.textContent = title || "未命名文章";
	fragment.append(heading);
	const downloads = new Set(attachments.map(({ path }) => encodeURI(path)));
	for (const child of template.content.childNodes) copy(child, fragment, downloads);
	target.replaceChildren(fragment);
}
