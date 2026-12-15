import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, posix } from "node:path";
import { pipeline } from "node:stream/promises";

export const hangzhouAlbumPath = "/gallery/hangzhou";
export const buildPrivateHangzhouPreview: boolean =
	process.env.FIREFLY_BUILD_HANGZHOU_PREVIEW === "1";
const privateRoot = join(process.cwd(), "..", ".private-gallery", "hangzhou");
const passwordFile = join(privateRoot, "password.sha256");
const mediaPattern =
	/^media\/(?:(photos|thumbnails)\/(\d{3}b?\.webp)|videos\/(\d{3}b?\.mp4))$/;

export function hasPrivateHangzhouAlbum(): boolean {
	return existsSync(passwordFile) && existsSync(join(privateRoot, "media"));
}

function isAuthorized(authorization: string | undefined): boolean {
	if (!authorization || !/^Basic [A-Za-z0-9+/]+={0,2}$/i.test(authorization)) {
		return false;
	}
	const credentials = Buffer.from(authorization.slice(6), "base64").toString(
		"utf8",
	);
	if (!credentials.startsWith("hangzhou:")) return false;
	try {
		const expected = readFileSync(passwordFile, "utf8").trim();
		if (!/^[\da-f]{64}$/.test(expected)) return false;
		const received = createHash("sha256").update(credentials.slice(9)).digest();
		return timingSafeEqual(received, Buffer.from(expected, "hex"));
	} catch {
		return false;
	}
}

function end(response: ServerResponse, status: number): void {
	response.statusCode = status;
	response.end();
}

function byteRange(header: string, size: number): [number, number] | undefined {
	const match = /^bytes=(\d*)-(\d*)$/.exec(header);
	if (!match || size === 0) return;
	const [, first, last] = match;
	if (first === "") {
		const length = Number(last);
		if (!Number.isSafeInteger(length) || length < 1) return;
		return [Math.max(0, size - length), size - 1];
	}
	const start = Number(first);
	const finish = last === "" ? size - 1 : Math.min(size - 1, Number(last));
	if (!Number.isSafeInteger(start) || start >= size || finish < start) return;
	return [start, finish];
}

async function serveMedia(
	request: IncomingMessage,
	response: ServerResponse,
	relativePath: string,
): Promise<void> {
	const file = join(privateRoot, relativePath);
	const info = await stat(file).catch(() => undefined);
	if (!info?.isFile()) return end(response, 404);

	const range = request.headers.range;
	const bounds = range ? byteRange(range, info.size) : [0, info.size - 1];
	if (!bounds) {
		response.setHeader("Content-Range", `bytes */${info.size}`);
		return end(response, 416);
	}

	const [start, finish] = bounds;
	response.statusCode = range ? 206 : 200;
	response.setHeader(
		"Content-Type",
		file.endsWith(".mp4") ? "video/mp4" : "image/webp",
	);
	response.setHeader("Content-Length", finish - start + 1);
	response.setHeader("Accept-Ranges", "bytes");
	if (range) {
		response.setHeader(
			"Content-Range",
			`bytes ${start}-${finish}/${info.size}`,
		);
	}
	if (request.method === "HEAD" || info.size === 0) {
		response.end();
		return;
	}

	await pipeline(
		createReadStream(file, { start, end: finish }),
		response,
	).catch(() => {
		if (!response.destroyed) response.destroy();
	});
}

export function protectHangzhouAlbum(
	request: IncomingMessage,
	response: ServerResponse,
	next: () => void,
): void {
	let pathname: string;
	try {
		const rawPath = (request.url ?? "").split(/[?#]/, 1)[0];
		pathname = posix
			.normalize(decodeURIComponent(rawPath).replaceAll("\\", "/"))
			.toLowerCase();
	} catch {
		end(response, 400);
		return;
	}

	// Also block access through Vite's source URLs.
	if (/(?:^|\/)\.private-gallery(?:\/|$)/.test(pathname)) {
		end(response, 404);
		return;
	}
	if (
		pathname !== hangzhouAlbumPath &&
		!pathname.startsWith(`${hangzhouAlbumPath}/`)
	) {
		next();
		return;
	}

	response.setHeader("Cache-Control", "private, no-store");
	response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
	response.setHeader("Vary", "Authorization");
	response.setHeader("X-Content-Type-Options", "nosniff");
	response.setHeader("X-Frame-Options", "DENY");
	const isLocal = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
		request.socket.remoteAddress ?? "",
	);
	const isLocalHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(
		request.headers.host ?? "",
	);
	if (!isLocal || !isLocalHost || !hasPrivateHangzhouAlbum()) {
		end(response, 404);
		return;
	}

	if (!isAuthorized(request.headers.authorization)) {
		response.setHeader("WWW-Authenticate", 'Basic realm="Hangzhou album"');
		end(response, 401);
		return;
	}
	if (request.method !== "GET" && request.method !== "HEAD") {
		response.setHeader("Allow", "GET, HEAD");
		end(response, 405);
		return;
	}

	const relativePath = pathname.slice(hangzhouAlbumPath.length + 1);
	if (relativePath === "" || relativePath === "index.html") {
		next();
		return;
	}
	if (!mediaPattern.test(relativePath)) {
		end(response, 404);
		return;
	}
	void serveMedia(request, response, relativePath);
}
