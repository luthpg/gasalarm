import { defineConfig } from "oxlint";

export default defineConfig({
	overrides: [
		{
			files: ["src/server/**/*.{ts,js}"],
			jsPlugins: ["@ciderjs/gasalarm"],
			rules: {
				"gasalarm/no-unsupported-globals": "error",
				"gasalarm/no-node-builtins": "error",
				"gasalarm/no-private-fields": "error",
				"gasalarm/no-static-class-fields": "error",
				"gasalarm/no-async-trigger": "error",
				"gasalarm/no-api-in-loop": "warn",
			},
		},
	],
});
