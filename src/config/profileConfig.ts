import type { ProfileConfig } from "../types/profileConfig";
import settings from "./studio.json";

export const profileConfig: ProfileConfig = {
	name: settings.home.name,
	avatar: settings.home.avatar,
	bio: settings.home.bio,
	links: settings.home.links,
};
