import { describe, it, expect } from 'bun:test';
import { instructions } from './mips';
import { mistakesOf, run } from './testing';
import { withKnownRegisters } from './simulate';
import { defaultConfig, type ExecutionInstance } from '../types';
import { EXAMPLES } from '../examples';

const stallsOf = (instance: ExecutionInstance) =>
	instance.timeline.filter((entry) => entry.stage === 'stall').length;

/** The stages of an execution by cycle, as in `..FD**EMW`. */
const drawn = ({ start, timeline }: ExecutionInstance) =>
	'.'.repeat(start - 1) +
	timeline
		.map(({ stage, flushed }) => (stage === 'stall' ? '*' : flushed ? 'x' : stage))
		.join('');

const latencies = { alu: 1, mul: 1, div: 1, mem: 1 };
const off = { exToEx: false, memToEx: false };
const messages = (code: string) => mistakesOf(code).map((e) => e.message);

describe('Hazards', () => {
	it('stall for a result that takes several cycles', () => {
		const code = 'MUL $1, $2, $3\nADD $4, $1, $5';
		const slow = { ...latencies, mul: 6 };
		const forwarding = { exToEx: true, memToEx: false };
		expect(stallsOf(run(code, { latencies: slow, forwarding }).trace[1])).toBe(5);
		expect(stallsOf(run(code, { latencies: slow, forwarding: off }).trace[1])).toBe(8);
	});

	it('are avoided by each forwarding path', () => {
		const next = 'ADD $1, $2, $3\nSUB $4, $1, $5';
		expect(stallsOf(run(next, { forwarding: { ...off, exToEx: true } }).trace[1])).toBe(0);
		expect(stallsOf(run(next, { forwarding: off }).trace[1])).toBe(3);
		const oneApart = 'ADD $1, $2, $3\nNOP\nSUB $4, $1, $5';
		expect(stallsOf(run(oneApart, { forwarding: { ...off, memToEx: true } }).trace[2])).toBe(0);
	});

	it('stall for a load as long as memory takes', () => {
		for (const mem of [1, 2, 3]) {
			const { trace } = run('LW $1, 0($2)\nADD $3, $1, $4', {
				latencies: { ...latencies, mem }
			});
			expect(stallsOf(trace[1])).toBe(mem);
		}
	});

	it('depend on when a register can be read', () => {
		const code = 'ADD $1, $2, $3\nNOP\nNOP\nSUB $4, $1, $5';
		expect(stallsOf(run(code, { regFileTransparency: true }).trace[3])).toBe(0);
		expect(stallsOf(run(code, { regFileTransparency: false }).trace[3])).toBe(1);
	});
});

describe('Waits', () => {
	it('are drawn between fetch and decode, also behind the one that waits', () => {
		const { trace, stalledCycles } = run('LW $1, 0($2)\nADD $3, $1, $4\nNOP\nNOP');
		expect(trace.map(drawn)).toEqual(['FDEMMW', '.F**DEMW', '..F**DEMW', '.....FDEMW']);
		expect(stalledCycles).toBe(2);
	});
});

describe('Branches', () => {
	const code = (other: number) => `ADDI $1, $0, 5
ADDI $2, $0, ${other}
BEQ $1, $2, skip
ADD $3, $3, $4
MUL $3, $3, $2
skip:
ADDI $5, $5, 98`;

	it('fetch where the guess says, and discard it if it was wrong', () => {
		for (const isTaken of [true, false]) {
			for (const guess of ['taken', 'not-taken'] as const) {
				const result = run(code(isTaken ? 5 : 6), {
					branchPredictor: '1bit',
					predictorInitial: guess
				});
				const next = result.trace[3];
				expect(next.instruction.opcode).toBe(guess === 'taken' ? 'ADDI' : 'ADD');
				const isRight = isTaken === (guess === 'taken');
				expect(next.timeline.at(-1)?.stage === 'W').toBe(isRight);
				expect(result.trace[2].guess).toMatchObject({ taken: isTaken, right: isRight });
				expect(result.guesses).toEqual({ total: 1, wrong: isRight ? 0 : 1 });
			}
		}
	});

	it('learn from what they did before', () => {
		const result = run(
			`ADDI $1, $0, 5
second:
ADDI $2, $2, 5
BEQ $1, $2, second
ADD $3, $3, $4
SUB $5, $5, $2`,
			{ branchPredictor: '1bit', latencies }
		);
		expect(result.trace.map((t) => `${drawn(t)} ${t.instruction.line}`)).toEqual([
			'FDEMW 1',
			'.FDEMW 3',
			'..FDEMW 4',
			'...FDx 5',
			'....Fx 6',
			'.....FDEMW 3',
			'......FDEMW 4',
			'.......FDx 3',
			'........Fx 4',
			'.........FDEMW 5',
			'..........FDEMW 6'
		]);
		expect(result.guesses).toEqual({ total: 2, wrong: 2 });
	});
});

