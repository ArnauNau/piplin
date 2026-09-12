// Reads the text of a program just enough to show it. The engine is what understands it.

export interface Token {
	text: string;
	from: number; // columns from 0
	to: number;
}

export interface SourceLine {
	text: string; // the instruction, without labels or comment
	opcode?: Token;
	operands: Token[];
}

/** Position where the comment starts, or the length of the line. */
export function commentStart(line: string): number {
	let isString = false;
	for (let i = 0; i < line.length; i++) {
		if (isString && line[i] === '\\') i++;
		else if (line[i] === '"') isString = !isString;
		else if (!isString && (line[i] === '#' || line.startsWith('//', i))) return i;
	}
	return line.length;
}

/** Column where the instruction of a line starts, after its labels. */
export function instructionStart(line: string): number {
	return line.match(/^(?:\s*[\w.$]+\s*:)*\s*/)?.[0].length ?? 0;
}

export function splitLine(line: string): SourceLine {
	const start = instructionStart(line);
	const code = line.slice(start, commentStart(line)).trimEnd();
	const tokens = [...code.matchAll(/[^\s,]+/g)].map(({ 0: text, index }) => ({
		text,
		from: start + index,
		to: start + index + text.length
	}));
	return { text: code.replace(/\s+/g, ' '), opcode: tokens[0], operands: tokens.slice(1) };
}

/** Labels by address, together if there are several. */
export function labelsAt(labels: { name: string; address: number }[]): Map<number, string> {
	const found = new Map<number, string>();
	for (const { name, address } of labels) {
		const before = found.get(address);
		found.set(address, before ? `${before}: ${name}` : name);
	}
	return found;
}
