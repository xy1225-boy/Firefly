import { imageHost } from "./github.js?v=read1";
import { prepare } from "./media.js?v=read1";

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MB = 1024 * 1024;
const stopped = Symbol("stopped");
const key = (item) => JSON.stringify([item.photo, item.video]);

function duration(ms) {
	const seconds = Math.max(1, Math.ceil(ms / 1000));
	return seconds < 60
		? seconds + " 秒"
		: Math.floor(seconds / 60) + " 分 " + (seconds % 60) + " 秒";
}

// Store only committed public media references, never the user's File objects or credentials.
function slot(id) {
	return "firefly:gallery:v1:" + (id || "@new");
}
function saved(id) {
	try {
		const record = JSON.parse(localStorage.getItem(slot(id)));
		const valid = (url) =>
			typeof url === "string" &&
			url.startsWith(imageHost + "/img/web/gallery/");
		if (!Array.isArray(record?.items)) return [];
		return record.items.filter(
			(i) =>
				i &&
				((valid(i.photo) && !i.video && !i.thumbnail) ||
					(valid(i.video) &&
						!i.photo &&
						valid(i.thumbnail?.src) &&
						Number.isInteger(i.thumbnail.width) &&
						Number.isInteger(i.thumbnail.height))),
		);
	} catch {
		return [];
	}
}
function forget(id) {
	try {
		localStorage.removeItem(slot(id));
	} catch {}
	$("#recovery").hidden = true;
}
export function showRecovery(id, media, apply) {
	$("#transfer").hidden = true;
	$("#retry-queue").onclick = null;
	const known = new Set(media.map(key));
	const recoverable = saved(id).filter((i) => !known.has(key(i)));
	const panel = $("#recovery");
	panel.hidden = !recoverable.length;
	$("#recovery-label").textContent =
		"发现 " + recoverable.length + " 项已上传但尚未发布的内容";
	$("#recover").onclick = () => {
		apply(recoverable);
		panel.hidden = true;
	};
	$("#forget").onclick = () => {
		if (confirm("只清除此相册的本地恢复记录？图床文件不会删除。")) forget(id);
	};
}
export function clearRecovery(id) {
	forget(id);
	$("#transfer").hidden = true;
	$("#retry-queue").onclick = null;
}

function createTransfer(total, prefix) {
	const $ = (selector) =>
		document.querySelector("#" + prefix + selector.slice(1));
	const pause = $("#pause"),
		stop = $("#stop");
	const start = performance.now();
	let pausedAt = null,
		pausedTime = 0,
		cancelled = false,
		bytes = 0,
		done = 0,
		skipped = 0,
		failed = 0;
	let nextWrite = 0,
		detail = "",
		partial = 0;
	const elapsed = () =>
		Math.max(1, (pausedAt ?? performance.now()) - start - pausedTime);
	function paint() {
		const time = elapsed();
		const progress = done + partial;
		const percent =
			done === total ? 100 : Math.min(99, Math.floor((progress * 100) / total));
		$("#transfer-bar").value = percent;
		$("#percent").textContent = percent + "%";
		$("#file-count").textContent =
			"已完成 " +
			done +
			" / " +
			total +
			" · 重复 " +
			skipped +
			" · 失败 " +
			failed;
		const speed = (bytes * 1000) / time / MB;
		$("#speed").textContent =
			"平均 " +
			(speed > 0 && speed < 0.01 ? "< 0.01" : speed.toFixed(2)) +
			" MB/s";
		$("#eta").textContent =
			done === total
				? "用时 " + duration(time)
				: progress
					? "预计还需 " + duration((time * (total - progress)) / progress)
					: "正在估算剩余时间";
		$("#transfer-detail").textContent = cancelled
			? "正在停止…"
			: pausedAt !== null
				? "已暂停，正在进行的请求会先完成。"
				: detail;
	}
	function report(text) {
		detail = text;
		paint();
	}
	pause.hidden = stop.hidden = false;
	pause.textContent = "暂停";
	pause.onclick = () => {
		if (pausedAt === null) {
			pausedAt = performance.now();
			pause.textContent = "继续";
		} else {
			pausedTime += performance.now() - pausedAt;
			pausedAt = null;
			pause.textContent = "暂停";
		}
		paint();
	};
	stop.onclick = () => {
		if (confirm("停止剩余上传？已经完成的批次会保留，未完成的部分可以重试。")) {
			cancelled = true;
			paint();
		}
	};
	$("#transfer").hidden = false;
	$("#queue-title").textContent = "正在分批上传";
	$("#retry-queue").hidden = true;
	$("#failed-list").hidden = true;
	$("#failed-list ul").replaceChildren();
	report("准备文件…");
	async function checkpoint(until = 0, label = "") {
		while (!cancelled && (pausedAt !== null || Date.now() < until)) {
			if (label)
				report(label + " · " + duration(until - Date.now()) + " 后继续");
			await sleep(Math.min(250, Math.max(50, until - Date.now())));
		}
		if (cancelled) throw stopped;
	}
	return {
		checkpoint,
		report,
		sent(size) {
			bytes += size;
			paint();
		},
		advance(count) {
			partial = count;
			paint();
		},
		complete(count, duplicates) {
			partial = 0;
			done += count;
			skipped += duplicates;
			paint();
		},
		fail(file, error) {
			failed++;
			const li = document.createElement("li");
			li.textContent = file.name + " · " + error.message;
			$("#failed-list ul").append(li);
			$("#failed-list").hidden = false;
			paint();
		},
		async request(send, method) {
			for (let attempt = 0; ; attempt++) {
				await checkpoint(method ? nextWrite : 0);
				if (method) nextWrite = Date.now() + 1000;
				try {
					return await send();
				} catch (error) {
					if (cancelled) throw stopped;
					const transient =
						error instanceof TypeError ||
						error.name === "TimeoutError" ||
						error.status === 408 ||
						error.status >= 500;
					if (attempt >= 3 || (!transient && !error.wait)) throw error;
					const delay = error.wait
						? Math.max(error.wait, attempt ? 60000 * 2 ** attempt : 0)
						: 2000 * 2 ** attempt;
					await checkpoint(
						Date.now() + delay,
						(error.wait ? "GitHub 暂时限流" : "连接异常") +
							"，重试 " +
							(attempt + 1) +
							"/3",
					);
					report("正在重试请求…");
				}
			}
		},
		get cancelled() {
			return cancelled;
		},
		finish(reason) {
			pause.hidden = stop.hidden = true;
			pause.onclick = stop.onclick = null;
			$("#queue-title").textContent = reason ? "上传未完成" : "上传完成";
			if (pausedAt !== null) pausedTime += performance.now() - pausedAt;
			partial = 0;
			cancelled = false;
			pausedAt = null;
			report(reason || "已写入公开图床。");
			$("#eta").textContent = "用时 " + duration(elapsed());
		},
	};
}

