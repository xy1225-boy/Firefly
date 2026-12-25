import { blobAsset, upload } from "./media.js";
import { blog, blogBranch, owner } from "./github.js";
import { renderPreview } from "./writing.js";

const $ = (s) => document.querySelector(s);
const control = (root, name) => root.querySelector('[name="' + name + '"]');
const path = "src/config/studio.json";
const aboutPath = "src/content/spec/about.md";
const dirty = new Set();
export const hasChanges = () => dirty.size > 0;
const home = $("#home-form"),
	music = $("#music-form"),
	calendar = $("#calendar-form"),
	about = $("#about-form");

function fill(root, data) {
	for (const input of root.querySelectorAll("[name]")) {
		const value = data[input.name];
		if (value === undefined) continue;
		if (input.type === "checkbox") input.checked = value;
		else input.value = Array.isArray(value) ? value.join("\n") : value;
	}
}
function values(root) {
	const data = {};
	for (const input of root.querySelectorAll("[name]")) {
		data[input.name] =
			input.type === "checkbox"
				? input.checked
				: input.type === "number"
					? input.valueAsNumber
					: input.value.trim();
	}
	return data;
}
function safe(value) {
	if (!value) return "";
	if (/^\/(?!\/)[^\\]*$/u.test(value)) return value;
	if (/^https:\/\/[^\s\\]+$/iu.test(value)) {
		try {
			const url = new URL(value);
			if (!url.username && !url.password) return value;
		} catch {}
	}
	throw new Error("资源地址须为 HTTPS 链接或以 / 开头的站内路径。");
}
function asset(value) {
	if (value === "assets/images/avatar-xiaoyang.jpg")
		return (
			"https://raw.githubusercontent.com/" +
			owner +
			"/" +
			blog +
			"/" +
			blogBranch +
			"/src/" +
			value
		);
	return safe(value);
}
function preview(img, value) {
	img.removeAttribute("src");
	try {
		if (value) img.src = asset(value);
	} catch {}
	img.hidden = !img.hasAttribute("src");
}
function input(label, value, type = "text") {
	const wrapper = document.createElement("label");
	wrapper.textContent = label;
	const element = document.createElement("input");
	element.required = true;
	element.type = type;
	element.value = value;
	wrapper.append(element);
	return wrapper;
}

