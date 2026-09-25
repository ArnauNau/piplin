// Runs programs on the engine from the tests.
import { loadSimulator } from './mips';
import { simulate, toResult } from './simulate';
import { defaultConfig, type Config, type SimulationResult } from '../types';

const wasm = Bun.file(new URL('./mips.wasm', import.meta.url));
export const simulator = await loadSimulator(await wasm.arrayBuffer());

export function run(code: string, updates: Partial<Config> = {}): SimulationResult {
	const outcome = simulate(simulator, code, { ...defaultConfig(), ...updates });
	if ('errors' in outcome) {
		throw new Error(
			outcome.errors.map(({ line, message }) => `${line}: ${message}`).join('\n')
		);
	}
	return toResult(outcome.run, code, updates.fetchWaits);
}

/** The messages about a program that doesn't assemble. */
export function mistakesOf(code: string) {
	const outcome = simulate(simulator, code, defaultConfig());
	return 'errors' in outcome ? outcome.errors : [];
}
