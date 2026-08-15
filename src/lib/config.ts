import { type Config, type RegisterFile, createDefaultRegisters, defaultConfig } from './types';

export const MAX_LATENCY = 20;

/** The settings in a form that can be stored or sent. The initial memory cannot be set yet. */
export interface SavedConfig {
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

export function saveConfig(config: Config): SavedConfig {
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

/** Reads settings that may come from a link or an old version. Anything invalid gets its default. */
export function loadConfig(saved: unknown): Config {
	const config = defaultConfig();
	if (typeof saved !== 'object' || saved === null) return config;
	const s = saved as Record<string, unknown>;

	const latency = (value: unknown, fallback: number) =>
		Number.isInteger(value) && Number(value) >= 1 && Number(value) <= MAX_LATENCY
			? Number(value)
			: fallback;
	const flag = (value: unknown, fallback: boolean) =>
		typeof value === 'boolean' ? value : fallback;

	const registers: RegisterFile = createDefaultRegisters();
	if (typeof s.registers === 'object' && s.registers !== null) {
		for (const [name, value] of Object.entries(s.registers)) {
			if (name !== '$0' && Object.hasOwn(registers, name) && Number.isSafeInteger(value)) {
				registers[name] = value;
			}
		}
	}

	return {
		...config,
		latencies: {
			alu: latency(s.alu, config.latencies.alu),
			mul: latency(s.mul, config.latencies.mul),
			mem: latency(s.mem, config.latencies.mem)
		},
		forwarding: {
			exToEx: flag(s.exToEx, config.forwarding.exToEx),
			memToEx: flag(s.memToEx, config.forwarding.memToEx)
		},
		branchPredictor:
			s.predictor === '1bit' || s.predictor === '2bit' ? s.predictor : config.branchPredictor,
		predictorInitial: s.firstGuess === 'taken' ? 'taken' : config.predictorInitial,
		regFileTransparency: flag(s.transparency, config.regFileTransparency),
		initialRegisters: registers
	};
}

export function sameConfig(a: Config, b: Config): boolean {
	return JSON.stringify(saveConfig(a)) === JSON.stringify(saveConfig(b));
}
