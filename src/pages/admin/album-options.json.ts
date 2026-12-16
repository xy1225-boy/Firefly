import type { APIRoute } from "astro";
import { hangzhouAlbum } from "@/config/gallery/hangzhou";
import { galleryConfig } from "@/config/galleryConfig";

export const prerender = true;

export const GET: APIRoute = () => {
	const available = galleryConfig.albums.flatMap(
		({ id, name, password, requiresLocalAuth }) =>
			password || requiresLocalAuth ? [] : [{ id, name }],
	);
	const reserved = [
		hangzhouAlbum.id,
		...galleryConfig.albums.map(({ id }) => id),
	];
	return new Response(JSON.stringify({ available, reserved }), {
		headers: { "Content-Type": "application/json; charset=utf-8" },
	});
};
