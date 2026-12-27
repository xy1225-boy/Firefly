(() => {
	if (customElements.get("life-pages")) return;
	function node(tag, cls, text) {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text != null) e.textContent = text;
		return e;
	}
	function button(text, fn, cls = "") {
		const b = node("button", cls, text);
		b.type = "button";
		b.onclick = fn;
		return b;
	}
	function link(text, path) {
		const a = node("a", "jump", text);
		if (/^\/(?!\/)[^\\]*$|^https:\/\//.test(path)) a.href = path;
		return a;
	}
	function image(path, alt) {
		const img = node("img");
		img.alt = alt || "";
		img.loading = "lazy";
		if (/^(\/(?!\/)|https:\/\/)/.test(path)) img.src = path;
		return img;
	}
	function choices(root, items, active, choose) {
		const row = node("div", "pills");
		for (const [key, label] of items) {
			const b = button(
				label,
				() => choose(key),
				active === key ? "picked" : "",
			);
			b.setAttribute("aria-pressed", String(active === key));
			row.append(b);
		}
		root.append(row);
	}
	class LifePages extends HTMLElement {
		connectedCallback() {
			if (this.ready) return;
			this.ready = true;
			const { view, records, albums, tracks, posts, dramas } = JSON.parse(
				this.dataset.json,
			);
			const album = (r) => albums.find((a) => a.id === r.album);
			const photos = (r) =>
				r.photos?.length
					? r.photos
					: [r.photo || album(r)?.photo].filter(Boolean);
			const empty = (text) => this.append(node("p", "empty", text));
			function card(r, kind = "") {
				const box = node("article", "leaf");
				const meta = [kind, r.date, r.province, r.city, r.people]
					.filter(Boolean)
					.join("  ·  ");
				if (meta) box.append(node("small", "", meta));
				if (r.title) box.append(node("h2", "", r.title));
				if (r.text) box.append(node("p", "", r.text));
				const pics = node("div", "pictures");
				for (const p of photos(r)) {
					const a = link("", p);
					a.className = "";
					a.target = "_blank";
					a.rel = "noopener noreferrer";
					a.append(image(p, r.title));
					pics.append(a);
				}
				if (pics.childElementCount) box.append(pics);
				const row = node("div", "pills");
				if (album(r))
					row.append(
						link("翻开相册 ↗", "/gallery/" + encodeURIComponent(r.album) + "/"),
					);
				if (r.post) row.append(link("阅读随笔 ↗", r.post));
				if (r.drama)
					row.append(
						link(
							"去书架看看 ↗",
							"/dramas/?book=" + encodeURIComponent(r.drama),
						),
					);
				if (row.childElementCount) box.append(row);
				return box;
			}
			if (view === "map") {
				const unique = (k) =>
					new Set(records.map((r) => r[k]).filter(Boolean)).size;
				let mode = "local",
					active = 0;
				function draw(root) {
					root.replaceChildren();
					root.append(
						node(
							"div",
							"meta",
							unique("country") +
								" 个国家或地区  ·  " +
								unique("province") +
								" 个省区  ·  " +
								new Set(
									records.map((r) =>
										[r.country, r.province, r.title].join("/"),
									),
								).size +
								" 座城市  ·  " +
								records.length +
								" 段旅程",
						),
					);
					choices(
						root,
						[
							["local", "旅途近景"],
							["cn", "国内"],
							["world", "世界"],
						],
						mode,
						(m) => {
							mode = m;
							draw(root);
						},
					);
					const visible = records.filter(
						(r) =>
							mode !== "cn" ||
							["中国", "中国大陆", "中国香港", "中国澳门", "中国台湾"].includes(
								r.country,
							),
					);
					if (!visible.includes(records[active]))
						active = records.indexOf(visible[0]);
					let west = -180,
						north = 90,
						span = 360,
						height = 180;
					if (mode === "cn") {
						west = 71;
						north = 56;
						span = 68;
						height = 41;
					}
					if (mode === "local" && visible.length) {
						const point = records[active];
						const near = visible.filter(
							(p) =>
								Math.abs(p.lng - point.lng) < 11 &&
								Math.abs(p.lat - point.lat) < 7,
						);
						const xs = near.map((r) => Number(r.lng)),
							ys = near.map((r) => Number(r.lat));
						const minX = Math.min(...xs),
							maxX = Math.max(...xs),
							minY = Math.min(...ys),
							maxY = Math.max(...ys);
						span = Math.max(6, 1.6 * (maxX - minX), 3.5 * (maxY - minY));
						height = span * 0.56;
						west = (minX + maxX - span) / 2;
						north = (minY + maxY + height) / 2;
					}
					const atlas = node("div", "atlas");
					atlas.style.aspectRatio = String(span / height);
					const land = image("/admin/land.svg", "");
					land.style.cssText =
						"width:" +
						36000 / span +
						"%;height:" +
						18000 / height +
						"%;left:" +
						((-180 - west) * 100) / span +
						"%;top:" +
						((north - 90) * 100) / height +
						"%;object-fit:fill";
					atlas.append(land);
					const compass = node("span", "north", "↑ N");
					atlas.append(compass);
					const points = visible.map((r) => [
						((r.lng - west) * 100) / span,
						((north - r.lat) * 100) / height,
					]);
					if (mode === "local" && points.length > 1) {
						const ns = "http://www.w3.org/2000/svg",
							svg = document.createElementNS(ns, "svg"),
							route = document.createElementNS(ns, "polyline");
						svg.setAttribute("viewBox", "0 0 100 100");
						svg.setAttribute("preserveAspectRatio", "none");
						route.setAttribute(
							"points",
							points.map((p) => p.join(",")).join(" "),
						);
						route.setAttribute("vector-effect", "non-scaling-stroke");
						svg.append(route);
						atlas.append(svg);
					}
					for (const r of visible) {
						const i = records.indexOf(r),
							x = ((r.lng - west) * 100) / span,
							y = ((north - r.lat) * 100) / height;
						if (x < 0 || x > 100 || y < 0 || y > 100) continue;
						const pin = button(
							"",
							() => {
								active = i;
								draw(root);
							},
							"pin",
						);
						pin.style.left = x + "%";
						pin.style.top = y + "%";
						pin.setAttribute("aria-label", r.title + " " + r.date);
						pin.title = r.title;
						pin.setAttribute("aria-pressed", String(i === active));
						if (i === active || (mode === "local" && visible.length < 6))
							pin.append(node("span", "", r.title));
						atlas.append(pin);
					}
					root.append(
						atlas,
						node(
							"small",
							"",
							"城市位置示意 · Natural Earth  ·  点击地点翻看旅行记录",
						),
					);
					choices(
						root,
						visible.map((r) => [r.id, r.title + " · " + r.date]),
						records[active]?.id,
						(k) => {
							active = records.findIndex((r) => r.id === k);
							draw(root);
						},
					);
					if (visible.length) root.append(card(records[active]));
					else empty("这里还没有足迹。");
				}
				draw(this);
			} else if (view === "wishes") {
				const done = records.filter((r) => r.state === "已完成").length,
					bar = node("progress");
				bar.max = 100;
				bar.value = done;
				this.append(
					node("h2", "", done + " / 100 件心愿已实现"),
					bar,
					node(
						"small",
						"",
						"已写下 " + records.length + " 件 · 给下一件心愿留一点位置。",
					),
				);
				const chart = node("div", "wish-grid");
				chart.setAttribute("aria-hidden", "true");
				for (let i = 0; i < 100; i++) {
					const wish = records[records.length - i - 1];
					const mark = node(
						"i",
						!wish
							? ""
							: wish.state === "已完成"
								? "complete"
								: wish.state === "进行中"
									? "going"
									: "waiting",
					);
					if (wish) mark.title = wish.title;
					chart.append(mark);
				}
				this.append(chart);
				const body = node("div");
				this.append(body);
				function filter(k) {
					body.replaceChildren();
					choices(
						body,
						["全部", "想做", "进行中", "已完成"].map((x) => [x, x]),
						k,
						filter,
					);
					const list = records.filter((r) => k === "全部" || r.state === k);
					if (!list.length)
						body.append(
							node(
								"div",
								"empty",
								records.length
									? "这个分类暂时没有心愿。"
									: "第 001 件心愿，等我写下。",
							),
						);
					for (const r of list)
						body.append(
							card(
								r,
								"№ " +
									String(records.length - records.indexOf(r)).padStart(3, "0") +
									" · " +
									r.state,
							),
						);
				}
				filter("全部");
			} else if (view === "moments") {
				if (!records.length) empty("还没有发布动态。");
				for (const r of records) this.append(card(r, "晓阳"));
			} else if (view === "stories") {
				const grid = node("div", "tiles");
				for (const r of [
					...records,
					...albums.filter(
						(a) =>
							a.photo &&
							a.text &&
							!records.some((r) => photos(r).includes(a.photo)),
					),
				]) {
					const box = node("details", "leaf flip"),
						front = node("summary");
					front.append(
						image(photos(r)[0], r.title),
						node("h2", "", r.title),
						node(
							"small",
							"",
							[r.date, "轻触翻面 ↻"].filter(Boolean).join("  ·  "),
						),
					);
					box.append(front, node("p", "", r.text));
					if (album(r))
						box.append(
							link("翻开相册", "/gallery/" + encodeURIComponent(r.album) + "/"),
						);
					grid.append(box);
				}
				this.append(grid);
				if (!grid.childElementCount) empty("照片背后的故事，待续。");
			} else if (view === "songs") {
				const list = [
					...records,
					...tracks
						.filter((t) => !records.some((r) => r.track === t.url))
						.map((t) => ({ track: t.url })),
				];
				for (const r of list) {
					const i = tracks.findIndex((t) => t.url === r.track),
						track = tracks[i];
					if (!track) continue;
					const box = node("article", "leaf");
					if (track.cover)
						box.append(
							Object.assign(image(track.cover, track.name), {
								className: "disc",
							}),
						);
					box.append(
						node(
							"small",
							"",
							[r.title, r.date, track.artist].filter(Boolean).join(" · "),
						),
						node("h2", "", track.name),
					);
					if (r.text) box.append(node("p", "", r.text));
					box.append(
						button("▶  播放", (e) => {
							if (window.__fireflyMusic)
								window.__fireflyMusic.playTrackByIndex(i);
							else e.currentTarget.textContent = "播放器未开启";
						}),
					);
					this.append(box);
				}
				if (!this.childElementCount) empty("歌单还在准备中。");
			} else if (view === "wander") {
				const pool = [
					...posts.map((p) => ({ ...p, kind: "随笔" })),
					...albums.map((a) => ({ ...a, kind: "相册" })),
					...dramas.map((d) => ({ ...d, kind: "书架", drama: d.id })),
				];
				const slot = node("div");
				let current;
				const shuffle = () => {
					const next = pool.filter((p) => p !== current);
					const types = [...new Set(next.map((p) => p.kind))];
					const pick = (a) => a[Math.floor(Math.random() * a.length)];
					const type = pick(types);
					current = pick(next.filter((p) => p.kind === type)) || current;
					if (current) slot.replaceChildren(card(current, current.kind));
					else slot.textContent = "暂时没有可浏览的内容。";
				};
				this.append(slot, button("↻  再抽一张", shuffle));
				shuffle();
			}
		}
	}
	customElements.define("life-pages", LifePages);
})();
