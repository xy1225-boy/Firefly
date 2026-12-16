import { GitHub, imageHost, images, owner } from "./github.js";

const postsPath = "src/content/posts";
const albumsPath = "src/config/gallery/web-albums.json";
const albumOptions = "./album-options.json";
const slugFormat = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const $ = (selector) => document.querySelector(selector);
const login = $("#login");
const workspace = $("#workspace");
const newPost = $("#new-post");
const editPost = $("#edit-post");
const postPicker = $("#post-picker");
const albumForm = $("#album-form");
const albumPicker = albumForm.elements.album;
const feedback = $("#feedback");
let github;
let editing;
let publicAlbums;
let busy = false;

function status(message, error, link) {
	feedback.hidden = !message;
	feedback.dataset.error = String(Boolean(error));
	feedback.textContent = message;
	if (!link) return;
	const anchor = document.createElement("a");
	anchor.href = link;
	anchor.target = "_blank";
	anchor.rel = "noreferrer";
	anchor.textContent = "查看提交";
	feedback.append(" ", anchor);
}

async function run(operation) {
	if (busy) return;
	busy = true;
	const controls = [
		...document.querySelectorAll("input, button, select, textarea"),
	];
	const enabled = controls.filter((control) => !control.disabled);
	for (const control of enabled) control.disabled = true;
	try {
		await operation();
	} catch (error) {
		status(error instanceof Error ? error.message : "操作失败，请重试。", true);
	} finally {
		busy = false;
		for (const control of enabled) control.disabled = false;
		syncAlbumFields();
	}
}

function dateToday() {
	const now = new Date();
	return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
		.map((part) => String(part).padStart(2, "0"))
		.join("-");
}

function readForm(form) {
	return Object.fromEntries(new FormData(form));
}

function parseTags(value) {
	return [
		...new Set(
			value
				.split(/[,，、]/u)
				.map((tag) => tag.trim())
				.filter(Boolean),
		),
	];
}

function syncAlbumFields() {
	const isNew = !albumPicker.value;
	const fields = $("#album-fields");
	fields.hidden = !isNew;
	for (const input of fields.querySelectorAll("input")) {
		input.disabled = !isNew;
	}
}

function refreshOptions(select, choices, selected = "") {
	while (select.options.length > 1) select.remove(1);
	for (const { label, value } of choices) select.add(new Option(label, value));
	select.value = selected;
}

async function getWebAlbums() {
	const file = await github.contents(albumsPath);
	const albums = JSON.parse(file.text);
	if (!Array.isArray(albums)) throw new Error("相册清单格式不正确。");
	return { file, albums };
}

function refreshAlbums(albums, selected = "") {
	const choices = [
		...publicAlbums.available,
		...albums.filter(({ id }) => !publicAlbums.reserved.includes(id)),
	];
	refreshOptions(
		albumPicker,
		choices.map(({ id, name }) => ({ value: id, label: name })),
		selected,
	);
	syncAlbumFields();
}

function showNewPost() {
	editing = undefined;
	postPicker.value = "";
	editPost.hidden = true;
	newPost.hidden = false;
}

function showCommit(message, result) {
	status(message, false, result.commit.html_url);
}

newPost.elements.date.value = dateToday();
syncAlbumFields();

if (window.self !== window.top) {
	login.hidden = true;
	status("请在独立标签页打开后台。", true);
}

login.addEventListener("submit", (event) => {
	event.preventDefault();
	if (window.self !== window.top || busy) return;
	const token = login.elements.token.value.trim();
	login.reset();
	if (!token.startsWith("github_pat_")) {
		status("请输入以 github_pat_ 开头的细粒度令牌。", true);
		return;
	}
	void run(async () => {
		status("正在连接 GitHub…");
		const candidate = new GitHub(token);
		try {
			const user = await candidate.request("/user");
			if (user.login.toLowerCase() !== owner)
				throw new Error("请使用博客所属 GitHub 账号的令牌。");
			const [postFiles, options, webFile] = await Promise.all([
				candidate.contents(postsPath),
				fetch(albumOptions, { cache: "no-store" }),
				candidate.contents(albumsPath),
				candidate.repo(images, ""),
			]);
			if (!options.ok) throw new Error("无法读取博客相册列表。");
			publicAlbums = await options.json();
			const postChoices = postFiles
				.filter(({ name, type }) => type === "file" && /\.mdx?$/u.test(name))
				.map(({ name }) => ({ value: name, label: name }));
			refreshOptions(postPicker, postChoices);
			refreshAlbums(JSON.parse(webFile.text));
			github = candidate;
			$("#account").textContent = `@${user.login}`;
			$("#sign-in").hidden = true;
			workspace.hidden = false;
			status("");
		} catch (error) {
			candidate.close();
			throw error;
		}
	});
});

