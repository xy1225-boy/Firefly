import type { GalleryAlbum } from "@/types/galleryConfig";

const imageBaseUrl =
	"https://cdn.jsdelivr.net/gh/xy1225-boy/firefly-imgbed@main/img/hangzhou-autumn";

export const hangzhouAutumnAlbum: GalleryAlbum = {
	id: "hangzhou-autumn",
	name: "杭州秋景",
	description: "杭州秋日随拍，把路上的风景慢慢收进相册。",
	date: "2026-11-27",
	location: "杭州",
	tags: ["旅行", "杭州", "秋景"],
	cover: `${imageBaseUrl}/001.webp`,
	media: Array.from({ length: 149 }, (_, index) => ({
		photo: `${imageBaseUrl}/${String(index + 1).padStart(3, "0")}.webp`,
	})),
};
