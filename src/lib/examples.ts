export interface Example {
	id: string;
	name: string;
	about: string;
	code: string;
}

export const EXAMPLES: Example[] = [
	{
		id: 'forwarding',
		name: 'Forwarding',
		about: 'Each result is used right away',
		code: `# Each result is used right away.
# Turn EX→EX off to see the cost.
ADDI $1, $0, 10
ADDI $2, $0, 20
ADD $3, $1, $2
SUB $4, $3, $1
MUL $5, $4, $2`
	},
	{
		id: 'load-use',
		name: 'Load, then use',
		about: "A wait that forwarding can't remove",
		code: `# A load has its value only after
# memory, so ADD has to wait.
ADDI $2, $0, 64
SW $2, 0($2)
LW $1, 0($2)
ADD $3, $1, $2`
	},
	{
		id: 'one-apart',
		name: 'One instruction apart',
		about: 'Forwarding from memory',
		code: `# $1 is in memory when SUB needs it.
# Turn MEM→EX off to see the cost.
ADDI $1, $0, 7
NOP
SUB $4, $1, $5`
	},
	{
		id: 'multiply',
		name: 'Slow multiplication',
		about: 'Execute takes several cycles',
		code: `# MUL keeps execute busy, and
# everything behind it waits.
# Try fewer cycles.
ADDI $1, $0, 6
MUL $4, $1, $1
ADD $6, $4, $1
ADDI $7, $0, 1`
	},
	{
		id: 'branch',
		name: 'Misprediction',
		about: 'A branch that flushes what follows',
		code: `# BEQ jumps, against the prediction:
# what was fetched is flushed.
ADDI $1, $0, 5
ADDI $2, $0, 5
BEQ $1, $2, skip
ADD $3, $1, $2
ADD $4, $1, $2
skip:
SUB $5, $1, $2`
	},
	{
		id: 'loop',
		name: 'Loop',
		about: 'Branch prediction in a loop',
		code: `# Counts down from 5. Try the 1-bit
# and 2-bit branch predictors.
ADDI $1, $0, 5
loop:
ADDI $1, $1, -1
ADD $2, $2, $1
BNE $1, $0, loop
NOP`
	},
	{
		id: 'array-sum',
		name: 'Sum of an array',
		about: 'Stores three numbers and adds them up',
		code: `# Stores 5, 6 and 7 in memory
ADDI $t0, $zero, 5
SW $t0, 0($zero)
ADDI $t0, $t0, 1
SW $t0, 4($zero)
ADDI $t0, $t0, 1
SW $t0, 8($zero)

# Adds them up in $v0
ADDI $t1, $zero, 0
ADDI $t2, $zero, 12
sum:
LW $t3, 0($t1)
ADD $v0, $v0, $t3
ADDI $t1, $t1, 4
BNE $t1, $t2, sum`
	},
	{
		id: 'fibonacci',
		name: 'Fibonacci',
		about: 'The first numbers of the series',
		code: `# $2 goes through 1, 2, 3, 5, 8, 13
ADDI $1, $0, 1
ADDI $2, $0, 1
ADDI $4, $0, 5
next:
ADD $3, $1, $2
ADD $1, $2, $0
ADD $2, $3, $0
ADDI $4, $4, -1
BNE $4, $0, next`
	},
	{
		id: 'function',
		name: 'Function call',
		about: 'JAL, JR and what jumping costs',
		code: `# Calls a function twice. A jump
# flushes what comes after it.
main:
    li $a0, 5
    jal double
    move $a0, $v0
    jal double
    j end

double:
    sll $v0, $a0, 1
    jr $ra

end:`
	},
	{
		id: 'text',
		name: 'Text and numbers',
		about: 'Data and system calls',
		code: `# Prints a string, then a number.
.data
text: .asciiz "The answer is "

.text
    la $a0, text
    li $v0, 4    # prints a string
    syscall
    li $a0, 42
    li $v0, 1    # prints a number
    syscall`
	}
];

export const DEFAULT_CODE = EXAMPLES[0].code;

export function isExample(code: string): boolean {
	return EXAMPLES.some((example) => example.code === code);
}
