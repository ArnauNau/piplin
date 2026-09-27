import { describe, it, expect } from 'bun:test';
import { fromHash, toHash } from './share';
import { loadConfig, saveConfig } from './config';
import { defaultConfig } from './types';

describe('Shared links', () => {
	it('bring back the program and its settings', () => {
		const config = defaultConfig();
		config.latencies.mul = 12;
		config.forwarding.exToEx = false;
		config.branchPredictor = '2bit';
		config.predictorInitial = 'taken';
		config.regFileTransparency = true;
		config.initialRegisters['$4'] = -7;
		config.branchStage = 'decode';
		config.input = '3\ntwo\n';
		const program = { code: '# suma → ñ 😀\nADD $1, $2, $3', config };

		const hash = toHash(program);
		expect(hash).toMatch(/^#p=[\w-]+$/);
		const opened = fromHash(hash);
		expect(opened?.code).toBe(program.code);
		expect(saveConfig(opened!.config)).toEqual(saveConfig(config));
	});

	it('are ignored when damaged', () => {
		expect(fromHash('')).toBeNull();
		expect(fromHash('#section')).toBeNull();
		expect(fromHash('#p=@@@')).toBeNull();
		expect(fromHash(toHash({ code: 'NOP', config: defaultConfig() }).slice(0, -3))).toBeNull();
	});

	it('from before 0.6 keep the prediction they had', () => {
		const old = (settings: object) => loadConfig(settings).predictorInitial;
		expect(old({ predictor: '1bit', firstGuess: 'taken' })).toBe('taken');
		// it had no effect without a predictor, so it must not have one now
		expect(old({ predictor: 'none', firstGuess: 'taken' })).toBe('not-taken');
	});

	it('cannot bring in settings out of range', () => {
		const config = loadConfig({
			alu: 0,
			mul: 9999,
			mem: 'x',
			predictor: 'magic',
			registers: { $0: 5, $1: 3, $99: 1, $2: 'x', $3: 2 ** 40, __proto__: 1 }
		});
		expect(config.latencies).toEqual(defaultConfig().latencies);
		expect(config.branchPredictor).toBe('none');
		expect(config.initialRegisters).toEqual({ $1: 3 });
	});
});
