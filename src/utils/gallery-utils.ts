import fs from "node:fs";
import path from "node:path";
import { hangzhouAlbum } from "@/config/gallery/hangzhou";
import webAlbumData from "@/config/gallery/web-albums.json";
import { galleryConfig } from "@/config/galleryConfig";
import I18nKey from "@/i18n/i18nKey";
import { i18n } from "@/i18n/translation";
import {
	buildPrivateHangzhouPreview,
	hasPrivateHangzhouAlbum,
} from "@/server/hangzhou-access";
import type { GalleryAlbum, GalleryMedia } from "@/types/galleryConfig";
import { url } from "@/utils/url-utils";

function withBase(assetPath: string): string {
	if (!assetPath) return "";
	if (/^(https?:)?\/\//i.test(assetPath) || /^(data|blob):/i.test(assetPath)) {
		return assetPath;
	}
	const normalizedPath = assetPath.startsWith("/")
		? assetPath
		: `/${assetPath}`;
	const base = import.meta.env.BASE_URL || "/";
	if (base !== "/" && normalizedPath.startsWith(base)) {
		return normalizedPath;
	}
	return url(normalizedPath);
}

/**
 * 扫描相册目录中的所有图片文件
 */
function scanAlbumPhotos(albumId: string): string[] {
	const dir = path.join(process.cwd(), "public", "gallery", albumId);
	if (!fs.existsSync(dir)) return [];
	const files = fs
		.readdirSync(dir)
		.filter((f) => /\.(jpe?g|png|webp|avif|gif)$/i.test(f))
		.sort();
	// 将 cover.* 排到第一位
	const coverIdx = files.findIndex((f) => /^cover\./i.test(f));
	if (coverIdx > 0) {
		const [coverFile] = files.splice(coverIdx, 1);
		files.unshift(coverFile);
	}
	const localPhotos = files.map((f) => withBase(`/gallery/${albumId}/${f}`));

	// 读取 urls.txt 中的远程图片 URL
	const urlsFile = path.join(dir, "urls.txt");
	let remotePhotos: string[] = [];
	if (fs.existsSync(urlsFile)) {
		remotePhotos = fs
			.readFileSync(urlsFile, "utf-8")
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith("#"));
	}

	return [...localPhotos, ...remotePhotos];
}

const webAlbums: (GalleryAlbum & { managed?: boolean })[] = webAlbumData;

export function getGalleryAlbums(): GalleryAlbum[] {
	const albums = galleryConfig.albums.map((album) => {
		if (album.password || album.requiresLocalAuth) return album;
		const additions = webAlbums.find(({ id }) => id === album.id);
		// Older entries only appended photos. Editors now save the full ordered list.
		if (additions?.managed) return additions;
		if (!additions?.media?.length) return album;
		const existing =
			album.media ?? scanAlbumPhotos(album.id).map((photo) => ({ photo }));
		return { ...album, media: [...existing, ...additions.media] };
	});
	const usedIds = new Set([...albums.map(({ id }) => id), hangzhouAlbum.id]);
	albums.push(...webAlbums.filter(({ id }) => !usedIds.has(id)));

	if (
		(import.meta.env.DEV || buildPrivateHangzhouPreview) &&
		hasPrivateHangzhouAlbum()
	) {
		return [hangzhouAlbum, ...albums];
	}
	return albums;
}

export function getAlbumMedia(album: GalleryAlbum): {
	items: GalleryMedia[];
	cover: string;
	countLabel: string;
} {
	const items: GalleryMedia[] =
		album.media ?? scanAlbumPhotos(album.id).map((photo) => ({ photo }));
	const photos = items.flatMap(({ photo }) => (photo ? [photo] : []));
	const videoCount = items.filter(({ video }) => video).length;
	const photoLabel = `${photos.length} ${i18n(I18nKey.galleryPhotos)}`;
	const videoLabel = `${videoCount} ${i18n(I18nKey.galleryVideos)}`;
	const countLabel = [
		photos.length || !videoCount ? photoLabel : "",
		videoCount ? videoLabel : "",
	]
		.filter(Boolean)
		.join(" · ");
	const cover =
		album.cover ||
		photos.find((photo) => /\/cover\./i.test(photo)) ||
		photos[0] ||
		items[0]?.thumbnail?.src ||
		"";

	return { items, cover: withBase(cover), countLabel };
}
