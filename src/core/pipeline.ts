import { regName } from "./assembler.ts";
import type {
  ControlSignals,
  ForwardSource,
  GanttRow,
  HazardEvent,
  Instruction,
  MemAccessInfo,
  PipeEntry,
  PipelineOptions,
  PipelineSnapshot,
  PipelineStage,
  SimulationState,
  StageEvent,
} from "./types.ts";

export const DMEM_WORDS = 64;
export const DEFAULT_MAX_CYCLES = 400;
const HARD_MAX_CYCLES = 2000;

export function getControlSignals(insn: Instruction): ControlSignals {
  switch (insn.op) {
    case "lw":
      return {
        regWrite: true,
        memRead: true,
        memWrite: false,
        branch: false,
        jump: false,
        isJalr: false,
        readsRs1: true,
        readsRs2: false,
      };
    case "sw":
      return {
        regWrite: false,
        memRead: false,
        memWrite: true,
        branch: false,
        jump: false,
        isJalr: false,
        readsRs1: true,
        readsRs2: true,
      };
    case "beq":
    case "bne":
    case "blt":
    case "bge":
    case "bltu":
    case "bgeu":
      return {
        regWrite: false,
        memRead: false,
        memWrite: false,
        branch: true,
        jump: false,
        isJalr: false,
        readsRs1: true,
        readsRs2: true,
      };
    case "jal":
      return {
        regWrite: true,
        memRead: false,
        memWrite: false,
        branch: false,
        jump: true,
        isJalr: false,
        readsRs1: false,
        readsRs2: false,
      };
    case "jalr":
      return {
        regWrite: true,
        memRead: false,
        memWrite: false,
        branch: false,
        jump: true,
        isJalr: true,
        readsRs1: true,
        readsRs2: false,
      };
    case "lui":
      return {
        regWrite: true,
        memRead: false,
        memWrite: false,
        branch: false,
        jump: false,
        isJalr: false,
        readsRs1: false,
        readsRs2: false,
      };
    default:
      if (insn.format === "R") {
        return {
          regWrite: true,
          memRead: false,
          memWrite: false,
          branch: false,
          jump: false,
          isJalr: false,
          readsRs1: true,
          readsRs2: true,
        };
      }
      return {
        regWrite: true,
        memRead: false,
        memWrite: false,
        branch: false,
        jump: false,
        isJalr: false,
        readsRs1: true,
        readsRs2: false,
      };
  }
}

function usesReg(entry: PipeEntry | null, reg: number): boolean {
  if (!entry || reg === 0) return false;
  return (
    (entry.ctrl.readsRs1 && entry.insn.rs1 === reg) ||
    (entry.ctrl.readsRs2 && entry.insn.rs2 === reg)
  );
}

function evalAlu(insn: Instruction, opA: number, opB: number): number {
  const a = opA | 0;
  const b = opB | 0;
  switch (insn.op) {
    case "add": return (a + b) | 0;
    case "sub": return (a - b) | 0;
    case "and": return a & b;
    case "or": return a | b;
    case "xor": return a ^ b;
    case "sll": return (a << (b & 0x1f)) | 0;
    case "srl": return (a >>> (b & 0x1f)) | 0;
    case "sra": return (a >> (b & 0x1f)) | 0;
    case "slt": return a < b ? 1 : 0;
    case "sltu": return (a >>> 0) < (b >>> 0) ? 1 : 0;
    case "addi": return (a + insn.imm) | 0;
    case "andi": return a & insn.imm;
    case "ori": return a | insn.imm;
    case "xori": return a ^ insn.imm;
    case "slti": return a < insn.imm ? 1 : 0;
    case "sltiu": return (a >>> 0) < (insn.imm >>> 0) ? 1 : 0;
    case "slli": return (a << (insn.imm & 0x1f)) | 0;
    case "srli": return (a >>> (insn.imm & 0x1f)) | 0;
    case "srai": return (a >> (insn.imm & 0x1f)) | 0;
    case "lw":
    case "sw": return (a + insn.imm) | 0;
    case "lui": return (insn.imm << 12) | 0;
    case "jal":
    case "jalr": return (insn.pc + 4) | 0;
    default: return 0;
  }
}

