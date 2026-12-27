const preference = "xusun:traffic-disabled";
function disabled() {
	try {
		return (
			navigator.doNotTrack === "1" ||
			Reflect.get(navigator, "globalPrivacyControl") === true ||
			localStorage.getItem(preference) === "1"
		);
	} catch {
		return true;
	}
}
let lastPath = "";
function visit() {
	const opt = document.getElementById("traffic-opt");
	if (
		opt &&
		navigator.doNotTrack !== "1" &&
		!Reflect.get(navigator, "globalPrivacyControl")
	) {
		opt.hidden = false;
		opt.textContent = disabled()
			? "开启本浏览器的访问统计"
			: "关闭本浏览器的访问统计";
		opt.onclick = () => {
			try {
				localStorage.setItem(preference, disabled() ? "0" : "1");
				visit();
			} catch {
				opt.textContent = "浏览器未允许保存设置，已暂停统计";
			}
		};
	}
	if (
		location.origin !== "https://blog.xusun.eu.cc" ||
		disabled() ||
		document.visibilityState !== "visible"
	)
		return;
	const path = location.pathname;
	if (lastPath === path || /^\/admin(?:\/|$)/.test(path)) return;
	lastPath = path;
	if (!crypto.randomUUID) return;
	void fetch("https://stats.xusun.eu.cc/visit", {
		method: "POST",
		body: JSON.stringify({ id: crypto.randomUUID(), path }),
		keepalive: true,
		credentials: "omit",
		referrerPolicy: "no-referrer",
		redirect: "error",
	}).catch(() => {});
}
visit();
for (const event of [
	"swup:contentReplaced",
	"swup:page:view",
	"astro:page-load",
	"visibilitychange",
])
	document.addEventListener(event, visit);

export {};
