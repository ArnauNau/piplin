import { describe, it, expect } from 'bun:test';
import { run } from './engine/testing';
import { scratchRemarks } from './remarks';

const lines = (code: string) =>
	scratchRemarks(run(code).instructions, code).map((remark) => remark.line);

describe('Warnings about $1', () => {
	it('appear when an instruction overwrites it and the program uses it', () => {
		expect(lines('ADDI $1, $0, 5\nx: BLT $2, $3, x')).toEqual([2]);
		expect(lines('ADDI $at, $0, 5\nx: BLT $2, $3, x')).toEqual([2]);
	});

	it('stay away from everything else', () => {
		expect(lines('ADDI $4, $0, 5\nx: BLT $2, $3, x')).toEqual([]);
		expect(lines('ADDI $1, $0, 5\nADD $2, $1, $1')).toEqual([]);
		expect(lines('x: BLT $1, $3, x')).toEqual([]);
	});
});
