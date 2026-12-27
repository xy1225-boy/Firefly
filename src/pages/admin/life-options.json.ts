import type { APIRoute } from "astro";
import life from "@/config/life.json";
import settings from "@/config/studio.json";
import { getSortedPostsList } from "@/utils/content-utils";
import { getPostUrlBySlug } from "@/utils/url-utils";
export const prerender = true;
export const GET: APIRoute = async () =>
	Response.json({
		enabled: life.enabled,
		tracks: settings.music.playlist.map(({ name, artist, url }) => ({
			name,
			artist,
			url,
		})),
		posts: (await getSortedPostsList())
			.filter((p) => !p.data.draft)
			.map((p) => ({ title: p.data.title, url: getPostUrlBySlug(p.id) })),
	});
