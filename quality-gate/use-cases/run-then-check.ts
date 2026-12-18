import { exitWith, planStepExit, type ExitPlan } from "../policy/exit-status.ts";
import { readStepOutcome } from "../policy/step/step-result-view.ts";
import type { StepOutcome } from "../policy/step/step-result.ts";

export function runThenCheck(input: {
	readonly run: () => Promise<StepOutcome>;
	readonly check: () => Promise<StepOutcome>;
	readonly runLabel: string;
	readonly checkLabel?: string;
	readonly exit?: (plan: ExitPlan) => void;
}) {
	const exit = input.exit ?? exitWith;

	return {
		async execute() {
			const first = await input.run();

			if (readStepOutcome(first).kind !== "passed") {
				exit(planStepExit(first, input.runLabel));

				return;
			}

			const second = await input.check();

			if (readStepOutcome(second).kind !== "passed") {
				exit(planStepExit(second, input.checkLabel));
			}
		},
	};
}
