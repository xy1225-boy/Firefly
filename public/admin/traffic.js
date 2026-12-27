const el = (id) => document.getElementById("traffic-" + id);
const number = (n) => n.toLocaleString("zh-CN");

function plot(series) {
	const root = el("chart");
	root.replaceChildren();
	const max = Math.max(1, ...series.map((d) => d.pv));
	for (const day of series) {
		const bar = document.createElement("div");
		const count = document.createElement("b");
		const label = document.createElement("small");
		const gauge = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		gauge.setAttribute("viewBox", "0 0 20 100");
		gauge.setAttribute("preserveAspectRatio", "none");
		const rect = document.createElementNS(gauge.namespaceURI, "rect");
		const height = day.pv ? Math.max(1, (day.pv / max) * 100) : 0;
		rect.setAttribute("width", "20");
		rect.setAttribute("y", String(100 - height));
		rect.setAttribute("height", String(height));
		rect.setAttribute("rx", "2");
		gauge.append(rect);
		bar.title = day.date + " · " + number(day.pv) + " 次";
		label.textContent = day.date.slice(5).replace("-", "/");
		count.textContent = number(day.pv);
		bar.append(count, gauge, label);
		root.append(bar);
	}
	root.scrollLeft = root.scrollWidth;
}

function show(data) {
	el("today").textContent = number(data.today);
	el("total").textContent = number(data.total);
	el("note").textContent = data.note;
	el("rows").replaceChildren();
	for (const row of data.recent) {
		const tr = document.createElement("tr");
		for (const text of [row.time, row.ip, row.location, row.client, row.path]) {
			const td = document.createElement("td");
			td.textContent = text || "—";
			tr.append(td);
		}
		el("rows").append(tr);
	}
	el("empty").hidden = data.recent.length > 0;
	el("login").hidden = true;
	el("report").hidden = false;
	plot(data.series.slice(-Number(el("days").value)));
}

export function initTraffic() {
	const form = el("login");
	if (form.onsubmit) return;
	const input = form.querySelector("input");
	let key = "",
		data,
		controller;
	function lock() {
		controller?.abort();
		key = "";
		data = null;
		form.reset();
		form.hidden = false;
		el("report").hidden = true;
		for (const id of ["rows", "chart", "today", "total", "status", "note"])
			el(id).replaceChildren();
	}
	async function refresh() {
		controller?.abort();
		controller = new AbortController();
		const signal = controller.signal;
		el("status").textContent = "正在读取统计…";
		try {
			const response = await fetch("https://stats.xusun.eu.cc/report", {
				headers: { Authorization: "Bearer " + key },
				credentials: "omit",
				redirect: "error",
				cache: "no-store",
				signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
			});
			if (response.status === 401) {
				lock();
				el("status").textContent = "统计密钥不正确。";
				return;
			}
			if (!response.ok) throw Error();
			const value = await response.json();
			if (signal.aborted) return;
			data = value;
			show(data);
			el("status").textContent =
				"更新于 " +
				data.updated +
				" · " +
				(data.start ? "自 " + data.start + " 起统计" : "等待首次访问");
		} catch {
			if (!signal.aborted)
				el("status").textContent =
					"统计服务未连接，请检查部署或稍后刷新。" +
					(data ? "下方为上次结果。" : "");
		}
	}
	form.onsubmit = (e) => {
		e.preventDefault();
		const candidate = input.value.trim();
		input.value = "";
		if (!/^[a-f0-9]{64}$/i.test(candidate)) {
			el("status").textContent = "请输入独立的 64 位十六进制统计密钥。";
			return;
		}
		key = candidate;
		refresh();
	};
	el("days").onchange = () =>
		data && plot(data.series.slice(-Number(el("days").value)));
	el("refresh").onclick = refresh;
	el("lock").onclick = lock;
	document.getElementById("logout").addEventListener("click", lock);
	window.addEventListener("pagehide", lock);
}
