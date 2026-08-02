import type { Config, Instruction, ParseError, SimulationResult } from './types';
import { defaultConfig } from './types';
import { parseProgram } from './parser';
import { simulatePipeline } from './simulator/pipeline';
import { buildGrid, type GridModel } from './grid';
import { DEFAULT_CODE } from './examples';

/** Everything on screen that follows from one valid program. Always replaced as a whole. */
export interface Simulation {
	instructions: Instruction[];
	registerNames: Map<string, string>;
	result: SimulationResult;
	grid: GridModel;
}

function createAppState() {
	let code = $state(DEFAULT_CODE);
	// Raw state: these are replaced, never changed in place. Making thousands of cells
	// deeply reactive is what used to freeze the page.
	let config = $state.raw<Config>(defaultConfig());
	let errors = $state.raw<ParseError[]>([]);
	let simulation = $state.raw<Simulation | null>(null);

	// Cycles before the last changed setting, to show what the change did
	let cyclesBefore = $state.raw<number | null>(null);
	let lastSetting: string | null = null;

	let programsOpened = $state(0);

	let simulatedProgram = '';
	let simulatedConfig: Config | null = null;

	function simulate() {
		const parsed = parseProgram(code);
		errors = parsed.errors;

		// The last valid grid stays on screen while a line is half written
		if (parsed.errors.length > 0) return;

		const { instructions, labels, registerNames } = parsed;
		if (instructions.length === 0) {
			simulation = null;
			simulatedProgram = '';
			return;
		}

		// Comments and blank lines move the instructions but don't change what they do
		const program = JSON.stringify(instructions.map((instr) => ({ ...instr, line: 0 })));
		if (simulation && program === simulatedProgram && config === simulatedConfig) {
			simulation = { ...simulation, instructions, registerNames };
			return;
		}
		simulatedProgram = program;
		simulatedConfig = config;

		const result = simulatePipeline(instructions, labels, config);
		simulation = { instructions, registerNames, result, grid: buildGrid(instructions, result) };
	}

	function forgetComparison() {
		cyclesBefore = null;
		lastSetting = null;
	}

	simulate();

	return {
		get code() {
			return code;
		},
		set code(value: string) {
			if (value === code) return;
			code = value;
			forgetComparison();
			simulate();
		},

		get config() {
			return config;
		},
		get errors() {
			return errors;
		},
		get simulation() {
			return simulation;
		},
		get cyclesBefore() {
			return cyclesBefore;
		},
		/** Goes up whenever a whole program replaces another. */
		get programsOpened() {
			return programsOpened;
		},
		/** Changes one setting. Several changes in a row to the same one count as one. */
		updateConfig(setting: string, updates: Partial<Config>) {
			if (setting !== lastSetting) {
				lastSetting = setting;
				cyclesBefore = simulation?.result.totalCycles ?? null;
			}
			config = { ...config, ...updates };
			simulate();
		},

		resetConfig() {
			this.updateConfig('reset', defaultConfig());
		},

		loadExample(exampleCode: string) {
			if (exampleCode === code) return;
			programsOpened++;
			this.code = exampleCode;
		}
	};
}

const appState = createAppState();

export function getAppState() {
	return appState;
}
