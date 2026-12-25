import settings from "./studio.json";
import type { ProfileConfig } from "../types/profileConfig";

export const profileConfig: ProfileConfig = {
	name: settings.home.name,
	avatar: settings.home.avatar,
	bio: settings.home.bio,
	links: settings.home.links,
};
