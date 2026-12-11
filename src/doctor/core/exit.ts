export const DOCTOR_CONTRACT_VERSION = "1.0";
export const DOCTOR_VERSION = "1.0.0";

export const DoctorExit = {
	healthy: 0,
	findings: 1,
	partial: 2,
	rolledBack: 3,
	refused: 4,
	concurrencyLost: 5,
	onlineRequired: 6,
	usage: 64,
	noInput: 66,
	cannotCreate: 73,
	ioError: 74,
} as const;
export type DoctorExitCode = (typeof DoctorExit)[keyof typeof DoctorExit];
