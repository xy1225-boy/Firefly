// Shared with the local binding step. Never send a GitHub token to a Worker.
export async function studioKey(token, service) {
	if (!token.startsWith("github_pat_") || !["traffic", "guestbook"].includes(service))
		throw new Error("请使用已绑定的后台令牌登录。");
	const encode = (value) => new TextEncoder().encode(value);
	const key = await crypto.subtle.importKey(
		"raw", encode(token), "HKDF", false, ["deriveBits"],
	);
	const bits = await crypto.subtle.deriveBits({
		name: "HKDF",
		hash: "SHA-256",
		salt: encode("admin.xusun.eu.cc/studio/v1"),
		info: encode(service),
	}, key, 256);
	return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
}
