import type { APIRoute } from "astro";
import { build } from "esbuild";

export const prerender = true;

// Keep the token-bearing editor independent of third-party script hosts.
export const GET: APIRoute = async () => {
	const result = await build({
		stdin: {
			contents:
				'export { marked } from "marked"; export { parseDocument } from "yaml";',
			resolveDir: process.cwd(),
		},
		platform: "browser",
		bundle: true,
		format: "esm",
		minify: true,
		write: false,
	});
	return new Response(result.outputFiles[0].text, {
		headers: { "Content-Type": "text/javascript; charset=utf-8" },
	});
};
