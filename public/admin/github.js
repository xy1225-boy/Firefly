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
		throw new Error(
			messages[response.status] ||
				`GitHub 请求失败（HTTP ${response.status}）。`,
		);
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

	async uploadPhotos(files, report) {
		const ref = await this.repo(images, `/git/ref/heads/${imageBranch}`);
		const parent = ref.object.sha;
		const commit = await this.repo(images, `/git/commits/${parent}`);
		const baseTree = commit.tree.sha;
		const tree = await this.repo(images, `/git/trees/${baseTree}?recursive=1`);
		if (tree.truncated) throw new Error("图床索引过大，暂时无法安全写入。");
		const existing = new Set(tree.tree.map(({ path }) => path));
		const entries = [];
		for (const [index, file] of files.entries()) {
			report(`正在处理第 ${index + 1}/${files.length} 张照片…`);
			if (existing.has(file.path)) continue;
			const { sha } = await this.repo(images, "/git/blobs", {
				method: "POST",
				body: { content: base64(file.bytes), encoding: "base64" },
			});
			entries.push({ path: file.path, sha, mode: "100644", type: "blob" });
			existing.add(file.path);
		}
		if (entries.length === 0) return;
		const newTree = await this.repo(images, "/git/trees", {
			method: "POST",
			body: { base_tree: baseTree, tree: entries },
		});
		const next = await this.repo(images, "/git/commits", {
			method: "POST",
			body: {
				message: "content: upload album photos",
				tree: newTree.sha,
				parents: [parent],
			},
		});
		await this.repo(images, `/git/refs/heads/${imageBranch}`, {
			method: "PATCH",
			body: { sha: next.sha, force: false },
		});
	}
}
