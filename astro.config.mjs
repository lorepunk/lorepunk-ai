// @ts-check
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { existsSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import cloudflare from "@astrojs/cloudflare";

// The films on /sabi/why-not-just-type/: the size of each stored file, in bytes,
// read here when the site is built. The Worker needs it to answer byte-range
// requests (src/pages/sabi/why-not-just-type/[film].mp4.ts), and only the files
// listed here can be asked for.
const filmDir = fileURLToPath(new URL("./public/sabi/why-not-just-type/files/", import.meta.url));
const filmBytes = Object.fromEntries(
	(existsSync(filmDir) ? readdirSync(filmDir) : [])
		.filter((name) => name.endsWith(".mp4"))
		.map((name) => [name, statSync(filmDir + name).size]),
);

// https://astro.build/config
export default defineConfig({
	site: "https://lorepunk.ai",
	trailingSlash: "ignore",
	// By-link-only pages stay out of the sitemap: the observatory, and the films under /sabi/.
	integrations: [mdx(), sitemap({ filter: (page) => !page.includes('/observatory/') && !page.includes('/sabi/') })],
	adapter: cloudflare({
		platformProxy: {
			enabled: true,
		},
	}),
	vite: {
		define: {
			__SABI_FILM_BYTES__: JSON.stringify(filmBytes),
		},
	},
});
