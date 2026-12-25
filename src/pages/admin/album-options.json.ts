import type { APIRoute } from "astro";
import { hangzhouAlbum } from "@/config/gallery/hangzhou";
import { galleryConfig } from "@/config/galleryConfig";
import { getAlbumMedia } from "@/utils/gallery-utils";

export const prerender = true;

export const GET: APIRoute = () => {
	const available = galleryConfig.albums
		.filter((album) => !album.password && !album.requiresLocalAuth)
		.map((album) => ({
			...album,
			media: getAlbumMedia(album).items,
		}));
	const reserved = [
		hangzhouAlbum.id,
		...galleryConfig.albums.map(({ id }) => id),
	];
	return new Response(JSON.stringify({ available, reserved }), {
		headers: { "Content-Type": "application/json; charset=utf-8" },
	});
};
