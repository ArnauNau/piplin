import { loadConfig, saveConfig } from './config';
import type { Program } from './share';

// Also read by the script in app.html, which hides the default program while the saved one loads
const PROGRAM_KEY = 'piplin';
const PREVIOUS_KEY = 'piplin:previous';
const LAYOUT_KEY = 'piplin:layout';

export interface Layout {
	editorOpen: boolean;
	editorWidth: number;
	docsOpen: boolean;
	docsWidth: number;
}

// Storage can be missing or full, for example in a private window. The page works without it.
function read(key: string): unknown {
	try {
		return JSON.parse(localStorage.getItem(key) ?? 'null');
	} catch {
		return null;
	}
}

function write(key: string, value: unknown): void {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// nothing to do: the program stays on the page
	}
}

function toProgram(saved: unknown): Program | null {
	if (typeof saved !== 'object' || saved === null) return null;
	const { code, config } = saved as Record<string, unknown>;
	return typeof code === 'string' ? { code, config: loadConfig(config) } : null;
}

function fromProgram({ code, config }: Program) {
	return { code, config: saveConfig(config) };
}

export const storage = {
	loadProgram: () => toProgram(read(PROGRAM_KEY)),
	saveProgram: (program: Program) => write(PROGRAM_KEY, fromProgram(program)),

	/** The user's own program, from before an example or a shared link replaced it. */
	loadPrevious: () => toProgram(read(PREVIOUS_KEY)),
	savePrevious: (program: Program) => write(PREVIOUS_KEY, fromProgram(program)),

	loadLayout: () => read(LAYOUT_KEY) as Partial<Layout> | null,
	saveLayout: (layout: Layout) => write(LAYOUT_KEY, layout)
};
