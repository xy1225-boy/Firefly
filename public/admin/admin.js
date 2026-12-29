import { initStudio, hasChanges, readStudio } from "./studio.js?v=read1";
import { linkedFiles, saveArticle, stageFiles } from "./attachments.js?v=read1";
import { GitHub, images, owner } from "./github.js?v=read1";
import { bindPicker, onSelection, upload } from "./media.js?v=read1";
import { clearRecovery, showRecovery, transfer } from "./queue.js?v=read1";
import {
	imageURL,
	readArticle,
	renderPreview,
	serialize,
	tags,
} from "./writing.js?v=read1";

const $ = (s) => document.querySelector(s);
const article = $("#article"),
	album = $("#album"),
	login = $("#login");
const postPicker = $("#post-picker"),
	albumPicker = $("#album-picker");
const field = (form, key) => form.elements.namedItem(key);
const body = field(article, "body");
const pending = new Map();
const postsPath = "src/content/posts",
	albumsPath = "src/config/gallery/web-albums.json";
const feedback = $("#feedback");
// Keep article progress and retries independent from the selected album.
const postTransfer = $("#transfer").cloneNode(true);
postTransfer.id = "post-transfer";
for (const node of postTransfer.querySelectorAll("[id]"))
	node.id = "post-" + node.id;
article.querySelector(".split").before(postTransfer);
let github,
	busy = false,
	downloadUrl,
	editing,
	options,
	albums,
	albumSha;
let postDirty = false,
	albumDirty = false,
	activeId = "",
	media = [],
	cover = "";
