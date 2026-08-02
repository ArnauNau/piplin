import type { Config } from './types';

export const MAX_LATENCY = 20;

/** The settings without what is left at 0. The initial memory cannot be set yet. */
interface SavedConfig {
	alu: number;
	mul: number;
	mem: number;
	exToEx: boolean;
	memToEx: boolean;
	predictor: Config['branchPredictor'];
	firstGuess: Config['predictorInitial'];
	transparency: boolean;
	registers: Record<string, number>; // only those that don't start at 0
}

function saveConfig(config: Config): SavedConfig {
	return {
		...config.latencies,
		...config.forwarding,
		predictor: config.branchPredictor,
		firstGuess: config.predictorInitial,
		transparency: config.regFileTransparency,
		registers: Object.fromEntries(
			Object.entries(config.initialRegisters).filter(([, value]) => value !== 0)
		)
	};
}

export function sameConfig(a: Config, b: Config): boolean {
	return JSON.stringify(saveConfig(a)) === JSON.stringify(saveConfig(b));
}
