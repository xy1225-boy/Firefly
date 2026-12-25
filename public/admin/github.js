export const owner = "xy1225-boy";
export const blog = "Firefly";
export const images = "firefly-imgbed";
export const blogBranch = "master";
export const imageBranch = "main";
export const imageHost = `https://cdn.jsdelivr.net/gh/${owner}/${images}@${imageBranch}`;
const apiOrigin = "https://api.github.com";
const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

export function base64(bytes) {
	const parts = [];
	for (let offset = 0; offset < bytes.length; offset += 8192) {
		parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
	}
	return btoa(parts.join(""));
}

function decodeText(value) {
	return new TextDecoder().decode(
		Uint8Array.from(atob(value), (char) => char.charCodeAt(0)),
	);
}

export class GitHub {
	#token;
	#pending = new AbortController();

	constructor(token) {
		this.#token = token;
	}

	close() {
		this.#pending.abort();
		this.#token = "";
	}

	async request(path, { method = "GET", body, allowMissing = false } = {}) {
		if (!this.#token) throw new Error("请重新连接 GitHub。");
		const response = await fetch(apiOrigin + path, {
			method,
			headers: {
				Accept: "application/vnd.github+json",
				Authorization: `Bearer ${this.#token}`,
				"Content-Type": "application/json",
				"X-GitHub-Api-Version": "2022-11-28",
			},
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.any([
				this.#pending.signal,
				AbortSignal.timeout(60_000),
			]),
			credentials: "omit",
			cache: "no-store",
			redirect: "error",
		});
		if (response.status === 404 && allowMissing) return null;
		if (response.ok) return response.json();
		const messages = {
			401: "令牌无效或已过期，请退出后重新连接。",
			403: "GitHub 拒绝了请求。请确认令牌已授权两个仓库的 Contents 读写权限，或稍后重试。",
			404: "找不到仓库或文件。请确认已授权对应仓库。",
			409: "仓库在操作期间发生变化，或文件名已存在。请刷新列表再试。",
			422: "GitHub 未接受此次更新。请检查文件名是否已存在，或刷新后重试。",
			429: "GitHub 暂时限制了请求次数，请稍后重试。",
		};
		const error = new Error(
			messages[response.status] ||
				`GitHub 请求失败（HTTP ${response.status}）。`,
		);
		error.status = response.status;
		if (response.status === 429 || response.status === 403) {
			const headers = response.headers;
			const retry = headers.get("retry-after");
			const limit = headers.get("x-ratelimit-remaining") === "0";
			const detail = await response.json().catch(() => ({}));
			if (
				response.status === 429 ||
				retry ||
				limit ||
				/rate limit|abuse detection/i.test(detail.message || "")
			) {
				const reset =
					Number(headers.get("x-ratelimit-reset")) * 1000 - Date.now();
				error.wait = Math.max(
					1000,
					Number(retry) * 1000 || (!limit || reset <= 0 ? 60000 : 0),
					limit ? reset + 1000 : 0,
				);
			}
		}
		throw error;
	}

	repo(repository, path, options) {
		return this.request(`/repos/${owner}/${repository}${path}`, options);
	}

	async contents(path, allowMissing = false) {
		const result = await this.repo(
			blog,
			`/contents/${encodePath(path)}?ref=${blogBranch}`,
			{ allowMissing },
		);
		if (result === null || Array.isArray(result)) return result;
		if (result.encoding !== "base64")
			throw new Error("此文件太大，暂时无法在网页编辑。");
		return { sha: result.sha, text: decodeText(result.content) };
	}

	async save(path, text, message, sha) {
		return this.repo(blog, `/contents/${encodePath(path)}`, {
			method: "PUT",
			body: {
				branch: blogBranch,
				message,
				content: base64(new TextEncoder().encode(text)),
				...(sha ? { sha } : {}),
			},
		});
	}

	async uploadPhotos(files, report, queue) {
		const send = (path, options) => {
			const request = () => this.repo(images, path, options);
			return queue ? queue.request(request, options?.method) : request();
		};
		const ref = await send(`/git/ref/heads/${imageBranch}`);
		const parent = ref.object.sha;
		let index = queue?.index;
		if (!index || index.parent !== parent) {
			const commit = await send(`/git/commits/${parent}`);
			const tree = await send(`/git/trees/${commit.tree.sha}?recursive=1`);
			if (tree.truncated) throw new Error("图床索引过大，暂时无法安全写入。");
			index = {
				parent,
				baseTree: commit.tree.sha,
				existing: new Set(tree.tree.map(({ path }) => path)),
			};
			if (queue) queue.index = index;
		}
		const { baseTree, existing } = index;
		const entries = [];
		const pending = new Set();
		for (const [index, file] of files.entries()) {
			if (queue) report(`正在上传文件 ${index + 1} / ${files.length}…`, index);
			else report(`正在上传文件 ${index + 1} / ${files.length}…`);
			if (existing.has(file.path) || pending.has(file.path)) continue;
			const { sha } = await send("/git/blobs", {
				method: "POST",
				body: { content: base64(file.bytes), encoding: "base64" },
			});
			entries.push({ path: file.path, sha, mode: "100644", type: "blob" });
			pending.add(file.path);
			queue?.sent(file.bytes.byteLength);
		}
		if (entries.length === 0) return;
		if (queue) report("正在保存本批文件…", files.length);
		const newTree = await send("/git/trees", {
			method: "POST",
			body: { base_tree: baseTree, tree: entries },
		});
		if (queue) report("正在提交本批文件…", files.length + 1);
		const next = await send("/git/commits", {
			method: "POST",
			body: {
				message: "content: upload blog media",
				tree: newTree.sha,
				parents: [parent],
			},
		});
		if (queue) report("正在确认本批上传…", files.length + 2);
		await send(`/git/refs/heads/${imageBranch}`, {
			method: "PATCH",
			body: { sha: next.sha, force: false },
		});
		for (const path of pending) existing.add(path);
		if (queue)
			queue.index = { parent: next.sha, baseTree: newTree.sha, existing };
	}
}
