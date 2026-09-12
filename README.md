# Piplin

**An interactive pipeline visualizer for MIPS.**

Piplin shows how a MIPS program moves through a five-stage pipeline, cycle by cycle, and explains every stall, forward and misprediction.

## Features

- **Instant**: the pipeline updates as you type, also in programs of a thousand cycles.
- **Explains itself**: point at any cell to see what happens there, with real values, and why it waits: "Waits for `$1`, which `LW` has ready after cycle 5".
- **Teaches the instructions**: a docs panel follows what you select or write, and shows what each instruction does in every stage.
- **Registers and memory at every cycle**: step through with the arrow keys and watch them change.
- **Configurable**: latencies, EX→EX and MEM→EX forwarding, branch prediction and register file timing. It tells you what each change did to the total.
- **Never loses your work**: it is saved as you type, and even opening an example can be undone.
- **Shareable**: one click copies a link with the program and its settings. Links open on phones too.

## Supported Instructions

Piplin supports a subset of the MIPS instruction set:

| Category            | Instructions                                   |
| :------------------ | :--------------------------------------------- |
| **ALU (Register)**  | `ADD`, `SUB`, `MUL`, `AND`, `OR`, `XOR`, `SLT` |
| **ALU (Immediate)** | `ADDI`, `ANDI`, `ORI`, `XORI`, `SLTI`          |
| **Memory**          | `LW`, `SW`, `LB`, `LH`, `SB`, `SH`             |
| **Branch**          | `BEQ`, `BNE`, `BLT`, `BGE`                     |
| **Special**         | `NOP`                                          |

Registers can be written as `$8` or `$t0`.

## Configuration

The settings are above the grid:

- **Stage Latencies**: Configure how many cycles the ALU, Multiplier, and Memory access take.
- **Forwarding Paths**: Enable or disable specific forwarding bypasses.
- **Branch Guess**: Choose between `None`, `1-bit`, and `2-bit` branch prediction, and the first guess (taken or not taken).
- **Registers**: Allow reading a register in the cycle it is written, and set start values.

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

---

Built by [Arnau Sanz](https://a.rnau.me)