let previewTimer;
let shelf, life;
const unsaved = () => postDirty || albumDirty || hasChanges() || life?.dirty || shelf?.dirty;
function status(message, error = false) {
	if (downloadUrl) URL.revokeObjectURL(downloadUrl);
	downloadUrl = undefined;
	feedback.hidden = !message;
	feedback.dataset.error = String(error);
	feedback.textContent = message;
	if (message) {
		const dismiss = document.createElement("button");
		dismiss.type = "button";
		dismiss.textContent = "×";
		dismiss.setAttribute("aria-label", "关闭提示");
		dismiss.onclick = () => status("");
		feedback.prepend(dismiss);
	}
}
function committed(message, result, filename, source) {
	status(message);
	const link = document.createElement("a");
	link.href = result.commit.html_url;
	link.target = "_blank";
	link.rel = "noreferrer";
	link.textContent = "查看提交";
	feedback.append(" ", link);
	if (filename) {
		const download = document.createElement("a");
		downloadUrl = URL.createObjectURL(
			new Blob([source], { type: "text/markdown;charset=utf-8" }),
		);
		download.href = downloadUrl;
		download.download = filename;
		download.textContent = "下载 Markdown";
		feedback.append(" · ", download);
	}
}
async function run(operation) {
	if (busy) return;
	busy = true;
	const controls = [
		...document.querySelectorAll(
			"button:enabled,input:enabled,textarea:enabled,select:enabled",
		),
	].filter((el) => !el.hasAttribute("data-queue"));
	for (const el of controls) el.disabled = true;
	try {
		await operation();
	} catch (error) {
		status(
			error.name === "TimeoutError"
				? "请求超时，请检查网络和仓库提交记录。"
				: error.message === "Failed to fetch"
					? "网络连接失败，请检查 GitHub API 是否可访问。"
					: error.message || "操作失败，请重试。",
			true,
		);
	} finally {
		for (const el of controls) el.disabled = false;
		busy = false;
	}
}
function today() {
	const now = new Date();
	return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
		.toISOString()
		.slice(0, 10);
}
window.addEventListener("beforeunload", (event) => {
	if (github && (busy || unsaved())) {
		event.preventDefault();
		event.returnValue = true;
	}
});
function pickOptions(select, list) {
	select.length = 1;
	for (const [value, label] of list) select.add(new Option(label, value));
}
function picture(img, src) {
	img.hidden = !src;
	if (src) img.src = src;
	else img.removeAttribute("src");
}
function updatePreview() {
	clearTimeout(previewTimer);
	const attachments = linkedFiles(pending, body.value);
	const state = $("#attachment-state");
	state.hidden = !pending.size;
	state.textContent = attachments.length
		? "待上传 " + attachments.length + " 个 · " + attachments.map((item) => item.file.name).join("、") + "。删除正文中的链接即可取消，上传失败可再次保存。"
		: "已取消附件上传，保存前可撤销删除。";
	const url = imageURL(field(article, "image").value.trim());
	if ($("#cover").getAttribute("src") !== url) picture($("#cover"), url);
	$("#count").textContent = body.value.replace(/\s/gu, "").length + " 字";
	previewTimer = setTimeout(
		() =>
			renderPreview($("#preview"), field(article, "title").value, body.value, attachments),
		160,
	);
}
function loadPost(file) {
	pending.clear();
	postTransfer.hidden = true;
	$("#post-retry-queue").onclick = null;
	editing = file;
	article.reset();
	const slug = field(article, "slug");
	slug.readOnly = !!file;
	slug.value = file
		? file.doc.get("slug") || file.filename.replace(/\.mdx?$/u, "")
		: "";
	slug.required = !file;
	field(article, "published").value = today();
	if (file) {
		for (const [k, v] of Object.entries(file.fields))
			field(article, k).value = v;
		body.value = file.body;
	}
	postPicker.value = file?.filename ?? "";
	$("#draft").hidden = !!file && !file.draft;
	$("#publish").textContent = file && !file.draft ? "保存更新" : "发布文章";
	postDirty = false;
	updatePreview();
}
article.oninput = (event) => {
	postDirty = true;
	if (!event.isComposing && ["body", "title", "image"].includes(event.target.name))
		updatePreview();
};
body.addEventListener("compositionend", updatePreview);
field(article, "title").addEventListener("compositionend", updatePreview);
postPicker.onchange = () => {
	const filename = postPicker.value;
	const previous = editing?.filename ?? "";
	postPicker.value = previous;
	if (postDirty && !confirm("放弃文章中未保存的修改？")) return;
	status("");
	if (!filename) return loadPost();
	run(async () => {
		status("正在读取文章…");
		const file = await github.contents(postsPath + "/" + filename);
		loadPost({ ...readArticle(file.text), filename, sha: file.sha });
		status("");
	});
};
article.onsubmit = (event) => {
	event.preventDefault();
	const values = Object.fromEntries(new FormData(article));
	const draft = event.submitter?.value === "draft";
	run(async () => {
		if (!values.title.trim() || !values.body.trim())
			throw new Error("请填写文章标题和正文。");
		if (values.image.trim() && !imageURL(values.image.trim()))
			throw new Error("请使用 HTTPS 链接或有效的图片路径。");
		const filename = editing?.filename ?? values.slug + ".md";
		if (
			!editing &&
			[...postPicker.options].some(
				(o) => o.value === filename || o.value === filename + "x",
			)
		)
			throw new Error("文件名已被使用，请修改网址短名。");
		const source = serialize(values, editing, draft);
		const parsed = readArticle(source);
		status("正在提交文章…");
		const result = await saveArticle(
			github,
			postsPath + "/" + filename,
			source,
			draft ? "content: save draft" : "content: publish article",
			editing?.sha,
			linkedFiles(pending, values.body),
			status,
		);
		if (!editing) postPicker.add(new Option(filename, filename));
		loadPost({ ...parsed, filename, sha: result.content.sha });
		committed(
			draft ? "草稿已保存到公开仓库。" : "文章已提交，等待网站构建。",
			result,
			filename,
			source,
		);
	});
};
function insert(text, start = body.selectionStart, end = body.selectionEnd) {
	body.setRangeText(text, start, end, "end");
	body.dispatchEvent(new Event("input", { bubbles: true }));
	body.focus();
}
for (const button of document.querySelectorAll("[data-mark]")) {
	button.onclick = () => {
		const selected = body.value.slice(body.selectionStart, body.selectionEnd);
		insert(
			{
				heading: "\n## " + (selected || "小标题") + "\n",
				bold: "**" + (selected || "加粗文字") + "**",
				link: "[" + (selected || "链接文字") + "](https://)",
			}[button.dataset.mark],
		);
	};
}
function articleImages(files, retry = false) {
	const again = $("#post-retry-queue");
	if (
		!retry &&
		!postTransfer.hidden &&
		!again.hidden &&
		!confirm("开始新上传将替换未完成的重试列表。已插入的内容会保留，继续吗？")
	)
		return;
	let start = body.selectionStart,
		end = body.selectionEnd;
	status("");
	run(async () => {
		const result = await transfer({
			github,
			files,
			folder: "posts",
			original: true,
			apply(items) {
				const text = items.map((i) => "![](" + i.photo + ")").join("\n") + "\n";
				body.setRangeText(text, start, end, "end");
				start = end = start + text.length;
				postDirty = true;
				updatePreview();
			},
		});
		again.hidden = !result.remaining.length;
		again.onclick = again.hidden
			? null
			: () => articleImages(result.remaining, true);
		if (result.reason)
			status(
				"未全部上传。已成功的图片保留在正文中，可在光标处重试剩余图片。",
				true,
			);
		else status("图片已按选择顺序插入，请保存文章。");
	});
}
bindPicker($("#cover-button"), (files) =>
	run(async () => {
		const [photo] = await upload(github, files, "posts", "photo", true, status);
		field(article, "image").value = photo.photo;
		postDirty = true;
		updatePreview();
		status("已上传封面，请保存文章。");
	}),
);
bindPicker($("#insert"), (files) => articleImages(files), { multiple: true });
function addAttachments(files) {
	const at = body.selectionEnd;
	return run(async () => {
		const previous = new Set(pending.keys());
		const items = await stageFiles(files, pending, status);
		const linked = new Set(linkedFiles(pending, body.value));
		for (const item of items) {
			if (linked.has(item) && !previous.has(item.path)) pending.delete(item.path);
		}
		const links = items.filter((item) => !linked.has(item));
		if (!links.length) return status("这些附件已在正文中。");
		const before = body.value.slice(0, at);
		const after = body.value.slice(at);
		const text = (before && !before.endsWith("\n\n") ? "\n\n" : "") +
			links.map((item) => item.link).join("\n\n") +
			(after.startsWith("\n\n") ? "" : "\n\n");
		body.setRangeText(text, at, at, "end");
		postDirty = true;
		updatePreview();
		status("已插入附件链接，保存草稿或发布时才会公开上传。");
	});
}
bindPicker($("#attach"), addAttachments, { accept: "", multiple: true });
body.onpaste = (e) => {
	const files = [...e.clipboardData.files].filter((f) =>
		f.type.startsWith("image/"),
	);
	if (files.length) {
		e.preventDefault();
		articleImages(files);
	}
};
function dropArea(el, action) {
	el.ondragover = (e) => {
		if (e.dataTransfer.types.includes("Files")) {
			e.preventDefault();
			el.classList.add("drag");
		}
	};
	el.ondragleave = () => el.classList.remove("drag");
	el.ondrop = (e) => {
		el.classList.remove("drag");
		if (e.dataTransfer.files.length) {
			e.preventDefault();
			action([...e.dataTransfer.files]);
		}
	};
}
dropArea(body, (files) =>
	files.every((file) => file.type.startsWith("image/"))
		? articleImages(files)
		: addAttachments(files),
);
dropArea($("#drop"), (files) => addMedia(files));

