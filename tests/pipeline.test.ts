import assert from "node:assert/strict";
import test from "node:test";
import { assemble, formatMachineCode } from "../src/core/assembler.ts";
import { createInitialState, simulateAll, stepCycle } from "../src/core/pipeline.ts";
import { RISCV_PRESETS } from "../src/data/presets.ts";

function runAsm(code: string, initialMem: number[] = [], forwardingEnabled = true) {
  const res = assemble(code);
  assert.equal(res.errors.length, 0, `Unexpected asm errors: ${JSON.stringify(res.errors)}`);
  return simulateAll(res.instructions, initialMem, { forwardingEnabled });
}

test("assembler parses ABI aliases, comments, labels, and pseudo-instructions", () => {
  const src = `
    # header comment
    start:
      li a0, 5         // load 5
      mv t0, a0
      nop
      j end
      addi t0, t0, 99
    end:
      ret
  `;
  const res = assemble(src);
  assert.equal(res.errors.length, 0);
  assert.equal(res.instructions.length, 6);
  assert.equal(res.labels.start, 0);
  assert.equal(res.labels.end, 20);
  assert.equal(res.instructions[2].machineCode, 0x00000013);
  assert.equal(formatMachineCode(res.instructions[2].machineCode), "0x00000013");
  assert.equal(res.instructions[5].op, "jalr");
  assert.equal(res.instructions[5].rs1, 1);
});

test("assembler reports syntax, duplicate label, and undefined label errors", () => {
  const res = assemble(`
    dup:
      addi x1, x0, 1
    dup:
      beq x1, x0, missing_lbl
      bogus x1, x2
  `);
  assert.ok(res.errors.length >= 3);
  assert.ok(res.errors.some((e) => e.message.includes("重复定义标签")));
  assert.ok(res.errors.some((e) => e.message.includes("未定义标签")));
  assert.ok(res.errors.some((e) => e.message.includes("不支持的 RV32I 指令")));
});

test("x0 stays hardwired to zero and never causes false stalls or forwarding", () => {
  const sim = runAsm(`
    addi x0, x0, 42
    add  x1, x0, x0
    addi x2, x1, 7
  `);
  assert.equal(sim.snapshot.halted, true);
  assert.equal(sim.snapshot.regs[0], 0);
  assert.equal(sim.snapshot.regs[1], 0);
  assert.equal(sim.snapshot.regs[2], 7);
  assert.equal(sim.snapshot.stallCycles, 0);
  assert.equal(sim.hazardLog.every((e) => e.reg !== 0), true);
});

test("EX->EX and MEM->EX forwarding resolve back-to-back dependencies with 0 stalls", () => {
  const sim = runAsm(`
    addi t0, zero, 10
    addi t1, t0, 5
    add  t2, t1, t0
  `);
  assert.equal(sim.snapshot.regs[5], 10);
  assert.equal(sim.snapshot.regs[6], 15);
  assert.equal(sim.snapshot.regs[7], 25);
  assert.equal(sim.snapshot.stallCycles, 0);
  assert.ok(sim.snapshot.exToExCount >= 2);
  assert.ok(sim.snapshot.memToExCount >= 1);
});

test("EX_MEM forwarding takes priority over older MEM_WB write to same register", () => {
  const sim = runAsm(`
    addi t0, zero, 1
    addi t0, zero, 20
    add  t1, t0, zero
  `);
  assert.equal(sim.snapshot.regs[5], 20);
  assert.equal(sim.snapshot.regs[6], 20);
});

test("sw store-data forwarding writes newest ALU result without stalling", () => {
  const sim = runAsm(`
    addi t0, zero, 77
    sw   t0, 0(zero)
  `);
  assert.equal(sim.snapshot.dmem[0], 77);
  assert.equal(sim.snapshot.stallCycles, 0);
  assert.equal(sim.snapshot.exToExCount, 1);
});

test("Load-Use hazard triggers exactly 1 stall bubble even with forwarding ON", () => {
  const sim = runAsm(
    `
      lw  t0, 0(zero)
      add t1, t0, t0
    `,
    [21]
  );
  assert.equal(sim.snapshot.regs[5], 21);
  assert.equal(sim.snapshot.regs[6], 42);
  assert.equal(sim.snapshot.stallCycles, 1);
  assert.ok(sim.hazardLog.some((e) => e.type === "load-use-stall"));
});

test("lw followed by independent instruction does not stall", () => {
  const sim = runAsm(
    `
      lw   t0, 0(zero)
      addi t2, zero, 99
      add  t1, t0, t2
    `,
    [11]
  );
  assert.equal(sim.snapshot.regs[5], 11);
  assert.equal(sim.snapshot.regs[6], 110);
  assert.equal(sim.snapshot.regs[7], 99);
  assert.equal(sim.snapshot.stallCycles, 0);
});

test("taken branch flushes wrong-path instruction so registers and memory stay clean", () => {
  const sim = runAsm(`
    addi t0, zero, 5
    addi t1, zero, 5
    beq  t0, t1, skip
    addi t2, zero, 999
    sw   t2, 0(zero)
    skip:
    addi t3, zero, 42
  `);
  assert.equal(sim.snapshot.regs[7], 0);
  assert.equal(sim.snapshot.dmem[0], 0);
  assert.equal(sim.snapshot.regs[28], 42);
  assert.equal(sim.snapshot.flushCycles, 1);
});

