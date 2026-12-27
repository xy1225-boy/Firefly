import { timingSafeEqual } from "node:crypto";

const site = "https://blog.xusun.eu.cc";
const admin = "https://admin.xusun.eu.cc";
const encode = (s) => new TextEncoder().encode(s);
function mask(ip) {
	if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.replace(/\.\d+$/, ".*");
	if (!ip.includes(":")) return "";
	const [a, b] = ip.split(":");
	return (a || "0") + ":" + (b || "0") + "::/32";
}
function authorized(request, key) {
	const token = request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
	return token && /^[a-f0-9]{64}$/.test(key) && timingSafeEqual(encode(token), encode(key));
}
const clean = (value) => typeof value === "string" ? value.trim() : "";

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const manage = url.pathname === "/manage";
		const origin = request.headers.get("Origin");
		if ((!manage && url.pathname !== "/messages") ||
			(manage ? ![site, admin].includes(origin) : origin !== site))
			return new Response(null, { status: 403 });
		const headers = {
			"Access-Control-Allow-Origin": origin,
			"Access-Control-Allow-Methods": "GET, POST",
			"Access-Control-Allow-Headers": manage ? "Content-Type, Authorization" : "Content-Type",
			"Cache-Control": "no-store",
			Vary: "Origin",
		};
		const reply = (status, data = {}) => Response.json(data, { status, headers });
		if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
		if (manage && !authorized(request, env.STUDIO_KEY) && !authorized(request, env.GUESTBOOK_KEY))
			return reply(401);
		const db = env.DB;
		const now = Math.floor(Date.now() / 1000);
		const capsules = manage && url.searchParams.has("capsules");
		const today = new Date((now + 28800) * 1000).toISOString().slice(0,10);
		if (capsules && !authorized(request, env.STUDIO_KEY)) return reply(401);
		if (capsules && request.method === "GET") {
			const {results} = await db.prepare("SELECT id,title,created,opens,CASE WHEN opens<=? THEN letter ELSE NULL END AS letter FROM capsules ORDER BY opens,id").bind(today).all();
			return reply(200,{items:results,today});
		}
		if (request.method === "GET") {
			const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
			if (!Number.isSafeInteger(before) || before < 1) return reply(400);
			const visible = manage && url.searchParams.get("view") !== "published" ? 0 : 1;
			const fields = manage ? "id,created,nickname,message,email,ip" : "id,created,nickname,message";
			const { results } = await db.prepare(
				"SELECT " + fields + " FROM messages WHERE visible=? AND id<? ORDER BY id DESC LIMIT 21",
			).bind(visible, before).all();
			return reply(200, { items: results.slice(0, 20), next: results[20] ? results[19].id : null });
		}
		if (request.method !== "POST") return reply(405);
		if (!request.headers.get("Content-Type")?.startsWith("application/json")) return reply(415);
		if (Number(request.headers.get("Content-Length") ?? Infinity) > 8192) return reply(413);
		const body = await request.json().catch(() => null);
		if (!body) return reply(400);
		if (capsules) {
			if (body.action === "delete" && Number.isSafeInteger(body.id)) {
				await db.prepare("DELETE FROM capsules WHERE id=?").bind(body.id).run();
				return reply(200);
			}
			const title=clean(body.title),letter=clean(body.letter),opens=clean(body.opens);
			if(!title||title.length>70||!letter||letter.length>1600||!/^20\d\d-\d\d-\d\d$/.test(opens)||opens<=today||
				!Number.isFinite(Date.parse(opens))||new Date(opens).toISOString().slice(0,10)!==opens)return reply(400);
			await db.prepare("INSERT INTO capsules(title,letter,opens,created) VALUES(?,?,?,?)").bind(title,letter,opens,now).run();
			return reply(201);
		}
		if (manage) {
			if (!Number.isSafeInteger(body.id) || body.id < 1) return reply(400);
			if (body.action === "delete") {
				await db.prepare("DELETE FROM messages WHERE id=?").bind(body.id).run();
			} else if (body.action === "approve" || body.action === "hide") {
				await db.prepare("UPDATE messages SET visible=? WHERE id=?").bind(body.action === "approve" ? 1 : 0, body.id).run();
			} else return reply(400);
			return reply(200);
		}
		const nickname = clean(body.nickname), email = clean(body.email), message = clean(body.message);
		if (!nickname || nickname.length > 32 || /[\r\n]/.test(nickname) ||
			email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email) ||
			!message || message.length > 1000 || body.website) return reply(400);
		const ip = request.headers.get("CF-Connecting-IP") || "";
		if (!ip || !env.GUESTBOOK_KEY) return reply(503);
		const digest = await crypto.subtle.digest("SHA-256", encode(env.GUESTBOOK_KEY + ":" + ip));
		const bucket = Array.from(new Uint8Array(digest)).join("-");
		const result = await db.prepare(
			"INSERT INTO messages(created,nickname,email,ip,message,bucket) SELECT ?,?,?,?,?,? " +
			"WHERE (SELECT COUNT(*) FROM messages WHERE bucket=? AND created>?) < 3 " +
			"AND NOT EXISTS(SELECT 1 FROM messages WHERE bucket=? AND created>? AND message=?)",
		).bind(now, nickname, email, mask(ip), message, bucket, bucket, now - 600, bucket, now - 600, message).run();
		return result.meta.changes ? reply(201) : reply(429);
	},
	async scheduled(_, env) {
		const now = Math.floor(Date.now() / 1000);
		await env.DB.prepare("UPDATE messages SET bucket='' WHERE created<? AND bucket<>''").bind(now - 600).run();
		await env.DB.prepare("UPDATE messages SET ip='',email='' WHERE created<? AND (ip<>'' OR email<>'')").bind(now - 30 * 86400).run();
	},
};