$("#logout").addEventListener("click", () => {
	github?.close();
	github = undefined;
	showNewPost();
	for (const form of [newPost, editPost, albumForm]) form.reset();
	newPost.elements.date.value = dateToday();
	workspace.hidden = true;
	$("#sign-in").hidden = false;
	albumForm.elements.photos.dispatchEvent(new Event("change"));
	syncAlbumFields();
	status("已退出。");
	login.elements.token.focus();
});

for (const button of document.querySelectorAll("[data-screen]")) {
	button.addEventListener("click", () => {
		for (const tab of document.querySelectorAll("[data-screen]")) {
			tab.setAttribute("aria-pressed", String(tab === button));
			$(`#${tab.dataset.screen}-panel`).hidden = tab !== button;
		}
		status("");
	});
}

postPicker.addEventListener("change", () => {
	const name = postPicker.value;
	if (!name) return showNewPost();
	editing = undefined;
	editPost.hidden = true;
	newPost.hidden = true;
	void run(async () => {
		try {
			const path = `${postsPath}/${name}`;
			const file = await github.contents(path);
			const article =
				/^(---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*\r?\n)([\s\S]*)/mu.exec(
					file.text,
				);
			if (article?.index !== 0)
				throw new Error("这篇文章没有可识别的顶部配置。");
			const [, opening, header, closing, body] = article;
			editing = { path, sha: file.sha, opening, header, closing };
			editPost.elements.body.value = body;
			editPost.querySelector('[value="publish"]').hidden =
				!/^draft:\s*true\b/mu.test(header);
			editPost.hidden = false;
			status("");
		} catch (error) {
			showNewPost();
			throw error;
		}
	});
});

newPost.addEventListener("submit", (event) => {
	event.preventDefault();
	const values = readForm(newPost);
	const draft = event.submitter?.value === "draft";
	void run(async () => {
		const { title, slug, date, body, description, image, category, tags } =
			values;
		if (!title.trim() || !body.trim() || !slugFormat.test(slug))
			throw new Error("请填写标题、正文和有效的网址短名。");
		if (!/^\d{4}-\d{2}-\d{2}$/u.test(date))
			throw new Error("请填写有效的发布日期。");
		const cover = image.trim();
		if (cover && !/^https:\/\/[^\s\\]+$|^\/(?!\/)[^\\]*$/u.test(cover)) {
			throw new Error("封面地址需使用 HTTPS 链接或以 / 开头的博客路径。");
		}
		const quote = (value) => JSON.stringify(value.trim());
		const header = [
			`title: ${quote(title)}`,
			`published: ${date}`,
			`description: ${quote(description)}`,
			`image: ${quote(image)}`,
			`tags: ${JSON.stringify(parseTags(tags))}`,
			`category: ${quote(category)}`,
			`draft: ${draft}`,
			`slug: ${quote(slug)}`,
		].join("\n");
		const filename = `${slug}.md`;
		if (
			[...postPicker.options].some(
				({ value }) => value === filename || value === `${slug}.mdx`,
			)
		) {
			throw new Error("这个网址短名已有文章，请换一个。");
		}
		status(draft ? "正在保存草稿…" : "正在发布文章…");
		const result = await github.save(
			`${postsPath}/${filename}`,
			`---\n${header}\n---\n\n${body.trimEnd()}\n`,
			draft ? "content: save post draft" : "content: publish post",
		);
		postPicker.add(new Option(filename, filename));
		newPost.reset();
		newPost.elements.date.value = dateToday();
		showCommit(
			draft
				? "草稿已保存，可以从文章列表打开。"
				: "文章已提交，等待 GitHub Pages 发布。",
			result,
		);
	});
});

