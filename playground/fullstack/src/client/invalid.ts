// Invalid client-side google.script.run call (should be caught by the client preset).
declare const google: {
	script: {
		run: {
			save: (payload: unknown) => void;
		};
	};
};

export function sendBadPayload() {
	google.script.run.save({ createdAt: new Date(), onDone: () => {} });
}
