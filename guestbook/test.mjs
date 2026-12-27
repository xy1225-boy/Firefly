import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
db.exec(readFileSync(new URL("./capsules.sql",import.meta.url),"utf8"));
const env = {
	STUDIO_KEY:randomBytes(32).toString("hex"),
	GUESTBOOK_KEY: randomBytes(32).toString("hex"),
	DB: {
		prepare(sql) {
			const q = db.prepare(sql);
			return { bind: (...args) => ({
				run: () => ({ meta: q.run(...args) }),
				all: () => ({ results: q.all(...args) }),
			}) };
		},
	},
};
const site = "https://blog.xusun.eu.cc";
function call(path, data, auth = false, origin = site) {
	const body = JSON.stringify(data);
	const headers = {
		Origin: origin,
		"CF-Connecting-IP": "192.0.2.25",
		"Content-Type": "application/json",
		"Content-Length": String(Buffer.byteLength(body || "")),
	};
	if (auth) headers.Authorization = "Bearer " + (auth==="studio"?env.STUDIO_KEY:env.GUESTBOOK_KEY);
	return worker.fetch(new Request("https://guestbook.xusun.eu.cc" + path, {
		method: body ? "POST" : "GET", headers, body,
	}), env);
}
const manage = (data) => call("/manage", data, true, "https://admin.xusun.eu.cc");
const submit = (patch) => call("/messages", { nickname: "访客", email: "a@example.org", message: "你好", ...patch });
const list = async () => (await (await call("/messages")).json()).items;
for (const bad of [{nickname:" "}, {email:""}, {email:"bad"}, {message:" "}, {message:"a".repeat(1001)}])
	assert.equal((await submit(bad)).status, 400);
assert.equal((await call("/manage")).status, 401);
assert.equal((await call("/messages", undefined, false, "https://example.org")).status, 403);
assert.equal((await submit({visible:1})).status, 201);
assert.equal((await submit()).status, 429);
assert.deepEqual(await list(), []);
const pending = (await (await manage()).json()).items[0];
assert.equal(pending.ip, "192.0.2.*");
assert.equal(pending.email, "a@example.org");
const id = pending.id;
await manage({id, action:"approve"});
assert.deepEqual(Object.keys((await list())[0]).sort(), ["created","id","message","nickname"]);
await manage({id, action:"hide"});
assert.deepEqual(await list(), []);
for (const message of ["2", "3"]) assert.equal((await submit({message})).status, 201);
assert.equal((await submit({message:"4"})).status, 429);
db.exec("UPDATE messages SET created=1");
await worker.scheduled(null,env);
assert.equal(db.prepare("SELECT count(*) AS n FROM messages WHERE email<>'' OR ip<>'' OR bucket<>''").get().n,0);
await manage({id, action:"delete"});
assert.equal(db.prepare("SELECT count(*) AS n FROM messages").get().n,2);
const capsule=(data)=>call("/manage?capsules=1",data,"studio");
assert.equal((await call("/manage?capsules=1",undefined,true)).status,401);
assert.equal((await capsule({title:"信",letter:"秘密",opens:"2000-01-01"})).status,400);
assert.equal((await capsule({title:"信",letter:"秘密",opens:"2099-01-01"})).status,201);
assert.equal((await (await capsule()).json()).items[0].letter,null);
db.exec("UPDATE capsules SET opens='2000-01-01'");
assert.equal((await (await capsule()).json()).items[0].letter,"秘密");
await capsule({id:1,action:"delete"});
assert.equal((await (await capsule()).json()).items.length,0);
console.log("PASS capsule access, seal, unlock and deletion");
console.log("PASS validation, moderation, private fields, rate limits, cleanup and deletion");
