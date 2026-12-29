const login = document.querySelector("#login");
const notice = document.querySelector("#startup");
const submit = login.querySelector("button");
let editor;

function prepare() {
	// Fetch the largest dependency in parallel with the editor's module graph.
	editor ??= Promise.all([import("./workspace.js?v=read2"), import("./editor-lib.js")])
		.then(([app]) => app)
		.catch(() => {
			editor = undefined;
			return null;
		});
	return editor;
}

if (window.self !== window.top || !window.isSecureContext || location.protocol === "file:") {
	notice.textContent = "请在独立标签页通过 HTTPS 或 localhost 打开后台。";
} else {
	login.addEventListener("focusin", prepare, { once: true });
	login.onsubmit = async (event) => {
		event.preventDefault();
		if (submit.disabled) return;
		submit.disabled = true;
		notice.textContent = "正在加载编辑器…";
		notice.hidden = false;
		try {
			const app = await prepare();
			if (!app) {
				notice.textContent = "编辑器加载失败，请检查网络并刷新页面后重试。";
				return;
			}
			notice.hidden = true;
			await app.connect();
		} finally {
			submit.disabled = false;
		}
	};
	notice.hidden = true;
	login.hidden = false;
}