function mergedAlbums() {
	const all = new Map(options.available.map((a) => [a.id, a]));
	for (const entry of albums) {
		const base = all.get(entry.id);
		if (!base && options.reserved.includes(entry.id)) continue;
		all.set(
			entry.id,
			base && !entry.managed
				? { ...base, media: [...base.media, ...entry.media] }
				: entry,
		);
	}
	return all;
}
function loadAlbum(id = "") {
	const all = mergedAlbums();
	pickOptions(
		albumPicker,
		[...all.values()].map((a) => [a.id, a.name]),
	);
	activeId = albumPicker.value = id;
	const selected = all.get(id);
	album.reset();
	for (const key of ["name", "id", "description", "date", "tags", "location"]) {
		const value = selected?.[key] ?? "";
		field(album, key).value = Array.isArray(value) ? value.join("，") : value;
	}
	field(album, "id").readOnly = !!id;
	media = [...(selected?.media ?? [])];
	cover = selected?.cover ?? "";
	albumDirty = false;
	renderMedia();
	showRecovery(id, media, (items) => {
		media.push(...items);
		changed();
		status("已恢复上传项，核对后请保存相册。");
	});
}
albumPicker.onchange = () => {
	if (albumDirty && !confirm("放弃相册中未保存的修改？")) {
		albumPicker.value = activeId;
		return;
	}
	status("");
	loadAlbum(albumPicker.value);
};
album.oninput = (e) => {
	if (e.target.name) albumDirty = true;
};
const thumb = (item) => item?.photo || item?.thumbnail?.src;
function changed() {
	albumDirty = true;
	renderMedia();
}
function renderMedia() {
	const automatic =
		media.find((i) => i.photo?.includes("/cover."))?.photo ||
		media.find((i) => i.photo)?.photo ||
		thumb(media[0]);
	picture($("#album-cover"), cover || automatic);
	$("#total").textContent = media.length + " 项";
	const container = $("#items");
	container.replaceChildren();
	media.forEach((item, index) => {
		const tile = document.createElement("div");
		tile.className = "tile";
		const img = new Image();
		img.loading = "lazy";
		img.alt = "第 " + (index + 1) + " 项";
		img.src = item.thumbnail?.src || item.photo;
		const link = document.createElement("a");
		link.href = item.video || item.photo;
		link.target = "_blank";
		link.rel = "noreferrer";
		link.append(img);
		const label = document.createElement("small");
		const kind = item.video ? (item.photo ? "实况" : "视频") : "照片";
		label.textContent =
			index +
			1 +
			" · " +
			kind +
			((cover || automatic) === thumb(item) ? " · 封面" : "");
		const actions = document.createElement("div");
		actions.className = "row";
		function button(name, fn, title = name) {
			const b = document.createElement("button");
			b.type = "button";
			b.textContent = name;
			b.title = title;
			b.setAttribute("aria-label", title);
			b.onclick = () => {
				if (!busy) fn?.();
			};
			actions.append(b);
			return b;
		}
		const move = (to) => {
			media.splice(to, 0, ...media.splice(index, 1));
			changed();
		};
		const position = document.createElement("button");
		position.type = "button";
		position.textContent = "移至…";
		position.onclick = () => {
			const target = prompt(
				"移到第几项？请输入 1 至 " + media.length,
				String(index + 1),
			);
			if (target === null) return;
			const to = Number(target) - 1;
			if (Number.isInteger(to) && to >= 0 && to < media.length) move(to);
			else status("请输入列表范围内的整数。", true);
		};
		label.append(position);
		if (index) button("←", () => move(index - 1), "前移");
		if (index < media.length - 1) button("→", () => move(index + 1), "后移");
		button("封面", () => {
			cover = thumb(item);
			changed();
		});
		bindPicker(
			button("替换", null),
			(files) => addMedia(files, kind === "实况" ? "live" : "normal", index),
			{ accept: "image/*,video/mp4", multiple: kind === "实况" },
		);
		button("移除", () => {
			if (
				!confirm(
					"从相册移除第 " +
						(index + 1) +
						" 项？保存相册后生效，图床文件仍保留。",
				)
			)
				return;
			if (cover === thumb(item)) cover = "";
			media.splice(index, 1);
			changed();
		});
		tile.append(link, label, actions);
		container.append(tile);
	});
}
async function enqueue(
	files,
	original = $("#quality").value === "original",
	retry = false,
) {
	if (busy || !files.length) return;
	if (!$("#recovery").hidden) {
		status("请先恢复或清除上次上传的记录。", true);
		return;
	}
	const publish = $("#publish-when-ready").checked;
	if (publish && !album.reportValidity()) return;
	if (
		!retry &&
		!$("#retry-queue").hidden &&
		!$("#transfer").hidden &&
		!confirm(
			"开始新队列将替换上次未完成文件的重试列表，已上传的内容会保留。继续吗？",
		)
	)
		return;
	status("");
	let shouldPublish = false;
	await run(async () => {
		const result = await transfer({
			github,
			files,
			original,
			id: activeId,
			media,
			apply(items) {
				media.push(...items);
				albumDirty = true;
				$("#total").textContent = media.length + " 项";
			},
		});
		renderMedia();
		const again = $("#retry-queue");
		again.hidden = !result.remaining.length;
		again.onclick = again.hidden
			? null
			: () => enqueue(result.remaining, original, true);
		shouldPublish = publish && !result.reason && albumDirty;
		$("#publish-when-ready").checked = false;
		if (!result.storageOK)
			status("本机无法保存恢复记录，请勿刷新，完成后及时保存相册。", true);
		else if (result.reason)
			status("未自动发布。已完成的批次保留在相册中。", true);
		else if (!shouldPublish)
			status(
				albumDirty
					? "上传完成，核对后请保存并发布相册。"
					: "全部为重复项，未修改相册。",
			);
	});
	if (shouldPublish) album.requestSubmit();
}
function addMedia(files, mode = "normal", index) {
	if (mode === "normal" && index === undefined) return enqueue(files);
	run(async () => {
		if (index !== undefined && mode !== "live" && files.length !== 1)
			throw new Error("替换时请选择一个文件。");
		const uploaded = await upload(
			github,
			files,
			"gallery",
			mode,
			$("#quality").value === "original",
			status,
		);
		if (mode === "photo") cover = uploaded[0].photo;
		else if (index !== undefined) {
			if (cover === thumb(media[index])) cover = thumb(uploaded[0]);
			media[index] = uploaded[0];
		} else {
			for (const item of uploaded) {
				if (
					!media.some((i) => i.photo === item.photo && i.video === item.video)
				)
					media.push(item);
			}
		}
		changed();
		status("已上传至公开图床，重复项自动跳过。请保存相册。");
	});
}
const mixedMedia = { accept: "image/*,video/mp4", multiple: true };
bindPicker($("#add"), (files) => addMedia(files), mixedMedia);
bindPicker($("#add-photos"), (files) => enqueue(files), { multiple: true });
bindPicker($("#live"), (files) => addMedia(files, "live"), mixedMedia);
bindPicker($("#album-cover-button"), (files) => addMedia(files, "photo"));
onSelection($("#file-fallback"), (files) => enqueue(files));
$("#auto-cover").onclick = () => {
	cover = "";
	changed();
};
album.onsubmit = (e) => {
	e.preventDefault();
	const values = Object.fromEntries(new FormData(album));
	run(async () => {
		const id = values.id;
		if (!values.name.trim()) throw new Error("请填写相册名称。");
		if (!activeId && (options.reserved.includes(id) || mergedAlbums().has(id)))
			throw new Error("该短名已被使用。");
		if (!media.length && !activeId) throw new Error("请先添加照片或视频。");
		const updated = {
			...mergedAlbums().get(id),
			...values,
			name: values.name.trim(),
			tags: tags(values.tags),
			managed: true,
			cover,
			media,
		};
		const next = albums.slice();
		const index = next.findIndex((a) => a.id === id);
		if (index < 0) next.push(updated);
		else next[index] = updated;
		status("正在提交相册…");
		const result = await github.save(
			albumsPath,
			JSON.stringify(next, null, "\t") + "\n",
			"content: update gallery",
			albumSha,
		);
		albums = next;
		albumSha = result.content.sha;
		clearRecovery(activeId);
		loadAlbum(id);
		committed("相册已提交，等待网站构建。", result);
	});
};
let closePrivatePanel;
function clearPrivatePanel() {
	closePrivatePanel?.();
	closePrivatePanel = undefined;
}
window.addEventListener("pagehide", clearPrivatePanel);
window.addEventListener("pageshow", (event) => {
	if (event.persisted && github)
		$('#tabs [aria-pressed="true"]:is([data-panel="messages"],[data-panel="traffic"])')?.click();
});
for (const tab of document.querySelectorAll("[data-panel]")) {
	tab.onclick = () => {
		clearPrivatePanel();
		for (const audio of document.querySelectorAll("audio")) audio.pause();
		status("");
		for (const t of document.querySelectorAll("[data-panel]")) {
			t.setAttribute("aria-pressed", String(t === tab));
			$("#" + t.dataset.panel).hidden = t !== tab;
		}
		if(tab.dataset.panel==="life"){
			run(async()=>{
				const { initLife }=await import("./life.js?v=life1");
				life??=await initLife(github,{run,status,committed,upload,bindPicker,albums:mergedAlbums});
				life.open();
			});
		} else life?.hide();
		if (tab.dataset.panel === "traffic") {
			run(async () => {
				const { initTraffic } = await import("./traffic.js?v=life1");
				closePrivatePanel = initTraffic(github);
			});
		}
		if (tab.dataset.panel === "messages") {
			run(async () => {
				const { initMessages } = await import("./messages.js?v=studio1");
				closePrivatePanel = initMessages(github);
			});
		}
		if (tab.dataset.panel === "dramas" && !shelf?.ready) {
			run(async () => {
				status("正在读取追剧书架…");
				const { initShelf } = await import("./dramas.js?v=read1");
				shelf ??= initShelf(github, { run, status, committed, upload });
				await shelf.load();
			});
		}
	};
}
export async function connect() {
	const token = field(login, "token").value.trim();
	login.reset();
	if (!token.startsWith("github_pat_"))
		return status("请使用 github_pat_ 开头的细粒度令牌。", true);
	await run(async () => {
		status("正在连接 GitHub…");
		const candidate = new GitHub(token);
		try {
			const user = await candidate.request("/user");
			if (user.login.toLowerCase() !== owner)
				throw new Error("请使用博客所属账号的令牌。");
			const [posts, file, response, settings] = await Promise.all([
				candidate.contents(postsPath),
				candidate.contents(albumsPath),
				fetch("./album-options.json", {
					cache: "no-store",
					signal: AbortSignal.timeout(30000),
				}),
				readStudio(candidate),
				candidate.repo(images, ""),
			]);
			if (!response.ok) throw new Error("无法读取公开相册，请检查网站构建。");
			options = await response.json();
			if (options.available.some((a) => !Array.isArray(a.media)))
				throw new Error("相册索引版本过旧，请刷新或重新构建网站。");
			albums = JSON.parse(file.text);
			albumSha = file.sha;
			pickOptions(
				postPicker,
				posts
					.filter((p) => p.type === "file" && /\.mdx?$/u.test(p.name))
					.map((p) => [p.name, p.name]),
			);
			loadAlbum();
			loadPost();
			initStudio(candidate, { run, status, committed }, settings);
			github = candidate;
			$("#sign-in").hidden = true;
			for (const el of ["#workspace", "#tabs", "#logout"]) $(el).hidden = false;
			status("");
		} catch (error) {
			candidate.close();
			throw error;
		}
	});
	if (github && location.hash.split("?")[0] === "#dramas")
		$('[data-panel="dramas"]').click();
	if(github && location.hash==="#life") $('[data-panel="life"]').click();
	if (github && location.hash === "#traffic")
		$('[data-panel="traffic"]').click();
	if (github && location.hash === "#messages")
		$('[data-panel="messages"]').click();
}
$("#logout").onclick = () => {
	if (unsaved() && !confirm("退出将丢失未保存的修改，确定退出？")) return;
	clearPrivatePanel();
	github.close();
	github = undefined;
	postDirty = false;
	albumDirty = false;
	location.reload();
};
