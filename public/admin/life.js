const path = "src/config/life.json";
const names = {
	map: "足迹地图",
	wishes: "愿望清单",
	moments: "说说动态",
	stories: "照片故事",
	songs: "人生歌单",
	capsules: "时光胶囊",
	settings: "功能开关",
	wander: "随便逛逛",
	cards: "电子明信片",
	seasons: "四季主题",
	magnet: "磁矩彩蛋",
	reading: "阅读记忆",
	visitors: "访客地图",
};
const cities = {
	北京: ["北京", 39.9, 116.41],
	上海: ["上海", 31.23, 121.47],
	广州: ["广东", 23.13, 113.26],
	深圳: ["广东", 22.54, 114.06],
	苏州: ["江苏", 31.3, 120.59],
	南京: ["江苏", 32.06, 118.8],
	合肥: ["安徽", 31.82, 117.23],
	杭州: ["浙江", 30.27, 120.16],
	宁波: ["浙江", 29.87, 121.55],
	温州: ["浙江", 28.0, 120.7],
	武汉: ["湖北", 30.59, 114.31],
	厦门: ["福建", 24.48, 118.09],
	西安: ["陕西", 34.34, 108.94],
	成都: ["四川", 30.57, 104.07],
	重庆: ["重庆", 29.56, 106.55],
	长沙: ["湖南", 28.23, 112.94],
	青岛: ["山东", 36.07, 120.38],
	济南: ["山东", 36.65, 117.12],
	天津: ["天津", 39.12, 117.2],
	大连: ["辽宁", 38.91, 121.62],
	哈尔滨: ["黑龙江", 45.8, 126.53],
	福州: ["福建", 26.08, 119.3],
	昆明: ["云南", 25.04, 102.71],
	黄山: ["安徽", 29.71, 118.34],
	南昌: ["江西", 28.68, 115.86],
	郑州: ["河南", 34.75, 113.62],
	贵阳: ["贵州", 26.65, 106.63],
	桂林: ["广西", 25.27, 110.29],
	香港: ["香港", 22.32, 114.17],
	台北: ["台湾", 25.04, 121.56],
	东京: ["东京都", 35.68, 139.69, "日本"],
	大阪: ["大阪府", 34.69, 135.5, "日本"],
	京都: ["京都府", 35.01, 135.77, "日本"],
	札幌: ["北海道", 43.06, 141.35, "日本"],
};
const today = (plus = 0) =>
	new Date(Date.now() + 28800000 + 86400000 * plus).toISOString().slice(0, 10);