function evalBranchTaken(insn: Instruction, opA: number, opB: number): boolean {
  const a = opA | 0;
  const b = opB | 0;
  switch (insn.op) {
    case "beq": return a === b;
    case "bne": return a !== b;
    case "blt": return a < b;
    case "bge": return a >= b;
    case "bltu": return (a >>> 0) < (b >>> 0);
    case "bgeu": return (a >>> 0) >= (b >>> 0);
    default: return false;
  }
}

function buildStagePcMap(snap: Pick<PipelineSnapshot, "pc" | "ifId" | "idEx" | "exMem" | "memWb">): Partial<Record<PipelineStage, number>> {
  const map: Partial<Record<PipelineStage, number>> = {};
  if (snap.ifId) map.IF = snap.ifId.insn.pc;
  if (snap.idEx) map.ID = snap.idEx.insn.pc;
  if (snap.exMem) map.EX = snap.exMem.insn.pc;
  if (snap.memWb) map.MEM = snap.memWb.insn.pc;
  return map;
}

export function createInitialState(
  instructions: Instruction[],
  initialMem: number[] = [],
  options: PipelineOptions = { forwardingEnabled: true }
): SimulationState {
  const dmem = new Array<number>(DMEM_WORDS).fill(0);
  for (let i = 0; i < Math.min(initialMem.length, DMEM_WORDS); i++) {
    dmem[i] = (initialMem[i] ?? 0) | 0;
  }
  const regs = new Array<number>(32).fill(0);
  const maxCycles = Math.max(
    1,
    Math.min(HARD_MAX_CYCLES, Math.floor(options.maxCycles ?? DEFAULT_MAX_CYCLES))
  );

  const snapshot: PipelineSnapshot = {
    cycle: 0,
    pc: 0,
    ifId: null,
    idEx: null,
    exMem: null,
    memWb: null,
    regs,
    prevRegs: [...regs],
    dmem,
    memAccess: null,
    forwardA: "NONE",
    forwardB: "NONE",
    forwardAReg: null,
    forwardBReg: null,
    stalled: false,
    stallReason: "none",
    flushed: false,
    branchTaken: false,
    branchTarget: null,
    wbReg: null,
    wbVal: null,
    retired: 0,
    stallCycles: 0,
    flushCycles: 0,
    exToExCount: 0,
    memToExCount: 0,
    halted: instructions.length === 0,
    runtimeError: null,
    events: [],
    stagePcMap: {},
  };

  return {
    instructions,
    forwardingEnabled: options.forwardingEnabled,
    maxCycles,
    nextSeqId: 1,
    snapshot,
    history: [snapshot],
    ganttRows: [],
    hazardLog: [],
  };
}

function recordGantt(rows: Map<number, GanttRow>, entry: PipeEntry | null, cycle: number, ev: StageEvent) {
  if (!entry) return;
  const row = rows.get(entry.seqId);
  if (row) {
    row.stages[cycle] = ev;
  }
}

