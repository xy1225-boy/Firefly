import type { GalleryAlbum } from "@/types/galleryConfig";

const imageBaseUrl =
	"https://cdn.jsdelivr.net/gh/xy1225-boy/firefly-imgbed@main/img/hangzhou-autumn";
const excludedPhotoNumbers = new Set([89]);

export const hangzhouAutumnAlbum: GalleryAlbum = {
	id: "hangzhou-autumn",
	name: "杭州秋景",
	description: "杭州秋日随拍，把路上的风景慢慢收进相册。",
	date: "2026-11-27",
	location: "杭州",
	tags: ["旅行", "杭州", "秋景"],
	cover: `${imageBaseUrl}/001.webp`,
	media: Array.from({ length: 149 }, (_, index) => index + 1)
		.filter((number) => !excludedPhotoNumbers.has(number))
		.map((number) => ({
			photo: `${imageBaseUrl}/${String(number).padStart(3, "0")}.webp`,
		})),
};