function node(tag, text = "", cls = "") {
	const el = document.createElement(tag);
	el.textContent = text;
	el.className = cls;
	return el;
}
function button(label, fn, cls) {
	const el = node("button", label, cls);
	el.type = "button";
	el.onclick = fn;
	return el;
}
export async function initLife(
	github,
	{ run, status, committed, upload, bindPicker, albums },
) {
	const [file, options] = await Promise.all([
		github.contents(path),
		fetch("./life-options.json", { cache: "no-store" }).then((r) => {
			if (!r.ok) throw Error("请稍后刷新，生活手记尚未构建完成。");
			return r.json();
		}),
	]);
	let data = JSON.parse(file.text),
		sha = file.sha,
		kind = "map",
		dirty = false,
		version = 0;
	const root = document.querySelector("#life");
	const menu = node("div", "", "life-tabs"),
		holder = node("div"),
		history = node("div");
	root.replaceChildren(node("h1", "生活手记"), menu, holder, history);
	function confirmLeave() {
		return !dirty || confirm("放弃尚未保存的内容？");
	}
	for (const k of [
		"map",
		"wishes",
		"moments",
		"stories",
		"songs",
		"capsules",
		"settings",
	]) {
		menu.append(
			button(names[k], () => {
				if (confirmLeave()) {
					kind = k;
					edit();
				}
			}),
		);
	}
	async function save(next) {
		status("正在保存…");
		const result = await github.save(
			path,
			JSON.stringify(next, null, "\t") + "\n",
			"content: update life journal",
			sha,
		);
		sha = result.content.sha;
		data = next;
		dirty = false;
		edit();
		committed("生活手记已保存，等待网站构建。", result);
	}
	async function capsule(payload) {
		const response = await github.studioRequest(
			"guestbook",
			payload
				? {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify(payload),
					}
				: {},
			"capsules=1",
		);
		if (!response.ok)
			throw Error(
				response.status === 401
					? "请使用已绑定的后台令牌。"
					: "未能处理胶囊，请核对日期并稍后重试。",
			);
		return response.json();
	}
	async function letters() {
		const current = ++version;
		history.replaceChildren(node("small", "正在读取胶囊…"));
		try {
			const { items } = await capsule();
			if (current !== version) return;
			history.replaceChildren();
			if (!items.length) history.append(node("small", "还没有封存的信。"));
			for (const item of items) {
				const row = node("div", "", "card");
				row.append(
					node("h2", item.title),
					node(
						"small",
						item.opens + (item.letter ? " · 已解锁" : " · 等待开启"),
					),
				);
				if (item.letter) {
					const details = node("details");
					details.append(node("summary", "拆信"), node("p", item.letter));
					row.append(details);
				}
				row.append(
					button("删除", () => {
						if (confirm("永久删除这封信？"))
							run(async () => {
								await capsule({ id: item.id, action: "delete" });
								await letters();
							});
					}),
				);
				history.append(row);
			}
		} catch (e) {
			if (current === version)
				history.replaceChildren(
					node("small", e.message),
					button("重试", letters),
				);
		}
	}
	function edit(old = {}) {
		++version;
		dirty = false;
		for (const b of menu.children)
			b.setAttribute("aria-pressed", String(b.textContent === names[kind]));
		const form = node("form", "", "card");
		form.method = "post";
		holder.replaceChildren(form);
		history.replaceChildren();
		form.oninput = () => (dirty = true);
		function field(
			key,
			label,
			type = "text",
			required = false,
			initial = "",
			list = [],
		) {
			const wrap = node("label", label);
			const el = node(
				type === "select" || type === "textarea" ? type : "input",
			);
			if (el.tagName === "INPUT") el.type = type;
			if (type === "select")
				for (const [id, name] of list) el.add(new Option(name, id));
			el.name = key;
			el.required = required;
			el.value = old[key] ?? initial;
			if (type === "textarea") {
				el.rows = 5;
				el.maxLength = kind === "capsules" ? 1600 : 2000;
				wrap.className = "full";
			}
			if (type === "text") el.maxLength = 80;
			wrap.append(el);
			form.append(wrap);
			return el;
		}
		const submit = node("button", "保存并发布", "primary full");
		submit.type = "submit";
		if (kind === "settings") {
			form.append(
				node(
					"small",
					"控制入口与显示效果，不会删除旧数据。公开仓库中的记录不会因关闭入口而变为私密。",
					"full",
				),
			);
			for (const [k, on] of Object.entries(data.enabled)) {
				const c = field(k, names[k], "checkbox");
				c.checked = on;
				c.parentNode.className = "life-check";
			}
			form.append(submit);
			form.onsubmit = (e) => {
				e.preventDefault();
				const enabled = Object.fromEntries(
					Object.keys(data.enabled).map((k) => [
						k,
						form.elements.namedItem(k).checked,
					]),
				);
				run(() => save({ ...data, enabled }));
			};
			return;
		}
		if (kind === "capsules") {
			if (!data.enabled.capsules) {
				form.append(node("p", "请在功能开关中开启时光胶囊。"));
				return;
			}
			form.append(
				node(
					"small",
					"仅限后台。信件存放在独立于公开仓库的数据库，北京时间到期日零点后可读。非端到端加密，请勿填写密码等机密信息。",
					"full",
				),
			);
			field("title", "信封标题", "text", true).maxLength = 70;
			const date = field("opens", "开启日期", "date", true, today(365));
			date.min = today(1);
			date.max = "2099-12-31";
			field("letter", "写给未来的自己", "textarea", true);
			submit.textContent = "封存这封信";
			form.append(submit);
			form.onsubmit = (e) => {
				e.preventDefault();
				const values = Object.fromEntries(new FormData(form));
				if (confirm("封存后，到期前无法在后台查看或编辑正文。继续吗？"))
					run(async () => {
						await capsule(values);
						edit();
						status("信件已封存。");
					});
			};
			letters();
			return;
		}
		const records = data.records.filter((r) => r.kind === kind);
		form.append(node("h2", old.id ? "编辑记录" : "新增" + names[kind], "full"));
		if (kind === "wishes")
			form.append(
				node(
					"small",
					"已写下 " +
						records.length +
						" / 100 件心愿，完成后可编辑进度、日期和照片。",
					"full",
				),
			);
		if (!data.enabled[kind])
			form.append(
				node("small", "当前入口已关闭，保存后内容仍会进入公开仓库。", "full"),
			);
		const title = field(
			"title",
			{
				map: "城市",
				wishes: "愿望",
				moments: "标题（选填）",
				stories: "照片标题",
				songs: "人生阶段 / 标题",
			}[kind],
			"text",
			kind !== "moments",
		);
		field(
			"date",
			kind === "wishes" ? "记录 / 完成日期" : "日期",
			"date",
			true,
			today(),
		);
		if (kind === "map") {
			const country = field("country", "国家或地区", "text", true, "中国"),
				province = field("province", "省 / 州", "text", true);
			const lat = field("lat", "城市纬度（北正南负）", "number", true),
				lng = field("lng", "城市经度（东正西负）", "number", true);
			for (const [c, n] of [
				[lat, 90],
				[lng, 180],
			]) {
				c.step = "any";
				c.min = -n;
				c.max = n;
			}
			title.setAttribute("list", "city-options");
			const citiesList = node("datalist");
			citiesList.id = "city-options";
			for (const c of Object.keys(cities)) citiesList.append(new Option(c, c));
			form.append(citiesList);
			title.oninput = () => {
				const v = cities[title.value.trim().replace(/市$/, "")];
				if (!Array.isArray(v)) {
					lat.value = lng.value = "";
					return;
				}
				province.value = v[0];
				lat.value = v[1];
				lng.value = v[2];
				country.value = v[3] || "中国";
			};
			field("people", "同行人（选填，公开）");
			form.append(
				node(
					"small",
					"选择常用城市可自动填入经纬度，其他地点请填写城市中心坐标。请勿公开住址。",
				),
			);
		}
		if (kind === "wishes")
			field(
				"state",
				"进度",
				"select",
				true,
				"想做",
				["想做", "进行中", "已完成"].map((v) => [v, v]),
			);
		if (kind === "songs")
			field("track", "从后台音乐列表选择", "select", true, "", [
				["", "选择曲目"],
				...options.tracks.map((t) => [t.url, t.name + " · " + t.artist]),
			]);
		const published = [...albums().values()].filter(
			(a) => !a.password && !a.requiresLocalAuth,
		);
		if (kind !== "songs")
			field("album", "关联公开相册", "select", false, "", [
				["", "不关联"],
				...published.map((a) => [a.id, a.name]),
			]);
		if (kind !== "songs")
			field("post", "关联随笔", "select", false, "", [
				["", "不关联"],
				...options.posts.map((p) => [p.url, p.title]),
			]);
		field(
			"text",
			kind === "moments" ? "此刻想说的话" : "故事 / 感想",
			"textarea",
			["moments", "stories", "songs"].includes(kind),
		);
		const photos = [...(old.photos || [])];
		if (kind !== "songs") {
			const gallery = node("div", "", "life-photos full");
			function render() {
				gallery.replaceChildren();
				photos.forEach((url, i) => {
					const b = button("移除", () => {
						photos.splice(i, 1);
						dirty = true;
						render();
					});
					const img = node("img");
					img.src = url;
					b.prepend(img);
					gallery.append(b);
				});
			}
			const max = kind === "stories" ? 1 : 9;
			const choose = node("select");
			choose.setAttribute("aria-label", "选择相册照片");
			choose.add(new Option("从公开相册选照片", ""));
			for (const a of published)
				for (const [i, item] of a.media.entries())
					if (item.photo)
						choose.add(
							new Option(a.name + " · 第 " + (i + 1) + " 张", item.photo),
						);
			choose.onchange = () => {
				if (
					choose.value &&
					!photos.includes(choose.value) &&
					photos.length < max
				) {
					photos.push(choose.value);
					dirty = true;
					render();
				} else if (photos.length >= max) status("请先移除旧照片。");
				choose.value = "";
			};
			const pick = button("＋ 上传照片");
			form.append(
				choose,
				pick,
				gallery,
				node(
					"small",
					"最多 " + max + " 张。新照片选中后会立即上传至公开图床。",
					"full",
				),
			);
			bindPicker(
				pick,
				(files) =>
					run(async () => {
						if (photos.length + files.length > max)
							throw Error("照片数量超过限制。");
						for (const file of files) {
							const [entry] = await upload(
								github,
								[file],
								"life",
								"photo",
								false,
								status,
							);
							if (!photos.includes(entry.photo)) photos.push(entry.photo);
							dirty = true;
							render();
						}
						status("照片已上传，请保存记录。");
					}),
				{ multiple: max > 1 },
			);
			render();
		}
		form.append(submit);
		if (old.id)
			form.append(
				button("取消编辑", () => {
					if (confirmLeave()) edit();
				}),
			);
		form.onsubmit = (e) => {
			e.preventDefault();
			const values = Object.fromEntries(
				[...new FormData(form)].map(([k, v]) => [k, String(v).trim()]),
			);
			if (
				[...form.querySelectorAll("[required]")].some((el) => !el.value.trim())
			)
				return status("请补全必填内容。", true);
			if (kind === "wishes" && !old.id && records.length >= 100)
				return status("已写满 100 件心愿。", true);
			if (kind === "stories" && !photos.length)
				return status("请选择一张照片。", true);
			if (kind === "map") {
				values.lat = Number(values.lat);
				values.lng = Number(values.lng);
			}
			const entry = {
				id: old.id || crypto.randomUUID(),
				kind,
				...values,
				photos,
			};
			const rows = old.id
				? data.records.map((r) => (r.id === old.id ? entry : r))
				: [entry, ...data.records];
			run(() => save({ ...data, records: rows }));
		};
		for (const r of records) {
			const row = node("div", "", "card life-item");
			row.append(
				node("strong", r.title || r.text.slice(0, 32)),
				node("small", [r.date, r.state].filter(Boolean).join(" · ")),
				button("编辑", () => {
					if (confirmLeave()) {
						edit(r);
						holder.scrollIntoView({ block: "start" });
					}
				}),
				button("删除", () => {
					if (confirmLeave() && confirm("删除这条公开记录？图床文件保留。"))
						run(() =>
							save({
								...data,
								records: data.records.filter((x) => x.id !== r.id),
							}),
						);
				}),
			);
			history.append(row);
		}
	}
	edit();
	return {
		get dirty() {
			return dirty;
		},
		hide() {
			++version;
			if (kind === "capsules") history.replaceChildren();
		},
		open() {
			if (kind === "capsules" && data.enabled.capsules) letters();
		},
	};
}
