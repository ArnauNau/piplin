# Piplin

**An interactive pipeline visualizer for MIPS.**

Piplin shows how a MIPS program moves through a five-stage pipeline, cycle by cycle, and explains every stall, forward and misprediction.

## Features

- Updates as you type, even with programs of a thousand cycles.
- Explains any cell you point at, with real values: "Waits for `$1`: `LW` has it ready after cycle 5".
- Shows the registers and memory after every cycle, and what each instruction does in every stage.
- Shows how each setting changes the cycle count.
- Saves your program as you type, and shares it with its settings in a link.

## Supported Instructions

All the integer instructions of MIPS I, and the usual pseudo-instructions:

| Category                  | Instructions                                                                                                                                                                              |
| :------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Arithmetic**            | `ADD`, `ADDU`, `ADDI`, `ADDIU`, `SUB`, `SUBU`, `MUL`, `MULT`, `MULTU`, `DIV`, `DIVU`, `MFHI`, `MFLO`, `MTHI`, `MTLO`                                                                      |
| **Logic and comparisons** | `AND`, `ANDI`, `OR`, `ORI`, `XOR`, `XORI`, `NOR`, `SLT`, `SLTI`, `SLTU`, `SLTIU`                                                                                                          |
| **Shifts**                | `SLL`, `SRL`, `SRA`, `SLLV`, `SRLV`, `SRAV`, `LUI`                                                                                                                                        |
| **Memory**                | `LW`, `LH`, `LHU`, `LB`, `LBU`, `SW`, `SH`, `SB`                                                                                                                                          |
| **Branches**              | `BEQ`, `BNE`, `BLEZ`, `BGTZ`, `BLTZ`, `BGEZ`, `BLTZAL`, `BGEZAL`                                                                                                                          |
| **Jumps and system**      | `J`, `JAL`, `JR`, `JALR`, `SYSCALL`, `NOP`                                                                                                                                                |
| **Pseudo-instructions**   | `LI`, `LA`, `MOVE`, `NEG`, `NOT`, `ABS`, `REM`, `SUBI`, `SEQ`, `SNE`, `SGT`, `SGE`, `SLE`, `B`, `BEQZ`, `BNEZ`, `BLT`, `BLE`, `BGT`, `BGE`, and unsigned versions of most, such as `BLTU` |

Data goes after `.data`, with `.word`, `.half`, `.byte`, `.ascii`, `.asciiz` and `.space`.

Registers can be written as `$8` or `$t0`.

## Configuration

The settings are in the top bar, and the less used ones under More:

- **Latencies**: cycles for ALU, MUL, DIV and memory.
- **Forwarding**: EX→EX and MEM→EX, on or off.
- **Branch predictor**: None, 1-bit or 2-bit. None always assumes the same. 1-bit and 2-bit start from that prediction and learn.
- **Branch decision**: in decode, execute or memory.
- **Registers**: initial values, and whether one can be read in the cycle that writes it.

## Tech Stack

- **Language**: TypeScript
- **Framework**: Svelte
- **Simulator**: written in Zig and compiled to WebAssembly. `src/lib/engine/mips.ts` and `mips.wasm` come from that project, and aren't edited here
- **Editor**: CodeMirror
- **Tooling**: Vite, Prettier, ESLint.
- **Package Manager / Test Runner**: [Bun](https://bun.sh)

## Getting Started

### Development

Install dependencies:

```sh
bun install
# or
npm install
```

Start the development server:

```sh
bun run dev
# or
npm run dev
```

Format code (mandatory for contributions):

```sh
bunx prettier --write .
# or
npx prettier --write .
```

Run tests:

```sh
bun run test
# or
bun test
```

### Building for Production

Builds a static site you can host anywhere. For server-side rendering, change the adapter in `svelte.config.js`.

```sh
bun run build
# or
npm run build
```

## Future Plans

- Playback at a chosen speed
- Export traces to JSON or CSV
- Custom pipeline stages

## License

[MIT](LICENSE). You can use this for anything, as long as you keep the copyright notice. It covers the simulator in `src/lib/engine` too.

If you make something with it, a link back to [Arnau Sanz](https://a.rnau.me) is appreciated.

---

Built by [Arnau Sanz](https://a.rnau.me)
