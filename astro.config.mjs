// @ts-check
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";

import cloudflare from "@astrojs/cloudflare";

// https://astro.build/config
export default defineConfig({
	site: "https://lorepunk.ai",
	trailingSlash: "ignore",
	integrations: [mdx(), sitemap({ filter: (page) => !page.includes('/observatory/') })],
	adapter: cloudflare({
		platformProxy: {
			enabled: true,
		},
	}),
});
