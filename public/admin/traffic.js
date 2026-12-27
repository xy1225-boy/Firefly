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

async function visitorMap(data,signal){
 const response=await fetch("./regions.json",{signal});
 const regions=await response.json();
 const config=await fetch("./life-options.json",{signal,cache:"no-store"}).then(r=>r.json());
 if(signal.aborted||!config.enabled.visitors)return;
 el("world").hidden=false;
 const map=el("map"),places=el("places");
 map.replaceChildren();places.replaceChildren();
 const names=new Intl.DisplayNames(["zh-CN"],{type:"region"});
 for(const {code,views} of data.countries||[]){
 if(!/^[A-Z]{2}$/.test(code))continue;
 const label=(names.of(code)||code)+" · "+views;
 const tag=document.createElement("span");tag.textContent=label;places.append(tag);
 if(!regions[code])continue;
 const [lng,lat]=regions[code],dot=document.createElement("i");
 dot.style.left=(lng+180)/3.6+"%";dot.style.top=(90-lat)/1.8+"%";
 dot.style.width=Math.min(36,9+Math.sqrt(views)*2)+"px";dot.title=label;
 map.append(dot);
 }
 if(!places.childElementCount)places.textContent="还没有可定位的访问记录。";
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
	el("report").hidden = false;
	plot(data.series.slice(-Number(el("days").value)));
}

export function initTraffic(github) {
	let data, controller;
	function lock() {
		controller?.abort();
		data = null;
		el("report").hidden = true;
		el("world").hidden=true; el("map").replaceChildren();el("places").replaceChildren();
		for (const id of ["rows", "chart", "today", "total", "status", "note"])
			el(id).replaceChildren();
	}
	async function refresh() {
		controller?.abort();
		el("retry").hidden = true;
		controller = new AbortController();
		const signal = controller.signal;
		el("status").textContent = "正在读取统计…";
		try {
			const response = await github.studioRequest("traffic", { signal });
			if (signal.aborted) return;
			if (response.status === 401) {
				lock();
				el("status").textContent = "当前令牌未绑定访问统计，请使用已绑定的后台令牌登录。";
				return;
			}
			if (!response.ok) throw Error();
			const value = await response.json();
			if (signal.aborted) return;
			data = value;
			show(data);
			visitorMap(data, signal).catch(()=>{if(!signal.aborted)el("world").hidden=true;});
			el("status").textContent =
				"更新于 " +
				data.updated +
				" · " +
				(data.start ? "自 " + data.start + " 起统计" : "等待首次访问");
		} catch {
			if (signal.aborted) return;
			el("retry").hidden = !!data;
			el("status").textContent =
				"统计服务未连接，请检查部署或稍后刷新。" +
					(data ? "下方为上次结果。" : "");
		}
	}
	el("days").onchange = () =>
		data && plot(data.series.slice(-Number(el("days").value)));
	el("refresh").onclick = refresh;
	el("retry").onclick = refresh;
	refresh();
	return lock;
}