describe('Settings', () => {
	const loop = 'li $t0, 3\nloop: addi $t0, $t0, -1\nbnez $t0, loop\nnop';

	it('decide branches earlier or later', () => {
		const costs = (['decode', 'execute', 'memory'] as const).map((branchStage) => {
			const { trace } = run('beq $zero, $zero, end\nnop\nnop\nnop\nnop\nend: nop', {
				branchStage
			});
			return trace.filter((t) => t.discardedBy === 0).length;
		});
		expect(costs).toEqual([1, 2, 3]);
	});

	it('predict the same for every branch without a predictor', () => {
		expect(run(loop, { predictorInitial: 'taken' }).guesses).toEqual({ total: 3, wrong: 1 });
		expect(run(loop).guesses).toEqual({ total: 3, wrong: 2 });
	});

	it('say how long a division takes', () => {
		const { trace } = run('div $t0, $t1', { latencies: { ...latencies, div: 7 } });
		expect(trace[0].timeline.filter((entry) => entry.stage === 'E')).toHaveLength(7);
	});

	it('can draw what waits in fetch before the F', () => {
		const code = 'LW $1, 0($2)\nADD $3, $1, $4\nNOP';
		expect(run(code, { fetchWaits: 'before' }).trace.map(drawn)).toEqual([
			'FDEMMW',
			'.F**DEMW',
			'..**FDEMW'
		]);
	});
});

describe('Mistakes of the old simulator', () => {
	it('stay fixed: no wait for a value that a newer instruction replaced', () => {
		expect(run(EXAMPLES.find((e) => e.id === 'loop')!.code).totalCycles).toBe(29);
	});

	it('stay fixed: a branch behind a load counts once', () => {
		const { guesses } = run('LW $1, 0($2)\nBEQ $0, $0, end\nNOP\nNOP\nend: NOP');
		expect(guesses).toEqual({ total: 1, wrong: 1 });
	});

	it('stay fixed: a multiplication goes on while memory is busy', () => {
		const { trace } = run('LW $1, 0($2)\nMUL $3, $4, $5');
		expect(trace[1].timeline.filter((e) => e.stage === 'E').map((e) => e.cycleInStage)).toEqual(
			[1, 2, 3, 4, 5, 6]
		);
	});
});

describe('Instructions', () => {
	it('are shown as they are written, with the labels before them', () => {
		const { instructions } = run(
			'# title\nx: y:\n  ADD  $t0, $zero,$ra # note\nadd r8, x0, $31'
		);
		expect(instructions[0]).toMatchObject({
			raw: 'ADD $t0, $zero,$ra',
			opcode: 'ADD',
			line: 3,
			label: 'x: y',
			reads: ['$0', '$31'],
			writes: ['$8']
		});
		expect(instructions[1]).toMatchObject({ raw: 'add r8, x0, $31', writes: ['$8'], line: 4 });
	});

	it('say what they are part of when a line becomes several', () => {
		const { instructions } = run('x: BLT $2, $3, x');
		expect(instructions.map((i) => [i.opcode, i.partOf, i.line])).toEqual([
			['SLT', 'BLT', 1],
			['BNE', 'BLT', 1]
		]);
		expect(instructions[1].target).toBe(0);
	});

	it('can use r8 and x8 as registers, but keep labels and comments', () => {
		expect(withKnownRegisters('x1: beq r1, x31, x1 # r1')).toBe('x1: beq $1, $31, $1 # r1');
		expect(run('x: beq r1, x2, end\nend: lw r3, 4(r0)').instructions[1].reads[0]).toBe('$0');
	});
});

