// Lets the grid ask for the editor, which loads later and may not be there at all (on phones).
let focusLine: ((line: number) => void) | null = null;

export function registerEditor(handler: ((line: number) => void) | null) {
	focusLine = handler;
}

/** Puts the caret at the end of a line. Returns false if there is no editor. */
export function goToLine(line: number): boolean {
	focusLine?.(line);
	return focusLine !== null;
}
