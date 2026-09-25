import type { Config, Instruction, Remark, SimulationResult } from './types';
import { defaultConfig } from './types';
import type { Run, Simulator } from './engine/mips';
import { simulate as runProgram, toResult } from './engine/simulate';
import { buildGrid, type GridModel } from './grid';
import { registerNames } from './registers';
import { scratchRemarks } from './remarks';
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
	remarks: Remark[]; // about a program that works
}

function toSimulation(run: Run, source: string, config: Config): Simulation | null {
	if (run.program.instructions.length === 0) return null;
	const result = toResult(run, source, config.fetchWaits);
	const { instructions } = result;
	return {
		instructions,
		registerNames: registerNames(source),
		result,
		grid: buildGrid(result),
		remarks: scratchRemarks(instructions, source)
	};
}

function createAppState() {
	let code = $state(DEFAULT_CODE);
	// Raw state: these are replaced, never changed in place. Making thousands of cells
	// deeply reactive is what used to freeze the page.
	let config = $state.raw<Config>(defaultConfig());
	let errors = $state.raw<Remark[]>([]);
	let simulation = $state.raw<Simulation | null>(null);

	// Cycles before the last changed setting, to show what the change did
	let cyclesBefore = $state.raw<number | null>(null);
	let lastSetting: string | null = null;

	let previous = $state.raw<Program | null>(null);
	let sharedNotice = $state(false);
	let programsOpened = $state(0);

	// Called when the program or its settings change, so that an old link leaves the address
	let onEdit: (() => void) | null = null;

	// It takes a moment to arrive. Until then the page shows what it came with
	let engine: Simulator | null = null;
	let engineFailed = $state(false);

	function simulate() {
		if (!engine) return;
		const outcome = runProgram(engine, code, config);
		if ('errors' in outcome) {
			// The last valid grid stays on screen while a line is half written
			errors = outcome.errors;
			return;
		}
		errors = [];
		simulation = toSimulation(outcome.run, code, config);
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
		get engineFailed() {
			return engineFailed;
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

		/** Shows the default program from a run made beforehand, when the page was built. */
		begin(run: Run) {
			if (!engine && code === DEFAULT_CODE) simulation = toSimulation(run, code, config);
		},

		/** From here on, the page can run programs. */
		connect(simulator: Simulator) {
			engine = simulator;
			simulate();
		},

		failToConnect() {
			engineFailed = true;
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
			this.updateConfig('reset', { ...defaultConfig(), input: config.input });
		},

		/** What the program will find when it reads. It belongs to it, and is not a setting. */
		setInput(input: string) {
			config = { ...config, input };
			simulate();
			edited();
		},

		loadExample(exampleCode: string) {
			if (exampleCode === code) return;
			keepPrevious();
			config = { ...config, input: '' };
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