test("not-taken branch causes zero flushes and executes fall-through path", () => {
  const sim = runAsm(`
    addi t0, zero, 1
    addi t1, zero, 2
    beq  t0, t1, skip
    addi t2, zero, 33
    skip:
    addi t3, zero, 44
  `);
  assert.equal(sim.snapshot.regs[7], 33);
  assert.equal(sim.snapshot.regs[28], 44);
  assert.equal(sim.snapshot.flushCycles, 0);
});

test("signed vs unsigned shift and comparison behave per RV32I spec", () => {
  const sim = runAsm(`
    addi t0, zero, -8
    srai t1, t0, 1
    srli t2, t0, 1
    addi t3, zero, 1
    slt  t4, t0, t3
    sltu t5, t0, t3
  `);
  assert.equal(sim.snapshot.regs[6], -4);
  assert.equal(sim.snapshot.regs[7] >>> 0, 0x7ffffffc);
  assert.equal(sim.snapshot.regs[29], 1);
  assert.equal(sim.snapshot.regs[30], 0);
});

test("preset hazard_demo produces exact results and fewer cycles with forwarding ON", () => {
  const p = RISCV_PRESETS.find((x) => x.id === "hazard_demo")!;
  const on = runAsm(p.code, p.initialMem, true);
  const off = runAsm(p.code, p.initialMem, false);
  assert.equal(on.snapshot.runtimeError, null);
  assert.equal(off.snapshot.runtimeError, null);
  assert.equal(on.snapshot.dmem[2], 25);
  assert.equal(on.snapshot.dmem[3], 57);
  assert.equal(on.snapshot.regs[29], 67);
  assert.deepEqual(on.snapshot.regs, off.snapshot.regs);
  assert.deepEqual(on.snapshot.dmem, off.snapshot.dmem);
  assert.ok(on.snapshot.cycle < off.snapshot.cycle, `Expected ${on.snapshot.cycle} < ${off.snapshot.cycle}`);
});

test("preset fibonacci computes F1..F8 and beats non-forwarding cycle count", () => {
  const p = RISCV_PRESETS.find((x) => x.id === "fibonacci")!;
  const on = runAsm(p.code, p.initialMem, true);
  const off = runAsm(p.code, p.initialMem, false);
  assert.equal(on.snapshot.runtimeError, null);
  assert.deepEqual(on.snapshot.dmem.slice(0, 9), [1, 1, 2, 3, 5, 8, 13, 21, 34]);
  assert.deepEqual(on.snapshot.dmem, off.snapshot.dmem);
  assert.ok(on.snapshot.cycle < off.snapshot.cycle);
});

test("preset array_sum computes 150 into dmem[8] under both forwarding modes", () => {
  const p = RISCV_PRESETS.find((x) => x.id === "array_sum")!;
  const on = runAsm(p.code, p.initialMem, true);
  const off = runAsm(p.code, p.initialMem, false);
  assert.equal(on.snapshot.runtimeError, null);
  assert.equal(on.snapshot.dmem[8], 150);
  assert.equal(on.snapshot.regs[10], 150);
  assert.equal(off.snapshot.dmem[8], 150);
  assert.ok(on.snapshot.cycle < off.snapshot.cycle);
});

test("preset bubble_sort sorts [35, 12, 48, 7] into [7, 12, 35, 48]", () => {
  const p = RISCV_PRESETS.find((x) => x.id === "bubble_sort")!;
  const on = runAsm(p.code, p.initialMem, true);
  const off = runAsm(p.code, p.initialMem, false);
  assert.equal(on.snapshot.runtimeError, null);
  assert.deepEqual(on.snapshot.dmem.slice(0, 4), [7, 12, 35, 48]);
  assert.deepEqual(off.snapshot.dmem.slice(0, 4), [7, 12, 35, 48]);
});

test("preset subroutine_call executes jal/ret accurately", () => {
  const p = RISCV_PRESETS.find((x) => x.id === "subroutine_call")!;
  const on = runAsm(p.code, p.initialMem, true);
  const off = runAsm(p.code, p.initialMem, false);
  assert.equal(on.snapshot.runtimeError, null);
  assert.equal(on.snapshot.regs[10], 84);
  assert.equal(on.snapshot.dmem[0], 84);
  assert.equal(on.snapshot.regs[8], 100);
  assert.deepEqual(on.snapshot.regs, off.snapshot.regs);
});

test("runtime catches misaligned and out-of-bounds memory accesses cleanly", () => {
  const misaligned = runAsm("lw t0, 2(zero)");
  assert.equal(misaligned.snapshot.halted, true);
  assert.ok(misaligned.snapshot.runtimeError?.includes("字对齐"));

  const oob = runAsm("lw t0, 1000(zero)");
  assert.equal(oob.snapshot.halted, true);
  assert.ok(oob.snapshot.runtimeError?.includes("越界"));
});

test("infinite loop halts cleanly at maxCycles cap", () => {
  const res = assemble("spin: j spin");
  let state = createInitialState(res.instructions, [], {
    forwardingEnabled: true,
    maxCycles: 25,
  });
  for (let i = 0; i < 40 && !state.snapshot.halted; i++) {
    state = stepCycle(state);
  }
  assert.equal(state.snapshot.halted, true);
  assert.ok(state.snapshot.runtimeError?.includes("最大仿真周期上限"));
});
