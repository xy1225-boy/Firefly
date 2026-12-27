const $ = (s) => document.querySelector(s);
export function initMessages(github) {
	const tools = $("#message-tools");
	const status = $("#message-status"), list = $("#message-list");
	const filter = tools.querySelector("select"), more = $("#message-more");
	let next = null, busy = false;
	const controller = new AbortController();
	function lock() {
		controller.abort();
		list.replaceChildren();
		more.hidden = true;
		status.textContent = "";
	}
	async function request(action) {
		const query = new URLSearchParams({ view: filter.value });
		if (next) query.set("before", next);
		const response = await github.studioRequest("guestbook", {
			method: action ? "POST" : "GET",
			headers: { "Content-Type": "application/json" },
			body: action ? JSON.stringify(action) : undefined,
			signal: controller.signal,
		}, query);
		if (response.status === 401) {
			throw new Error("当前令牌未绑定留言管理，请使用已绑定的后台令牌登录。");
		}
		if (!response.ok) throw new Error("留言服务暂时不可用。");
		return response.json();
	}
	function card(item) {
		const box = document.createElement("div");
		box.className = "card";
		const name = document.createElement("strong");
		name.textContent = item.nickname;
		const info = document.createElement("small");
		info.textContent = [new Date(item.created * 1000).toLocaleString("zh-CN"),
			item.email || "邮箱已清除", "IP " + (item.ip || "已清除")].join(" · ");
		const text = document.createElement("p");
		text.textContent = item.message;
		const row = document.createElement("div");
		row.className = "row";
		const pending = filter.value === "pending";
		const action = document.createElement("button");
		action.className = "primary";
		action.textContent = pending ? "通过并公开" : "撤回到待审核";
		action.onclick = () => load(false, { id: item.id, action: pending ? "approve" : "hide" });
		const remove = document.createElement("button");
		remove.textContent = "删除";
		remove.onclick = () => {
			if (confirm("永久删除这条留言及其联系信息？")) load(false, { id: item.id, action: "delete" });
		};
		row.append(action, remove);
		box.append(name, info, text, row);
		return box;
	}
	async function load(append = false, action) {
		if (busy || controller.signal.aborted) return;
		busy = true;
		if (!append) {
			next = null;
			list.replaceChildren();
			more.hidden = true;
		}
		status.textContent = "处理中…";
		const controls = $("#messages").querySelectorAll("button, input, select");
		for (const c of controls) c.disabled = true;
		try {
			if (action) await request(action);
			const page = await request();
			if (controller.signal.aborted) return;
			for (const item of page.items) list.append(card(item));
			next = page.next;
			more.hidden = !next;
			status.textContent = list.childElementCount ? "" : "暂无留言。";
		} catch (error) {
			if (!controller.signal.aborted) status.textContent = error.message;
		} finally {
			busy = false;
			for (const c of controls) c.disabled = false;
		}
	}
	$("#message-refresh").onclick = filter.onchange = () => load();
	more.onclick = () => load(true);
	load();
	return lock;
}
