const path = "src/config/dramas.json";
const categoriesPath = "src/config/dramaCategories.json";
const $ = (id) => document.getElementById("drama-" + id);

function coverUrl(value) {
	if (!value) return "";
	try {
		const url = new URL(value);
		if (url.protocol === "https:" && !url.username && !url.password)
			return url.href;
	} catch {}
	throw new Error("请填写有效的 HTTPS 封面链接，或留空使用片名封面。");
}

export function initShelf(github, { run, status, committed, upload }) {
	const form = $("form");
	const picker = $("picker");
	const field = (name) => form.elements.namedItem(name);
	const image = $("image");
	const category = field("category");
	const requested = new URLSearchParams(location.hash.split("?")[1]).get(
		"category",
	);
	let categories = [];
	const kind = (item) =>
		categories.includes(item.category) ? item.category : "其他";
	let entries = [];
	let sha;
	let selected = "";
	let dirty = false;

	function preview() {
		$("print").textContent =
			field("title").value.trim() ||
			(field("status").value === "待想起" ? "只记得片段" : "片名封面");
		let src = "";
		try {
			src = coverUrl(field("cover").value.trim());
		} catch {
			// 允许输入未完成的链接，提交时再检查。
		}
		if (image.getAttribute("src") !== src) {
			image.hidden = true;
			if (src) image.src = src;
			else image.removeAttribute("src");
		}
	}
	image.onload = () => {
		image.hidden = false;
	};
	image.onerror = () => {
		image.hidden = true;
	};

	function edit(id) {
		const item = entries.find((entry) => entry.id === id);
		selected = item?.id ?? "";
		picker.value = selected;
		form.reset();
		category.value = item
			? kind(item)
			: categories.includes(requested)
				? requested
				: "电视剧";
		if (item) {
			for (const key of ["title", "cover", "status", "year", "when", "memory"])
				field(key).value = item[key] ?? "";
			field("favorite").checked = item.favorite;
		}
		$("publish").textContent = item ? "保存并更新书架" : "发布到书架";
		$("remove").hidden = !item;
		dirty = false;
		preview();
	}
	function populate(id = "") {
		picker.replaceChildren(new Option("＋ 新增记录", ""));
		for (const name of categories) {
			const group = document.createElement("optgroup");
			group.label = name;
			for (const entry of entries.filter((item) => kind(item) === name)) {
				const label = entry.title || "待想起 · " + entry.memory.slice(0, 28);
				group.append(
					new Option(
						[label, entry.year, entry.status].filter(Boolean).join("　"),
						entry.id,
					),
				);
			}
			if (group.childElementCount) picker.append(group);
		}
		edit(id);
		form.hidden = false;
	}

	async function load() {
		const [file, categoryFile] = await Promise.all([
			github.contents(path),
			github.contents(categoriesPath),
		]);
		const names = JSON.parse(categoryFile.text);
		if (
			!Array.isArray(names) ||
			!names.includes("电视剧") ||
			!names.includes("其他")
		)
			throw new Error("作品分类读取失败，请重新读取书架。");
		const list = JSON.parse(file.text);
		if (
			!Array.isArray(list) ||
			!file.sha ||
			list.some((item) => !item?.id) ||
			new Set(list.map((item) => item.id)).size !== list.length
		)
			throw new Error("书架数据格式有误，已停止读取，避免覆盖原记录。");
		categories = names;
		category.replaceChildren(
			...categories.map((name) => new Option(name, name)),
		);
		entries = list;
		sha = file.sha;
		populate();
		status("");
	}

	async function publish(next, id, action) {
		if (!sha) throw new Error("请先重新读取书架。");
		const source = JSON.stringify(next, null, "\t") + "\n";
		if (new TextEncoder().encode(source).length >= 1024 * 1024)
			throw new Error("书架已接近网页编辑的大小限制，暂未保存，请先拆分数据。");
		status("正在提交书架…");
		let result;
		try {
			result = await github.save(
				path,
				source,
				"content: " + action + " drama shelf entry",
				sha,
			);
		} catch (error) {
			if (error.status === 409)
				throw new Error(
					"其他页面已更新书架。请先复制你的修改，再点「重新读取」核对后保存。",
				);
			throw error;
		}
		sha = result.content.sha;
		entries = next;
		populate(id);
		committed("书架已提交，网站构建完成后即可查看。", result);
	}

	const discard = () => !dirty || confirm("放弃书架中还没发布的修改？");
	picker.onchange = () => {
		const id = picker.value;
		picker.value = selected;
		if (discard()) {
			edit(id);
			status("");
		}
	};
	$("new").onclick = () => {
		if (!discard()) return;
		edit("");
		status("");
		field("title").focus();
	};
	$("reload").onclick = () => {
		if (discard()) run(load);
	};
	form.oninput = (event) => {
		dirty = true;
		if (["title", "cover", "status"].includes(event.target.name)) preview();
	};
	$("upload").onclick = () => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = "image/jpeg,image/png,image/webp,image/avif";
		input.onchange = () => {
			const file = input.files[0];
			if (!file) return;
			run(async () => {
				const [item] = await upload(
					github,
					[file],
					"dramas",
					"photo",
					false,
					status,
				);
				field("cover").value = item.photo;
				dirty = true;
				preview();
				status("封面已上传到公开图床，发布后才会显示在书架上。");
			});
		};
		input.click();
	};

	form.onsubmit = (event) => {
		event.preventDefault();
		run(async () => {
			const entry = { id: selected || crypto.randomUUID() };
			if (!categories.includes(category.value))
				throw new Error("请选择作品分类。");
			entry.category = category.value;
			for (const key of ["title", "cover", "status", "year", "when", "memory"])
				entry[key] = field(key).value.trim();
			entry.favorite = field("favorite").checked;
			entry.cover = coverUrl(entry.cover);
			if (entry.status === "待想起" && !entry.memory && !entry.title)
				throw new Error("请至少留下一句线索，方便以后找回这部作品。");
			if (!entry.title && entry.status !== "待想起")
				throw new Error("请填写片名，或将状态改为「待想起」。");
			if (
				entry.year &&
				(Number(entry.year) < 1900 ||
					Number(entry.year) > new Date().getFullYear())
			)
				throw new Error("请填写实际观看年份，记不清可以留空。");
			const next = selected
				? entries.map((item) =>
						item.id === selected ? { ...item, ...entry } : item,
					)
				: [entry, ...entries];
			await publish(next, entry.id, selected ? "update" : "add");
		});
	};
	$("remove").onclick = () => {
		const entry = entries.find((item) => item.id === selected);
		if (
			!entry ||
			!confirm(
				"确定从公开书架移除「" +
					(entry.title || entry.memory.slice(0, 30)) +
					"」？未保存的修改将丢失，图床文件会保留。",
			)
		)
			return;
		run(() =>
			publish(
				entries.filter((item) => item.id !== selected),
				"",
				"remove",
			),
		);
	};
	return {
		load,
		get ready() {
			return Boolean(sha);
		},
		get dirty() {
			return dirty;
		},
	};
}
