import { timingSafeEqual } from "node:crypto";

const blog = "https://blog.xusun.eu.cc";
const day = 86400;
const local = (t) =>
	new Date((t + 28800) * 1000).toISOString().slice(0, 19).replace("T", " ");
function mask(ip) {
	if (!ip) return "";
	if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.replace(/\.\d+$/, ".*");
	if (ip.includes(":")) {
		try {
			const [first, second] = new URL("http://[" + ip + "]/").hostname
				.slice(1, -1)
				.split(":");
			return (first || "0") + ":" + (second || "0") + "::/32";
		} catch {}
	}
	return "";
}
function client(ua) {
	const os = /iPhone|iPad|iPod/i.test(ua)
		? "iOS"
		: /Android/i.test(ua)
			? "Android"
			: /Windows/i.test(ua)
				? "Windows"
				: /Macintosh/i.test(ua)
					? "macOS"
					: /Linux/i.test(ua)
						? "Linux"
						: "其他";
	const browser = /MicroMessenger/i.test(ua)
		? "微信"
		: /Edg(?:e|A|iOS)?\//.test(ua)
			? "Edge"
			: /Firefox|FxiOS/.test(ua)
				? "Firefox"
				: /Chrome|CriOS/.test(ua)
					? "Chrome"
					: /Safari/.test(ua)
						? "Safari"
						: "其他";
	return os + " · " + browser;
}
function allowed(request, env) {
	const token = request.headers
		.get("Authorization")
		?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
	if (!token) return false;
	const encode = (s) => new TextEncoder().encode(s);
	return [env.STUDIO_KEY, env.REPORT_KEY].some((key) =>
		/^[a-f0-9]{64}$/i.test(key || "") && timingSafeEqual(encode(token), encode(key)),
	);
}
export default {
	async fetch(request, env) {
		const { pathname } = new URL(request.url);
		const origin = request.headers.get("Origin");
		const write = pathname === "/visit";
		if (
			write
				? origin !== blog
				: pathname !== "/report" ||
					![blog, "https://admin.xusun.eu.cc"].includes(origin)
		)
			return new Response(null, { status: 403 });
		const headers = {
			"Cache-Control": "private, no-store",
			Vary: "Origin",
			"Access-Control-Allow-Origin": origin,
			"Access-Control-Allow-Methods": write ? "POST" : "GET",
			"Access-Control-Allow-Headers": "Authorization",
			"Access-Control-Max-Age": "3600",
		};
		const reply = (status = 204) => new Response(null, { status, headers });
		if (request.method === "OPTIONS") return reply();
		if (request.method !== (write ? "POST" : "GET")) return reply(405);
		const now = Math.floor(Date.now() / 1000);
		if (write) {
			const ua = request.headers.get("User-Agent") || "";
			if (
				!ua ||
				/bot|spider|crawler|preview|headless/i.test(ua) ||
				request.headers.get("DNT") === "1" ||
				request.headers.get("Sec-GPC") === "1"
			)
				return reply();
			if (
				!request.headers.get("Content-Type")?.startsWith("text/plain") ||
				Number(request.headers.get("Content-Length") ?? Infinity) > 2048
			)
				return reply(413);
			const body = await request.json().catch(() => null);
			if (
				typeof body?.path !== "string" ||
				body.path.length > 400 ||
				!/^\/(?!\/|admin(?:\/|$))[^?#\\\x00-\x1f]*$/.test(body.path) ||
				typeof body.id !== "string" ||
				!/^[a-f0-9-]{36}$/.test(body.id)
			)
				return reply(400);
			const cf = request.cf || {};
			const place = [
				...new Set([cf.country, cf.region, cf.city].filter(Boolean)),
			].join(" · ");
			await env.DB.prepare(
				"INSERT INTO visits(id,stamp,path,ip,location,client) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
			)
				.bind(
					body.id,
					now,
					body.path,
					mask(request.headers.get("CF-Connecting-IP")),
					place,
					client(ua),
				)
				.run();
			return reply();
		}
		if (!allowed(request, env)) return reply(401);
		const [totals, days, rows, countries] = await env.DB.batch([
			env.DB.prepare(
				"SELECT COALESCE(SUM(pv),0) AS total, MIN(day) AS start FROM daily",
			),
			env.DB.prepare("SELECT day,pv FROM daily WHERE day>=?").bind(
				local(now - 29 * day).slice(0, 10),
			),
			env.DB.prepare(
				"SELECT stamp,ip,location,client,path FROM visits WHERE stamp>? ORDER BY stamp DESC LIMIT 100",
			).bind(now - 7 * day),
			env.DB.prepare("SELECT substr(location,1,2) AS code,count(*) AS views FROM visits WHERE stamp>? AND location GLOB '[A-Z][A-Z]*' GROUP BY code ORDER BY views DESC").bind(now - 7 * day),
		]);
		const counts = new Map(days.results.map((d) => [d.day, d.pv]));
		const series = Array.from({ length: 30 }, (_, i) => {
			const date = local(now - (29 - i) * day).slice(0, 10);
			return { date, pv: counts.get(date) || 0 };
		});
		return Response.json(
			{
				...totals.results[0],
				countries: countries.results,
				today: series.at(-1).pv,
				updated: local(now),
				series,
				recent: rows.results.map(({ stamp, ...row }) => ({
					...row,
					time: local(stamp),
				})),
				note: "近 7 天最新 100 条 · IP 已脱敏 · 位置按网络出口估算",
			},
			{ headers },
		);
	},
	async scheduled(event, env) {
		await env.DB.prepare("DELETE FROM visits WHERE stamp<=?")
			.bind(Math.floor(event.scheduledTime / 1000) - 7 * day)
			.run();
	},
};
