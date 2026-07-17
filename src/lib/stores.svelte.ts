import { type Config, type SimulationResult, defaultConfig } from './types';
import { parseProgram } from './parser';
import { simulatePipeline } from './simulator/pipeline';
import { DEFAULT_CODE, EXAMPLES } from './examples';

// Reactive state using Svelte 5 runes
export function createAppState() {
	let code = $state(DEFAULT_CODE);
	let config = $state<Config>(defaultConfig());
	let result = $state<SimulationResult | null>(null);
	let parseErrors = $state<Array<{ line: number; message: string }>>([]);
	let instructions = $state<import('./types').Instruction[]>([]);

	//run simulation when code or config changes
	const simulate = () => {
		const parsed = parseProgram(code);
		parseErrors = parsed.errors;
		instructions = parsed.instructions;

		if (parsed.errors.length === 0 && parsed.instructions.length > 0) {
			result = simulatePipeline(parsed.instructions, parsed.labels, config);
		} else {
			result = null;
		}
	};

	//run initial simulation
	simulate();

	return {
		get code() {
			return code;
		},
		set code(v: string) {
			code = v;
			simulate();
		},

		get config() {
			return config;
		},
		set config(v: Config) {
			config = v;
			simulate();
		},

		get result() {
			return result;
		},
		get parseErrors() {
			return parseErrors;
		},
		get instructions() {
			return instructions;
		},

		updateConfig(updates: Partial<Config>) {
			config = { ...config, ...updates };
			simulate();
		},

		updateLatency(key: keyof Config['latencies'], value: number) {
			config = {
				...config,
				latencies: { ...config.latencies, [key]: value }
			};
			simulate();
		},

		setRegister(reg: string, value: number) {
			const newRegs = { ...config.initialRegisters };
			newRegs[reg] = value;
			config = { ...config, initialRegisters: newRegs };
			simulate();
		},

		loadExample(id: string) {
			const example = EXAMPLES.find((example) => example.id === id);
			if (example) {
				code = example.code;
				simulate();
			}
		}
	};
}

// Create singleton instance
let appState: ReturnType<typeof createAppState> | null = null;

export function getAppState() {
	if (!appState) {
		appState = createAppState();
	}
	return appState;
}
