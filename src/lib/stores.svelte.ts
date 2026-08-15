import type { Config, Instruction, ParseError, SimulationResult } from './types';
import { defaultConfig } from './types';
import { parseProgram } from './parser';
import { simulatePipeline } from './simulator/pipeline';
import { buildGrid, type GridModel } from './grid';
import { DEFAULT_CODE, isExample } from './examples';
import { sameConfig } from './config';
import { storage } from './storage';
import type { Program } from './share';

const SAVE_DELAY = 250;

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

	let previous = $state.raw<Program | null>(null);
	let sharedNotice = $state(false);
	let programsOpened = $state(0);

	// Called when the program or its settings change, so that an old link leaves the address
	let onEdit: (() => void) | null = null;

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

	let saveTimer: ReturnType<typeof setTimeout> | undefined;

	function save() {
		clearTimeout(saveTimer);
		saveTimer = undefined;
		storage.saveProgram({ code, config });
	}

	function edited() {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(save, SAVE_DELAY);
		onEdit?.();
	}

	function forgetComparison() {
		cyclesBefore = null;
		lastSetting = null;
	}

	/** Keeps the user's own program when something else is about to take its place. */
	function keepPrevious(): boolean {
		if (code.trim() === '' || isExample(code)) return false;
		previous = { code, config };
		storage.savePrevious(previous);
		return true;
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
			edited();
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
		/** The user's own program from before an example or a link, if it isn't on screen. */
		get previous() {
			return previous?.code === code ? null : previous;
		},
		/** Goes up whenever a whole program replaces another. */
		get programsOpened() {
			return programsOpened;
		},
		get sharedNotice() {
			return sharedNotice;
		},

		/** Changes one setting. Several changes in a row to the same one count as one. */
		updateConfig(setting: string, updates: Partial<Config>) {
			if (setting !== lastSetting) {
				lastSetting = setting;
				cyclesBefore = simulation?.result.totalCycles ?? null;
			}
			config = { ...config, ...updates };
			simulate();
			edited();
		},

		resetConfig() {
			this.updateConfig('reset', defaultConfig());
		},

		loadExample(exampleCode: string) {
			if (exampleCode === code) return;
			keepPrevious();
			sharedNotice = false;
			programsOpened++;
			this.code = exampleCode;
		},

		restorePrevious() {
			if (!previous) return;
			const restored = previous;
			keepPrevious();
			sharedNotice = false;
			programsOpened++;
			code = restored.code;
			config = restored.config;
			forgetComparison();
			simulate();
			edited();
		},

		dismissSharedNotice() {
			sharedNotice = false;
		},

		/** Opens a program that came in a link, without losing the one already here. */
		openShared(program: Program) {
			if (program.code === code && sameConfig(program.config, config)) return;
			sharedNotice = keepPrevious();
			programsOpened++;
			code = program.code;
			config = program.config;
			forgetComparison();
			simulate();
		},

		/** Brings back the saved program. Runs once, in the browser. */
		restore() {
			previous = storage.loadPrevious();
			const saved = storage.loadProgram();
			if (!saved) return;
			code = saved.code;
			config = saved.config;
			simulate();
		},

		/** Saves at once if there is something waiting, for when the page is closing. */
		flush() {
			if (saveTimer !== undefined) save();
		},

		onEdit(callback: () => void) {
			onEdit = callback;
		}
	};
}

const appState = createAppState();

export function getAppState() {
	return appState;
}