export function stepCycle(state: SimulationState): SimulationState {
  const prev = state.snapshot;
  if (prev.halted || prev.runtimeError) return state;

  const cycle = prev.cycle + 1;
  if (cycle > state.maxCycles) {
    const capped: PipelineSnapshot = {
      ...prev,
      halted: true,
      runtimeError: `已达到最大仿真周期上限（${state.maxCycles} 周期），可能存在死循环。`,
    };
    return { ...state, snapshot: capped };
  }

  const nextRegs = [...prev.regs];
  const nextDmem = [...prev.dmem];
  const events: HazardEvent[] = [];
  const ganttList = state.ganttRows.map((r) => ({ ...r, stages: { ...r.stages } }));
  const ganttMap = new Map<number, GanttRow>(ganttList.map((r) => [r.seqId, r]));

  let retired = prev.retired;
  let stallCycles = prev.stallCycles;
  let flushCycles = prev.flushCycles;
  let exToExCount = prev.exToExCount;
  let memToExCount = prev.memToExCount;
  let runtimeError: string | null = null;

  // Stage 5: WB (write back BEFORE ID reads nextRegs -> half-cycle bypass)
  let wbReg: number | null = null;
  let wbVal: number | null = null;
  if (prev.memWb) {
    recordGantt(ganttMap, prev.memWb, cycle, "WB");
    if (prev.memWb.ctrl.regWrite && prev.memWb.insn.rd !== 0) {
      nextRegs[prev.memWb.insn.rd] = prev.memWb.wbValue | 0;
      wbReg = prev.memWb.insn.rd;
      wbVal = prev.memWb.wbValue | 0;
    }
    retired += 1;
  }
  nextRegs[0] = 0;

  // Stage 4: MEM
  let nextMemWb: PipeEntry | null = null;
  let memAccess: MemAccessInfo | null = null;
  if (prev.exMem) {
    recordGantt(ganttMap, prev.exMem, cycle, "MEM");
    const entry = prev.exMem;
    let loadVal = 0;

    if (entry.ctrl.memRead || entry.ctrl.memWrite) {
      const addr = entry.memAddr | 0;
      if ((addr & 3) !== 0) {
        runtimeError = `内存地址未按 4 字节字对齐：0x${(addr >>> 0).toString(16)}（PC=0x${entry.insn.pc.toString(16)}）`;
      } else {
        const wordIdx = addr >>> 2;
        if (addr < 0 || wordIdx >= DMEM_WORDS) {
          runtimeError = `数据内存访问越界：0x${(addr >>> 0).toString(16)}（允许范围 0x00 ~ 0x${((DMEM_WORDS - 1) * 4).toString(16)}）`;
        } else if (entry.ctrl.memRead) {
          loadVal = nextDmem[wordIdx] | 0;
          memAccess = { addr, value: loadVal, isWrite: false };
        } else {
          nextDmem[wordIdx] = entry.storeVal | 0;
          memAccess = { addr, value: entry.storeVal | 0, isWrite: true };
        }
      }
    }

    nextMemWb = {
      ...entry,
      wbValue: entry.ctrl.memRead ? loadVal : entry.aluResult,
    };
  }

  // Stage 3: EX (with Forwarding)
  let nextExMem: PipeEntry | null = null;
  let forwardA: ForwardSource = "NONE";
  let forwardB: ForwardSource = "NONE";
  let forwardAReg: number | null = null;
  let forwardBReg: number | null = null;
  let branchTaken = false;
  let branchTarget: number | null = null;

  if (prev.idEx) {
    recordGantt(ganttMap, prev.idEx, cycle, "EX");
    const entry = prev.idEx;
    let opA = entry.rs1Val;
    let opB = entry.rs2Val;

    if (state.forwardingEnabled) {
      // Forward A (rs1)
      if (entry.ctrl.readsRs1 && entry.insn.rs1 !== 0) {
        if (
          prev.exMem &&
          prev.exMem.ctrl.regWrite &&
          !prev.exMem.ctrl.memRead &&
          prev.exMem.insn.rd === entry.insn.rs1
        ) {
          opA = prev.exMem.aluResult;
          forwardA = "EX_MEM";
          forwardAReg = entry.insn.rs1;
          exToExCount += 1;
          events.push({
            cycle,
            type: "forward-ex-ex",
            reg: entry.insn.rs1,
            detail: `EX→EX 前递 ${regName(entry.insn.rs1)} = ${opA}（${prev.exMem.insn.text} → ${entry.insn.text}）`,
          });
        } else if (
          prev.memWb &&
          prev.memWb.ctrl.regWrite &&
          prev.memWb.insn.rd === entry.insn.rs1
        ) {
          opA = prev.memWb.wbValue;
          forwardA = "MEM_WB";
          forwardAReg = entry.insn.rs1;
          memToExCount += 1;
          events.push({
            cycle,
            type: "forward-mem-ex",
            reg: entry.insn.rs1,
            detail: `MEM→EX 前递 ${regName(entry.insn.rs1)} = ${opA}（${prev.memWb.insn.text} → ${entry.insn.text}）`,
          });
        }
      }

      // Forward B (rs2) — includes sw store-data forwarding!
      if (entry.ctrl.readsRs2 && entry.insn.rs2 !== 0) {
        if (
          prev.exMem &&
          prev.exMem.ctrl.regWrite &&
          !prev.exMem.ctrl.memRead &&
          prev.exMem.insn.rd === entry.insn.rs2
        ) {
          opB = prev.exMem.aluResult;
          forwardB = "EX_MEM";
          forwardBReg = entry.insn.rs2;
          exToExCount += 1;
          events.push({
            cycle,
            type: "forward-ex-ex",
            reg: entry.insn.rs2,
            detail: `EX→EX 前递 ${regName(entry.insn.rs2)} = ${opB}（${prev.exMem.insn.text} → ${entry.insn.text}）`,
          });
        } else if (
          prev.memWb &&
          prev.memWb.ctrl.regWrite &&
          prev.memWb.insn.rd === entry.insn.rs2
        ) {
          opB = prev.memWb.wbValue;
          forwardB = "MEM_WB";
          forwardBReg = entry.insn.rs2;
          memToExCount += 1;
          events.push({
            cycle,
            type: "forward-mem-ex",
            reg: entry.insn.rs2,
            detail: `MEM→EX 前递 ${regName(entry.insn.rs2)} = ${opB}（${prev.memWb.insn.text} → ${entry.insn.text}）`,
          });
        }
      }
    }

    const aluResult = evalAlu(entry.insn, opA, opB);
    const memAddr = (opA + entry.insn.imm) | 0;
    const storeVal = opB | 0;

    if (entry.ctrl.branch) {
      if (evalBranchTaken(entry.insn, opA, opB)) {
        branchTaken = true;
        branchTarget = entry.insn.targetPc ?? (entry.insn.pc + entry.insn.imm);
      }
    } else if (entry.ctrl.jump) {
      branchTaken = true;
      branchTarget = entry.ctrl.isJalr
        ? (opA + entry.insn.imm) & ~1
        : (entry.insn.targetPc ?? (entry.insn.pc + entry.insn.imm));
    }

    nextExMem = {
      ...entry,
      rs1Val: opA,
      rs2Val: opB,
      aluResult,
      memAddr,
      storeVal,
      wbValue: aluResult,
    };
  }

  // Stage 2: ID / Hazard Control & Stage 1: IF
  let nextPc = prev.pc;
  let nextIfId: PipeEntry | null = null;
  let nextIdEx: PipeEntry | null = null;
  let stalled = false;
  let stallReason: "none" | "load-use" | "data-raw" = "none";
  let flushed = false;
  let nextSeqId = state.nextSeqId;

  if (branchTaken && branchTarget !== null) {
    // Control hazard resolved in EX: flush IF/ID (younger instruction) and redirect PC
    flushed = true;
    flushCycles += 1;
    if (prev.ifId) {
      recordGantt(ganttMap, prev.ifId, cycle, "FLUSH");
    }
    // Also fetch target instruction on the next cycle
    nextPc = branchTarget;
    nextIfId = null;
    nextIdEx = null;
    events.push({
      cycle,
      type: "branch-flush",
      detail: `控制冒险冲刷：跳转至 0x${branchTarget.toString(16)}，丢弃误取指令`,
    });
  } else {
    // Check data / load-use hazards for instruction currently in ID (prev.ifId)
    if (prev.ifId) {
      if (state.forwardingEnabled) {
        if (prev.idEx && prev.idEx.ctrl.memRead && usesReg(prev.ifId, prev.idEx.insn.rd)) {
          stalled = true;
          stallReason = "load-use";
          stallCycles += 1;
          events.push({
            cycle,
            type: "load-use-stall",
            reg: prev.idEx.insn.rd,
            detail: `Load-Use 停顿 1 周期：${prev.idEx.insn.text} → ${prev.ifId.insn.text}（等待 ${regName(prev.idEx.insn.rd)}）`,
          });
        }
      } else {
        const hitEx = prev.idEx && prev.idEx.ctrl.regWrite && usesReg(prev.ifId, prev.idEx.insn.rd);
        const hitMem = prev.exMem && prev.exMem.ctrl.regWrite && usesReg(prev.ifId, prev.exMem.insn.rd);
        if (hitEx || hitMem) {
          const hazardReg = hitEx ? prev.idEx!.insn.rd : prev.exMem!.insn.rd;
          stalled = true;
          stallReason = "data-raw";
          stallCycles += 1;
          events.push({
            cycle,
            type: "data-stall",
            reg: hazardReg,
            detail: `无前递 RAW 停顿：${prev.ifId.insn.text} 等待 ${regName(hazardReg)} 写回`,
          });
        }
      }
    }

    if (stalled) {
      // Freeze PC and IF/ID, inject bubble into ID/EX
      recordGantt(ganttMap, prev.ifId, cycle, "STALL");
      nextPc = prev.pc;
      nextIfId = prev.ifId;
      nextIdEx = null;
    } else {
      // Advance ID -> ID/EX (reads post-WB nextRegs for half-cycle register file bypass)
      if (prev.ifId) {
        recordGantt(ganttMap, prev.ifId, cycle, "ID");
        nextIdEx = {
          ...prev.ifId,
          rs1Val: nextRegs[prev.ifId.insn.rs1] | 0,
          rs2Val: nextRegs[prev.ifId.insn.rs2] | 0,
        };
      }

      // Stage 1: IF
      const fetchIdx = prev.pc >>> 2;
      if (prev.pc >= 0 && (prev.pc & 3) === 0 && fetchIdx < state.instructions.length) {
        const fetched = state.instructions[fetchIdx];
        const seqId = nextSeqId++;
        const newEntry: PipeEntry = {
          seqId,
          insn: fetched,
          ctrl: getControlSignals(fetched),
          rs1Val: 0,
          rs2Val: 0,
          aluResult: 0,
          storeVal: 0,
          wbValue: 0,
          memAddr: 0,
        };
        nextIfId = newEntry;
        nextPc = prev.pc + 4;
        const newRow: GanttRow = {
          seqId,
          pc: fetched.pc,
          text: fetched.text,
          stages: { [cycle]: "IF" },
        };
        ganttList.push(newRow);
        ganttMap.set(seqId, newRow);
      } else {
        nextIfId = null;
        nextPc = prev.pc;
      }
    }
  }

  const pipelineEmpty = !nextIfId && !nextIdEx && !nextExMem && !nextMemWb;
  const pcPastEnd = nextPc < 0 || (nextPc >>> 2) >= state.instructions.length;
  const halted = Boolean(runtimeError) || (pipelineEmpty && pcPastEnd);

  const stagePcMap = buildStagePcMap({
    pc: nextPc,
    ifId: nextIfId,
    idEx: nextIdEx,
    exMem: nextExMem,
    memWb: nextMemWb,
  });

  const nextSnap: PipelineSnapshot = {
    cycle,
    pc: nextPc,
    ifId: nextIfId,
    idEx: nextIdEx,
    exMem: nextExMem,
    memWb: nextMemWb,
    regs: nextRegs,
    prevRegs: prev.regs,
    dmem: nextDmem,
    memAccess,
    forwardA,
    forwardB,
    forwardAReg,
    forwardBReg,
    stalled,
    stallReason,
    flushed,
    branchTaken,
    branchTarget,
    wbReg,
    wbVal,
    retired,
    stallCycles,
    flushCycles,
    exToExCount,
    memToExCount,
    halted,
    runtimeError,
    events,
    stagePcMap,
  };

  return {
    ...state,
    nextSeqId,
    snapshot: nextSnap,
    history: [...state.history, nextSnap],
    ganttRows: ganttList,
    hazardLog: [...state.hazardLog, ...events],
  };
}

export function simulateAll(
  instructions: Instruction[],
  initialMem: number[] = [],
  options: PipelineOptions = { forwardingEnabled: true }
): SimulationState {
  let state = createInitialState(instructions, initialMem, options);
  let guard = 0;
  while (!state.snapshot.halted && !state.snapshot.runtimeError && guard <= state.maxCycles) {
    state = stepCycle(state);
    guard += 1;
  }
  return state;
}
