import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import worker from "./worker.js";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
const env = {
	REPORT_KEY: randomBytes(32).toString("hex"),
	DB: {
		prepare(sql, args = []) {
			const stmt = db.prepare(sql);
			return {
				bind: (...params) => this.prepare(sql, params),
				run: () => stmt.run(...args),
				all: () => ({ results: stmt.all(...args) }),
			};
		},
		batch: (items) => items.map((i) => i.all()),
	},
};
const blog = "https://blog.xusun.eu.cc";
const host = "https://stats.xusun.eu.cc";
const admin = "https://admin.xusun.eu.cc";
const report = (key = env.REPORT_KEY, origin = admin) =>
	worker.fetch(
		new Request(host + "/report", {
			headers: { Origin: origin, Authorization: "Bearer " + key },
		}),
		env,
	);
async function post(
	id = randomUUID(),
	ip = "192.0.2.34",
	extra = {},
	path = "/posts/test/",
) {
	const body = JSON.stringify({ id, path });
	const req = new Request(host + "/visit", {
		method: "POST",
		headers: {
			Origin: blog,
			"Content-Length": String(Buffer.byteLength(body)),
			"CF-Connecting-IP": ip,
			"User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0",
			...extra,
		},
		body,
	});
	req.cf = { country: "JP", city: "Tokyo" };
	return (await worker.fetch(req, env)).status;
}
assert.equal((await report("bad")).status, 401);
assert.equal((await report("a".repeat(64))).status, 401);
assert.equal((await report(undefined, "https://example.com")).status, 403);
assert.equal((await (await report()).json()).total, 0);
const actual = Date.now;
let now = Date.parse("2026-12-26T15:59:59Z");
Date.now = () => now;
try {
	const id = randomUUID();
	assert.equal(await post(id), 204);
	assert.equal(await post(id), 204);
	assert.equal(
		await post(undefined, undefined, { Origin: "https://example.com" }),
		403,
	);
	assert.equal(await post(undefined, undefined, {}, "/admin/"), 400);
	assert.equal(await post(undefined, undefined, {}, "/?q=123"), 400);
	await post(undefined, undefined, { DNT: "1" });
	await post(undefined, undefined, { "User-Agent": "Googlebot" });
	now += 2000;
	await post(undefined, "2001:db8::1");
	const data = await (await report()).json();
	assert.equal(data.total, 2);
	assert.equal(data.today, 1);
	assert.equal(data.series.length, 30);
	assert.deepEqual(
		data.series.slice(-2).map((d) => d.pv),
		[1, 1],
	);
	assert.equal(data.recent[0].ip, "2001:db8::/32");
	assert.equal(data.recent[1].ip, "192.0.2.*");
	assert.equal(data.recent[1].location, "JP · Tokyo");
	assert(data.countries.some((r) => r.code==="JP" && r.views>0));
	assert.equal(data.recent[1].client, "Windows · Chrome");
	now += 8 * 86400000;
	await worker.scheduled({ scheduledTime: now }, env);
	assert.equal(db.prepare("select count(*) n from visits").get().n, 0);
	const after = await (await report()).json();
	assert.equal(after.total, 2);
	assert.equal(after.today, 0);
} finally {
	Date.now = actual;
	db.close();
}

const events = {},
	hits = [],
	opt = {},
	location = { origin: blog, pathname: "/" };
let disabled = "0";
const client = readFileSync(
	new URL("../src/utils/traffic.ts", import.meta.url),
	"utf8",
).replace("export {};", "");
runInNewContext(client, {
	location,
	navigator: {},
	crypto: { randomUUID },
	document: {
		visibilityState: "visible",
		getElementById: () => opt,
		addEventListener: (name, fn) => (events[name] = fn),
	},
	localStorage: { getItem: () => disabled, setItem: (_, v) => (disabled = v) },
	fetch: async (_, req) => hits.push(JSON.parse(req.body).path),
});
events["astro:page-load"]();
location.pathname = "/gallery/";
events["swup:contentReplaced"]();
events["swup:page:view"]();
opt.onclick();
location.pathname = "/dramas/";
events["visibilitychange"]();
assert.deepEqual(hits, ["/", "/gallery/"]);
console.log(
	"PASS: access control, deduplication, time zone, IP masking, retention, navigation and opt-out",
);
