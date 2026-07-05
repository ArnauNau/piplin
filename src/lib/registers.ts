// Conventional names, in register number order
const NAMES = [
	'zero',
	'at',
	'v0',
	'v1',
	'a0',
	'a1',
	'a2',
	'a3',
	't0',
	't1',
	't2',
	't3',
	't4',
	't5',
	't6',
	't7',
	's0',
	's1',
	's2',
	's3',
	's4',
	's5',
	's6',
	's7',
	't8',
	't9',
	'k0',
	'k1',
	'gp',
	'sp',
	'fp',
	'ra'
];

const NUMBER_BY_NAME = new Map(NAMES.map((name, i) => [name, i]));
NUMBER_BY_NAME.set('s8', 30);

/**
 * Turns a register as written ($8, $t0, r8, x8) into its canonical form ($8).
 * Returns null if it isn't a register.
 */
export function normalizeRegister(text: string): string | null {
	const reg = text.toLowerCase();

	const numbered = reg.match(/^[$rx](\d{1,2})$/);
	if (numbered) {
		const n = Number(numbered[1]);
		return n < 32 ? `$${n}` : null;
	}

	const n = reg.startsWith('$') ? NUMBER_BY_NAME.get(reg.slice(1)) : undefined;
	return n === undefined ? null : `$${n}`;
}

/** True for names like $t0 or $zero, which are kept as written when shown. */
export function isNamedRegister(text: string): boolean {
	return /^\$[a-z]/i.test(text) && normalizeRegister(text) !== null;
}