describe('Mistakes in a program', () => {
	it('are none in the examples', () => {
		for (const { code } of EXAMPLES) expect(messages(code)).toEqual([]);
	});

	it('say where they are and what to write', () => {
		const [error] = mistakesOf('NOP\n  ADD $1, foo, $2 # note');
		expect(error).toMatchObject({ line: 2, from: 10, to: 13 });
		expect(messages('ADD $32, $1, $1')[0]).toContain('32 registers');
		expect(messages('MUL $2, $1, 7')).toEqual(['MUL overwrites $1: use another register.']);
		expect(messages('LI $1, 9223372036854775808')).toEqual(['Number too large (64b).']);
		expect(messages('5 foo')[0]).toContain('Expected an instruction');
		expect(messages('ADDI $1, $2, $3')[0]).toContain('write ADD.');
		expect(messages('ADD $1, $2')[0]).toContain('Missing operands');
		expect(messages('ADD $1, $2, $3, $4')[0]).toContain('Too many');
		expect(messages('BEQ $0, $0, nowhere')[0]).toContain('no label called nowhere');
		expect(messages('ADDD $1, $2, $3')[0]).toContain('Did you mean ADD?');
		expect(messages('addd $1, $2, $3')[0]).toContain('Did you mean add?');
		expect(messages('a: NOP\na: NOP')[0]).toContain('a is already defined');
	});

	it('mark what is wrong, or what comes before something missing', () => {
		const marked = (line: string) => mistakesOf(line).map((e) => line.slice(e.from, e.to));
		expect(marked('J nowhere + 4 # note')).toEqual(['nowhere + 4']);
		expect(marked('ADD $1, $2, # note')).toEqual([',']);
		expect(marked('ADD $1, $2,')).toEqual([',']);
		expect(marked('LW $1, 4( # note')).toEqual(['(']);
	});

	it('tell an instruction in the wrong place from one that is written wrong', () => {
		for (const line of ['ADD $1, $2, $3', 'ADD $1, $2', 'NOP', 'x: SYSCALL']) {
			expect(messages(`.data\n${line}`)).toEqual([
				'Instructions belong in the .text section.'
			]);
		}
		for (const name of Object.keys(instructions)) {
			expect(messages(`${name} $1, $2, $3, $4, $5`)[0]).toContain('Too many operands');
		}
	});

	it('tell a directive that does not exist from one that is used wrong', () => {
		expect(messages('.dat')).toEqual([".dat isn't a supported directive. Did you mean .data?"]);
		expect(messages('.DATA')[0]).toContain('Did you mean .data?');
		expect(messages('.foo 3')).toEqual([".foo isn't a supported directive."]);
		expect(messages('.data\n.word')).toEqual(['.word needs a value.']);
		expect(messages('.data\n.space 1, 2')).toEqual(['.space takes one number.']);
		expect(messages('.asciiz "a"')).toEqual(['.asciiz belongs in the .data section.']);
	});
});

describe('Endings', () => {
	it('tell how the program stopped', () => {
		expect(run('NOP').status.kind).toBe('finished');
		expect(run('li $v0, 10\nsyscall').status).toEqual({ kind: 'exited', code: 0 });
		const overflow = run('li $t0, 2147483647\naddi $t0, $t0, 1').status;
		expect(overflow).toMatchObject({ kind: 'fault', line: 2 });
	});

	it('come after what the program printed and read', () => {
		const code = `li $v0, 5
syscall
move $a0, $v0
li $v0, 1
syscall
li $v0, 17
syscall`;
		expect(run(code).status.kind).toBe('needs_input');
		const result = run(code, { input: '42\n' });
		expect(result.output.map(({ text }) => text)).toEqual(['42']);
		expect(result.readsInput).toBe(true);
		expect(result.status).toEqual({ kind: 'exited', code: 42 });
		expect(run('li $v0, 1\nsyscall').readsInput).toBe(false);
	});

	it('can come from the settings given', () => {
		expect(
			run('ADD $3, $1, $2', { initialRegisters: { $1: -5 } }).registerWrites[0].value
		).toBe(-5);
		expect(defaultConfig().initialRegisters).toEqual({});
	});
});
