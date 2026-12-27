import life from "./life.json";
export const lifePages = [
	["map", "足迹地图", "material-symbols:map"],
	["wishes", "愿望清单", "material-symbols:star"],
	["moments", "说说动态", "material-symbols:chat"],
	["stories", "照片故事", "material-symbols:photo-camera"],
	["songs", "人生歌单", "material-symbols:music-note"],
	["wander", "随便逛逛", "material-symbols:shuffle"],
] as const;
export const visiblePages = lifePages.filter(([key]) => life.enabled[key]);
