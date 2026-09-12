import { type Config, type RegisterFile, defaultConfig } from './types';
import { normalizeRegister } from './registers';

export const MAX_LATENCY = 20;

export const MIN_VALUE = -(2 ** 31);
export const MAX_VALUE = 2 ** 32 - 1;

/** Any 32 bits, read with or without sign. */
function isRegisterValue(value: unknown): value is number {
	return Number.isInteger(value) && Number(value) >= MIN_VALUE && Number(value) <= MAX_VALUE;
}

/** The settings in a form that can be stored or sent. */
export interface SavedConfig {
	alu: number;
	mul: number;
	mem: number;
	exToEx: boolean;
	memToEx: boolean;
	predictor: Config['branchPredictor'];
	firstGuess: Config['predictorInitial'];
	transparency: boolean;
	registers: Record<string, number>;
}

export function saveConfig(config: Config): SavedConfig {
	return {
		...config.latencies,
		...config.forwarding,
		predictor: config.branchPredictor,
		firstGuess: config.predictorInitial,
		transparency: config.regFileTransparency,
		registers: config.initialRegisters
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

	const registers: RegisterFile = {};
	if (typeof s.registers === 'object' && s.registers !== null) {
		for (const [name, value] of Object.entries(s.registers)) {
			const reg = normalizeRegister(name);
			if (reg && reg !== '$0' && isRegisterValue(value)) registers[reg] = value;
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