// A batch is recoverable only after the image repository's branch update succeeds.
export async function transfer({
	github,
	files,
	original,
	id,
	media = [],
	apply,
	folder = "gallery",
}) {
	const post = folder === "posts";
	const job = createTransfer(files.length, post ? "post-" : "");
	const known = new Set(media.map(key));
	const journal = post ? null : new Map(saved(id).map((i) => [key(i), i]));
	const failed = [];
	let offset = 0,
		reason = "",
		storageOK = true;
	try {
		while (offset < files.length) {
			const records = [],
				blobs = [],
				bad = [];
			let size = 0,
				end = offset;
			const paths = new Set();
			let lookup;
			while (end < files.length && end - offset < 12 && size < 32 * MB) {
				await job.checkpoint();
				const file = files[end];
				job.report("正在处理第 " + (end + 1) + " 项 · " + file.name);
				try {
					const { items, batch } = await prepare(
						[file],
						folder,
						post ? "photo" : "normal",
						original,
						() => {},
					);
					records.push(items[0]);
					for (const blob of batch) {
						if (paths.has(blob.path)) continue;
						paths.add(blob.path);
						size += blob.bytes.byteLength;
						blobs.push(blob);
					}
					// Overlap read-only repository lookup with the next image's encoding.
					if (!lookup && end + 1 < files.length && size < 32 * MB) {
						lookup = github.imageIndex(job).then(
							(index) => ({ index }),
							(error) => ({ error }),
						);
					}
				} catch (error) {
					bad.push({ file, error });
				}
				end++;
			}
			const result = await lookup;
			if (result?.error) throw result.error;
			await job.checkpoint();
			if (blobs.length)
				await github.uploadPhotos(
					blobs,
					(text, processed) => {
						job.advance((records.length * processed) / (blobs.length + 3));
						job.report("第 " + (offset + 1) + "–" + end + " 项 · " + text);
					},
					job,
					result?.index,
				);
			const fresh = [];
			for (const item of records) {
				const k = key(item);
				if (!post && known.has(k)) continue;
				fresh.push(item);
				known.add(k);
				journal?.set(k, item);
			}
			if (fresh.length) apply(fresh);
			if (fresh.length && journal) {
				try {
					localStorage.setItem(
						slot(id),
						JSON.stringify({ items: [...journal.values()] }),
					);
				} catch {
					storageOK = false;
				}
			}
			for (const { file, error } of bad) {
				failed.push(file);
				job.fail(file, error);
			}
			job.complete(records.length, records.length - fresh.length);
			offset = end;
			blobs.length = 0;
		}
		if (failed.length) reason = "部分文件无法处理，请查看失败列表。";
		if (job.cancelled) reason = "已停止上传。";
	} catch (error) {
		reason =
			error === stopped ? "已停止上传。" : error.message || "网络请求失败。";
	}
	const remaining = failed.concat(files.slice(offset));
	job.finish(reason);
	return { remaining, reason, storageOK };
}
