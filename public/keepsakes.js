(() => {
	if (window.__lifeStarted) return;
	window.__lifeStarted = true;
	const read = (k) => {
		try {
			return localStorage.getItem("life:" + k);
		} catch {
			return null;
		}
	};
	const save = (k, v) => {
		try {
			localStorage.setItem("life:" + k, v);
		} catch {}
	};
	let last,
		dispose = () => {};
	function mount() {
		const root = document.querySelector("#keepsakes");
		if (!root) return;
		const post = document.querySelector("#post-container");
		if (last === root && last.post === post && last.path === location.pathname)
			return;
		dispose();
		last = root;
		root.post = post;
		root.path = location.pathname;
		const abort = new AbortController(),
			opts = { signal: abort.signal };
		const feature = JSON.parse(root.dataset.features);
		const reduced = matchMedia("(prefers-reduced-motion: reduce)");
		const field = root.querySelector(".spin-field");
		if (field) {
			field.replaceChildren();
			for (let i = 0; i < 45; i++) {
				const spin = document.createElement("i");
				spin.textContent = "↑";
				field.append(spin);
			}
			function align(x, y) {
				const box = field.getBoundingClientRect();
				[...field.children].forEach((spin, i) => {
					const dx = x - box.left - (((i % 9) + 0.5) * box.width) / 9,
						dy = y - box.top - ((Math.floor(i / 9) + 0.5) * box.height) / 5;
					spin.style.transform =
						"rotate(" + (Math.atan2(dy, dx) + Math.PI / 2) + "rad)";
				});
			}
			field.onpointermove = field.onpointerdown = (e) =>
				align(e.clientX, e.clientY);
			field.onclick = (e) => {
				if (!e.detail) {
					const b = field.getBoundingClientRect();
					align(
						b.left + Math.random() * b.width,
						b.top + Math.random() * b.height,
					);
				}
			};
			field.onpointerleave = (e) => {
				if (e.pointerType === "mouse")
					for (const i of field.children) i.style.transform = "";
			};
		}
		const toggle = root.querySelector("[data-season]");
		const season = Math.floor(((new Date().getMonth() + 10) % 12) / 3);
		const layer = document.createElement("div");
		layer.className = "season-field";
		layer.setAttribute("aria-hidden", "true");
		function paint() {
			layer.replaceChildren();
			const on = read("seasons") !== "off" && !reduced.matches;
			if (toggle)
				toggle.textContent = reduced.matches
					? "四季特效 · 已遵循减少动态设置"
					: (on ? "关闭" : "开启") + ["春樱", "夏萤", "秋叶", "冬雪"][season];
			if (
				!on ||
				!feature.seasons ||
				!["/", "/index.html"].includes(location.pathname)
			)
				return;
			for (let i = 0; i < (innerWidth < 640 ? 8 : 17); i++) {
				const s = document.createElement("i");
				s.style.cssText =
					"left:" +
					Math.random() * 100 +
					"%;background:" +
					["#f2b2bb", "#f9ec88", "#cf7635", "#fafcff"][season] +
					";animation-duration:" +
					(12 + Math.random() * 18) +
					"s;animation-delay:-" +
					Math.random() * 32 +
					"s";
				if (season === 1 || season === 3) s.style.borderRadius = "100%";
				if (season === 1) {
					s.style.boxShadow = "0 0 10px 3px #ffde64";
					s.style.animationDirection = "reverse";
				}
				layer.append(s);
			}
		}
		if (toggle) {
			document.body.append(layer);
			toggle.onclick = () => {
				save("seasons", read("seasons") === "off" ? "on" : "off");
				paint();
			};
			paint();
			reduced.addEventListener("change", paint, opts);
		}
		let toast,
			store = () => {};
		if (post && feature.reading) {
			const key = "reading:" + location.pathname,
				old = Number(read(key));
			const top = () => post.getBoundingClientRect().top + scrollY;
			const span = () => Math.max(1, post.offsetHeight - innerHeight);
			let manual = false;
			function remember() {
				if (!manual || !post.isConnected) return;
				const at = (scrollY - top()) / span();
				save(key, at > 0.035 && at < 0.975 ? String(at) : "0");
			}
			store = remember;
			for (const name of ["wheel", "touchmove", "keydown", "pointerdown"])
				window.addEventListener(
					name,
					() => {
						manual = true;
					},
					opts,
				);
			let timer = 0;
			window.addEventListener(
				"scroll",
				() => {
					if (!manual) return;
					clearTimeout(timer);
					timer = setTimeout(remember, 180);
				},
				opts,
			);
			abort.signal.addEventListener("abort", () => clearTimeout(timer));
			window.addEventListener("pagehide", remember, opts);
			if (old > 0.035 && old < 0.975 && !location.hash) {
				toast = document.createElement("aside");
				toast.className = "reading-return";
				const go = document.createElement("button"),
					skip = document.createElement("button");
				go.textContent = "继续上次阅读 · " + Math.round(old * 100) + "%";
				skip.textContent = "从头读";
				go.onclick = () => {
					manual = true;
					scrollTo({ top: top() + old * span(), behavior: "instant" });
					toast.remove();
				};
				skip.onclick = () => {
					save(key, "0");
					toast.remove();
					scrollTo({ top: top(), behavior: "instant" });
				};
				toast.append(go, skip);
				document.body.append(toast);
			}
		}
		dispose = () => {
			store();
			abort.abort();
			layer.remove();
			toast?.remove();
		};
	}
	for (const event of [
		"DOMContentLoaded",
		"swup:page:view",
		"swup:contentReplaced",
		"astro:page-load",
	])
		document.addEventListener(event, () => requestAnimationFrame(mount));
	mount();
})();