editPost.addEventListener("submit", (event) => {
	event.preventDefault();
	const body = editPost.elements.body.value;
	const publish = event.submitter?.value === "publish";
	void run(async () => {
		if (!editing || !body.trim()) throw new Error("请选择文章并填写正文。");
		const { path, opening, closing } = editing;
		const header = publish
			? editing.header.replace(/^draft:[ \t]*true[^\r\n]*/mu, "draft: false")
			: editing.header;
		status("正在保存文章…");
		const result = await github.save(
			path,
			opening + header + closing + body,
			"content: update post",
			editing.sha,
		);
		editing.sha = result.content.sha;
		editing.header = header;
		editPost.querySelector('[value="publish"]').hidden =
			!/^draft:\s*true\b/mu.test(header);
		showCommit("文章已更新，等待 GitHub Pages 发布。", result);
	});
});

albumPicker.addEventListener("change", syncAlbumFields);
albumForm.elements.photos.addEventListener("change", () => {
	const count = albumForm.elements.photos.files.length;
	$("#selection").textContent = count
		? `已选 ${count} 张照片，每批最多 30 张。`
		: "支持 JPG、PNG、WebP、AVIF。每批最多 30 张，上传前会压缩为 WebP。";
});

async function preparePhoto(file, id) {
	if (
		!/^image\/(jpeg|png|webp|avif)$/u.test(file.type) ||
		file.size > 30 * 1024 * 1024
	) {
		throw new Error(`${file.name} 格式不受支持或超过 30 MB。`);
	}
	const bitmap = await createImageBitmap(file);
	const canvas = document.createElement("canvas");
	const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	try {
		canvas
			.getContext("2d")
			.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	} finally {
		bitmap.close();
	}
	const encoded = await new Promise((resolve) =>
		canvas.toBlob(resolve, "image/webp", 0.84),
	);
	if (encoded?.type !== "image/webp")
		throw new Error(
			"当前浏览器无法生成 WebP，请使用新版 Chrome、Edge 或 Firefox。",
		);
	const bytes = new Uint8Array(await encoded.arrayBuffer());
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
	const signature = Array.from(hash, (number) =>
		number.toString(16).padStart(2, "0"),
	).join("");
	return { path: `img/web/${id}/${signature}.webp`, bytes };
}

albumForm.addEventListener("submit", (event) => {
	event.preventDefault();
	const values = readForm(albumForm);
	const files = [...albumForm.elements.photos.files];
	void run(async () => {
		const target = values.album;
		const id = target || values.id;
		if (!slugFormat.test(id) || (!target && !values.name.trim()))
			throw new Error("请填写相册名称和有效的网址短名。");
		if (files.length === 0 || files.length > 30)
			throw new Error("每次请选择 1 至 30 张照片。");
		status("正在检查相册清单…");
		const { file, albums } = await getWebAlbums();
		const previous = albums.find((album) => album.id === id);
		if (!target && (previous || publicAlbums.reserved.includes(id)))
			throw new Error("相册网址短名已被占用，请换一个。");
		if (
			target &&
			!previous &&
			!publicAlbums.available.some((album) => album.id === id)
		)
			throw new Error("该相册已不可用，请刷新后重试。");
		const compressed = [];
		for (const [index, photo] of files.entries()) {
			status(`正在压缩第 ${index + 1}/${files.length} 张照片…`);
			compressed.push(await preparePhoto(photo, id));
		}
		const base = previous ?? {
			id,
			name: target
				? publicAlbums.available.find((album) => album.id === id).name
				: values.name.trim(),
			description: values.description?.trim() || "",
			date: values.date || "",
			location: values.location?.trim() || "",
			tags: parseTags(values.tags || ""),
			media: [],
		};
		const photoUrls = new Set(base.media.map(({ photo }) => photo));
		const added = [];
		for (const photo of compressed) {
			const url = `${imageHost}/${photo.path}`;
			if (photoUrls.has(url)) continue;
			photoUrls.add(url);
			added.push({ photo: url });
		}
		if (!added.length) {
			status("这些照片已经在相册里了。");
			return;
		}
		await github.uploadPhotos(compressed, status);
		const updated = { ...base, media: [...base.media, ...added] };
		if (previous) albums.splice(albums.indexOf(previous), 1, updated);
		else albums.push(updated);
		status("照片已传到图床，正在更新博客相册…");
		const result = await github.save(
			albumsPath,
			`${JSON.stringify(albums, null, "\t")}\n`,
			"content: update photo album",
			file.sha,
		);
		albumForm.reset();
		refreshAlbums(albums, id);
		albumForm.elements.photos.dispatchEvent(new Event("change"));
		showCommit(
			`已提交 ${added.length} 张照片，等待 GitHub Pages 发布。`,
			result,
		);
	});
});
