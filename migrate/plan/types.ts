/** The plan is data: every change is stated before anything is written. */

export type Action =
	| {
			readonly kind: "rewrite";
			readonly path: string;
			readonly before: string;
			readonly after: string;
	  }
	| {
			readonly kind: "hooks";
			readonly path: string;
			readonly before: string;
			readonly after: string;
	  }
	| {
			readonly kind: "write";
			readonly path: string;
			readonly content: string;
	  }
	| {
			readonly kind: "move";
			readonly path: string;
	  };

export type Flag = {
	readonly path: string;
	readonly detail: string;
};

export type Plan = {
	readonly actions: readonly Action[];
	readonly flags: readonly Flag[];
};

export type ApplyResult = {
	readonly applied: readonly string[];
	readonly skipped: readonly string[];
	readonly created: readonly string[];
	readonly rollback: readonly {
		readonly original: string;
		readonly backup: string;
	}[];
};
