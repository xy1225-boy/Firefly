import { imageHost } from "./github.js?v=read1";

/** Keep a real file control under the user's tap, including on mobile WebViews. */
export function bindPicker(
	button,
	action,
	{ accept = "image/*", multiple = false } = {},
) {
	const wrap = document.createElement("div");
	wrap.className = "file-picker";
	const input = document.createElement("input");
	input.type = "file";
	input.accept = accept;
	input.multiple = multiple;
	input.setAttribute(
		"aria-label",
		button.getAttribute("aria-label") || button.textContent.trim(),
	);
	button.tabIndex = -1;
	button.setAttribute("aria-hidden", "true");
	button.replaceWith(wrap);
	wrap.append(button, input);
	onSelection(input, action);
}

export function onSelection(input, action) {
	input.oninput = (event) => event.stopPropagation();
	input.onchange = (event) => {
		event.stopPropagation();
		const files = Array.from(input.files);
		input.value = "";
		if (files.length) action(files);
	};
}

const MB = 1024 * 1024;
const photoTypes = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/avif": "avif",
	"image/webp": "webp",
};
const isVideo = (file) => file.type === "video/mp4";
const webp = (canvas) =>
	new Promise((resolve, reject) =>
		canvas.toBlob(
			(blob) => {
				if (blob?.type === "image/webp") resolve(blob);
				else reject(new Error("浏览器无法生成 WebP，请更新浏览器。"));
			},
			"image/webp",
			0.84,
		),
	);

function canvasFor(source, width, height, max) {
	const scale = Math.min(1, max / Math.max(width, height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
	return canvas;
}

async function videoFrame(file) {
	const video = document.createElement("video");
	const src = URL.createObjectURL(file);
	video.muted = true;
	video.playsInline = true;
	video.preload = "auto";
	try {
		await new Promise((resolve, reject) => {
			const fail = () =>
				reject(
					new Error("无法读取视频，请使用浏览器可以播放的 MP4（建议 H.264）。"),
				);
			const timer = setTimeout(fail, 20000);
			video.onerror = () => {
				clearTimeout(timer);
				fail();
			};
			video.onloadeddata = () => {
				clearTimeout(timer);
				resolve();
			};
			video.src = src;
		});
		if (!video.videoWidth) throw new Error("视频没有画面。");
		return canvasFor(video, video.videoWidth, video.videoHeight, 720);
	} finally {
		video.removeAttribute("src");
		video.load();
		URL.revokeObjectURL(src);
	}
}

export async function prepare(files, folder, mode, original, report) {
	// Multi-select uploads enter the queue before decoding. Only a live photo
	// needs two source files at the same time.
	if (mode !== "live" && files.length !== 1)
		throw new Error("此处只能选择一个文件，请使用多选图片入口。");
	const photos = files.filter((f) => Object.hasOwn(photoTypes, f.type));
	const videos = files.filter(isVideo);
	if (
		photos.length + videos.length !== files.length ||
		(mode === "photo" && videos.length)
	)
		throw new Error("请选择 JPG、PNG、WebP、AVIF 图片或相册支持的 MP4 视频。");
	if (mode === "live" && (photos.length !== 1 || videos.length !== 1))
		throw new Error("实况照片需要一张照片和一段 MP4，请同时选中这两个文件。");
	const batch = [];
	async function add(blob, ext) {
		if (blob.size > 18 * MB)
			throw new Error("上传文件超过 18 MB，请压缩后重试。");
		const bytes = new Uint8Array(await blob.arrayBuffer());
		const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
		const key = Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join(
			"",
		);
		const path = "img/web/" + folder + "/" + key + "." + ext;
		batch.push({ path, bytes });
		return imageHost + "/" + path;
	}
	const items = [];
	for (const file of files) {
		report("正在处理 " + (items.length + 1) + " / " + files.length + " …");
		if (isVideo(file)) {
			const frame = await videoFrame(file);
			const video = await add(file, "mp4");
			if (mode === "live") {
				items.push({ video });
				continue;
			}
			const thumbnail = {
				src: await add(await webp(frame), "webp"),
				width: frame.width,
				height: frame.height,
			};
			items.push({ video, thumbnail });
		} else {
			if (file.size > 30 * MB) throw new Error("待处理的照片不能超过 30 MB。");
			const bitmap = await createImageBitmap(file);
			try {
				const photo = original
					? await add(file, photoTypes[file.type])
					: await add(
							await webp(canvasFor(bitmap, bitmap.width, bitmap.height, 2560)),
							"webp",
						);
				items.push({ photo });
			} finally {
				bitmap.close();
			}
		}
	}
	if (mode === "live")
		return {
			batch,
			items: [
				{
					photo: items.find((i) => i.photo).photo,
					video: items.find((i) => i.video).video,
				},
			],
		};
	return { items, batch };
}

export async function upload(github, files, folder, mode, original, report) {
	const { batch, items } = await prepare(files, folder, mode, original, report);
	await github.uploadPhotos(batch, report);
	return items;
}

export async function blobAsset(github, file, report) {
	const ext = file.name.split(".").pop().toLowerCase();
	if (!["mp3", "ogg", "m4a"].includes(ext) || file.size > 18 * MB || !file.size)
		throw new Error("请选择不超过 18 MB 的 MP3、OGG、M4A 音频。");
	const bytes = new Uint8Array(await file.arrayBuffer());
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
	const key = Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("");
	const path = "audio/" + key + "." + ext;
	await github.uploadPhotos([{ path, bytes }], report);
	return imageHost + "/" + path;
}
