import { read } from '$app/server';
import { loadSimulator } from '$lib/engine/mips';
import wasm from '$lib/engine/mips.wasm?url';
import { simulate } from '$lib/engine/simulate';
import { DEFAULT_CODE } from '$lib/examples';
import { defaultConfig } from '$lib/types';
import type { PageServerLoad } from './$types';

// Runs the default program when the site is built, so that the page arrives with it on the grid
// and doesn't have to wait for the engine.
export const load: PageServerLoad = async () => {
	const simulator = await loadSimulator(await read(wasm).arrayBuffer());
	const outcome = simulate(simulator, DEFAULT_CODE, defaultConfig());
	if ('errors' in outcome) throw new Error(outcome.errors[0].message);
	return { run: outcome.run };
};
