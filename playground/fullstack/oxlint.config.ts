import { clientRules, recommendedRules } from "@ciderjs/gasalarm/oxlint";
import { defineConfig } from "oxlint";

export default defineConfig({
	overrides: [
		{
			files: ["src/server/**/*.{ts,js}", "src/shared/**/*.{ts,js}"],
			jsPlugins: ["@ciderjs/gasalarm"],
			rules: recommendedRules,
		},
		{
			files: ["src/client/**/*.{ts,js}"],
			jsPlugins: ["@ciderjs/gasalarm"],
			rules: clientRules,
		},
	],
});
