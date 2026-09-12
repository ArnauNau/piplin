import type { RegisterFile } from './types';
import { splitLine } from './source';

// Conventional names, in register number order
const NAMES = (
	'zero at v0 v1 a0 a1 a2 a3 t0 t1 t2 t3 t4 t5 t6 t7 ' +
	's0 s1 s2 s3 s4 s5 s6 s7 t8 t9 k0 k1 gp sp fp ra'
).split(' ');

const NUMBER_BY_NAME = new Map(NAMES.map((name, i) => [name, i]));
NUMBER_BY_NAME.set('s8', 30);

/**
 * Turns a register as written ($8, $t0, r8, x8) into its canonical form ($8). HI and LO are
 * already in theirs. Returns null if it isn't a register.
 */
export function normalizeRegister(text: string): string | null {
	if (text === 'HI' || text === 'LO') return text;
	const reg = text.toLowerCase();

	const numbered = reg.match(/^[$rx](\d{1,2})$/);
	if (numbered) {
		const n = Number(numbered[1]);
		return n < 32 ? `$${n}` : null;
	}

	const n = reg.startsWith('$') ? NUMBER_BY_NAME.get(reg.slice(1)) : undefined;
	return n === undefined ? null : `$${n}`;
}

/** Position of a canonical register in a list. HI and LO go last. */
export function registerOrder(reg: string): number {
	if (reg === 'HI') return 32;
	return reg === 'LO' ? 33 : Number(reg.slice(1));
}

/**
 * How to show each register: as the program writes it. The ones it doesn't write follow the
 * custom of the rest, numbers or names.
 */
export function registerNames(source: string): Map<string, string> {
	const written = new Map<string, string>();
	let named = 0;
	const operands = source.split('\n').flatMap((line) => splitLine(line).operands);
	for (const text of operands.flatMap((operand) => operand.text.match(/\$\w+/g) ?? [])) {
		const reg = normalizeRegister(text);
		if (!reg) continue;
		const isName = /^\$[a-z]/i.test(text);
		named += isName ? 1 : -1;
		if (!written.has(reg)) written.set(reg, text.toLowerCase());
	}
	if (named > 0) {
		NAMES.forEach((name, i) => {
			if (!written.has(`$${i}`)) written.set(`$${i}`, `$${name}`);
		});
	}
	return written;
}

/** Register values as the engine gives them, by conventional name, turned into canonical ones. */
export function toRegisterFile(values: Record<string, number>): RegisterFile {
	return Object.fromEntries(
		Object.entries(values).map(([name, value]) => [normalizeRegister(name) ?? name, value | 0])
	);
}