export async function initStudio(github, { run, status, committed }) {
	const [file, page] = await Promise.all([
		github.contents(path),
		github.contents(aboutPath),
	]);
	let data = JSON.parse(file.text),
		sha = file.sha,
		aboutSha = page.sha;
	const save = (section, read) => {
		const form = $("#" + section + "-form");
		form.oninput = () => dirty.add(section);
		form.onsubmit = (e) => {
			e.preventDefault();
			run(async () => {
				const next = { ...data, [section]: read() };
				status("正在保存到 GitHub…");
				const result = await github.save(
					path,
					JSON.stringify(next, null, "\t") + "\n",
					"content: update " + section,
					sha,
				);
				sha = result.content.sha;
				data = next;
				dirty.delete(section);
				committed("已提交，等待网站构建。", result);
			});
		};
	};
	function picker(button, target, audio = false) {
		button.onclick = () => {
			const file = document.createElement("input");
			file.type = "file";
			file.accept = audio
				? ".mp3,.m4a,.ogg"
				: "image/jpeg,image/png,image/webp,image/avif";
			file.onchange = () => {
				const selected = file.files[0];
				if (!selected) return;
				run(async () => {
					if (audio) target.value = await blobAsset(github, selected, status);
					else
						target.value = (
							await upload(github, [selected], "studio", "photo", false, status)
						)[0].photo;
					target.dispatchEvent(new Event("input", { bubbles: true }));
					status("已上传到公开仓库，请保存当前页面。");
				});
			};
			file.click();
		};
	}
	fill(home, data.home);
	for (const block of home.querySelectorAll("[data-picture]")) {
		const field = control(home, block.dataset.picture);
		const refresh = () =>
			preview(block.querySelector("img"), field.value.trim());
		field.oninput = refresh;
		refresh();
		picker(block.querySelector("button"), field);
	}
	$("#social").replaceChildren(
		...data.home.links.map((link) => input(link.name, link.url)),
	);
	save("home", () => {
		const value = values(home);
		for (const key of [
			"name",
			"navbar",
			"title",
			"headline",
			"avatar",
			"mobile",
			"desktop",
			"subtitles",
		])
			if (!value[key]) throw new Error("请补全主页必填信息。");
		for (const key of ["avatar", "mobile", "desktop"]) asset(value[key]);
		value.subtitles = value.subtitles
			.split("\n")
			.map((t) => t.trim())
			.filter(Boolean);
		value.links = data.home.links.map((link, i) => {
			const url = $("#social").querySelectorAll("input")[i].value.trim();
			if (!url || (!/^mailto:[^\s?]+@[^\s?]+$/i.test(url) && !safe(url)))
				throw new Error("链接不能为空。");
			return { ...link, url };
		});
		return { ...data.home, ...value };
	});

	const songs = $("#songs");
	function numberSongs() {
		$("#song-count").textContent = songs.children.length + " 首";
		[...songs.children].forEach(
			(row, i) =>
				(row.querySelector("summary small").textContent = String(
					i + 1,
				).padStart(2, "0")),
		);
	}
	function addSong(song) {
		const row = $("#song-template").content.firstElementChild.cloneNode(true);
		fill(row, song);
		const player = row.querySelector("audio");
		const refresh = () => {
			const track = values(row);
			row.querySelector("summary span").textContent =
				(track.name || "未命名歌曲") + " · " + (track.artist || "未知歌手");
			preview(row.querySelector("img"), track.cover);
			if (player.getAttribute("src") !== track.url) {
				player.removeAttribute("src");
				try {
					if (track.url) player.src = safe(track.url);
				} catch {}
			}
		};
		row.oninput = refresh;
		row.ontoggle = () => {
			if (!row.open) player.pause();
		};
		row.querySelector("[data-remove]").onclick = () => {
			if (!confirm("将这首歌从播放列表移除？保存后生效。")) return;
			player.pause();
			row.remove();
			numberSongs();
			dirty.add("music");
		};
		row.querySelector("[data-up]").onclick = () => {
			if (row.previousElementSibling) {
				songs.insertBefore(row, row.previousElementSibling);
				numberSongs();
				dirty.add("music");
			}
		};
		row.querySelector("[data-down]").onclick = () => {
			if (row.nextElementSibling) {
				songs.insertBefore(row.nextElementSibling, row);
				numberSongs();
				dirty.add("music");
			}
		};
		picker(row.querySelector("[data-audio]"), control(row, "url"), true);
		picker(row.querySelector("[data-art]"), control(row, "cover"));
		row.addEventListener("invalid", () => (row.open = true), true);
		songs.append(row);
		refresh();
		return row;
	}
	songs.replaceChildren();
	fill(music, { ...data.music, volume: Math.round(data.music.volume * 100) });
	data.music.playlist.forEach(addSong);
	numberSongs();
	$("#add-song").onclick = () => {
		const row = addSong({});
		songs.prepend(row);
		row.open = true;
		numberSongs();
		dirty.add("music");
		control(row, "name").focus();
	};
	save("music", () => {
		const playlist = [...songs.children].map((row) => {
			const t = values(row);
			if (!t.name || !t.artist || !t.url)
				throw new Error("曲名、歌手和音频地址不能为空。");
			safe(t.url);
			safe(t.cover);
			safe(t.lrc);
			return t;
		});
		if (!playlist.length)
			throw new Error("请至少保留一首歌，或关闭两个播放器入口。");
		const prefs = values(music.querySelector(".settings"));
		return { ...data.music, ...prefs, volume: prefs.volume / 100, playlist };
	});

	const days = $("#days"),
		year = $("#year");
	const years = new Map();
	function entries(y) {
		if (!years.has(y)) years.set(y, []);
		return years.get(y);
	}
	for (const day of data.calendar.holidays)
		entries(Number(day.date.slice(0, 4))).push({ ...day });
	fill(calendar, data.calendar);
	const now = new Date();
	let current = now.getFullYear();
	if (!years.has(current) && years.has(current + 1)) current++;
	function redraw() {
		year.value = current;
		days.replaceChildren();
		const rows = entries(current);
		if (!rows.length)
			days.textContent = "该年暂无日期，可以添加节日或沿用上一年的名称。";
		for (const day of rows) {
			const row = document.createElement("div");
			row.className = "day";
			const name = input("名称", day.name),
				date = input("日期", day.date, "date");
			name.lastChild.maxLength = 40;
			date.lastChild.min = current + "-01-01";
			date.lastChild.max = current + "-12-31";
			name.lastChild.oninput = (e) => (day.name = e.target.value);
			date.lastChild.oninput = (e) => (day.date = e.target.value);
			const remove = document.createElement("button");
			remove.type = "button";
			remove.textContent = "移除";
			remove.onclick = () => {
				rows.splice(rows.indexOf(day), 1);
				dirty.add("calendar");
				redraw();
			};
			row.append(name, date, remove);
			days.append(row);
		}
	}
	function switchYear(y) {
		if (!Number.isInteger(y) || y < 2000 || y > 2200) {
			year.value = current;
			return;
		}
		current = y;
		redraw();
	}
	year.onchange = () => switchYear(year.valueAsNumber);
	year.oninput = (e) => e.stopPropagation();
	$("#previous-year").onclick = () => switchYear(current - 1);
	$("#next-year").onclick = () => switchYear(current + 1);
	$("#add-day").onclick = () => {
		entries(current).push({ name: "", date: "" });
		dirty.add("calendar");
		redraw();
		days.lastChild.querySelector("input").focus();
	};
	$("#copy-days").onclick = () => {
		const rows = entries(current);
		const missing = entries(current - 1).filter(
			(d) => d.name.trim() && !rows.some((row) => row.name === d.name),
		);
		if (!missing.length) return status("上年没有可补充的节日名称。");
		rows.push(...missing.map((d) => ({ name: d.name, date: "" })));
		dirty.add("calendar");
		redraw();
		status("已补充节日名称，请逐项确认日期。");
	};
	redraw();
	save("calendar", () => {
		const holidays = [];
		for (const [y, rows] of years) {
			for (const day of rows) {
				if (
					!day.name.trim() ||
					!day.date.startsWith(y + "-") ||
					rows.some((d) => d !== day && d.date === day.date)
				) {
					throw new Error("请检查 " + y + " 年的名称、日期及重复日期。");
				}
				holidays.push({ name: day.name.trim(), date: day.date });
			}
		}
		holidays.sort((a, b) => a.date.localeCompare(b.date));
		return { enabled: control(calendar, "enabled").checked, holidays };
	});

	const text = about.querySelector("textarea");
	text.value = page.text;
	const refreshAbout = () =>
		renderPreview(about.querySelector("article"), "关于我", text.value);
	text.oninput = () => {
		dirty.add("about");
		refreshAbout();
	};
	refreshAbout();
	about.onsubmit = (e) => {
		e.preventDefault();
		run(async () => {
			if (!text.value.trim()) throw new Error("请填写关于我正文。");
			const source = text.value.trimEnd() + "\n";
			status("正在保存关于我…");
			const result = await github.save(
				aboutPath,
				source,
				"content: update about",
				aboutSha,
			);
			aboutSha = result.content.sha;
			dirty.delete("about");
			committed("关于我已提交，等待网站构建。", result, "about.md", source);
		});
	};
}
