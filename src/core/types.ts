export type OpCode =
  | "add"
  | "sub"
  | "and"
  | "or"
  | "xor"
  | "sll"
  | "srl"
  | "sra"
  | "slt"
  | "sltu"
  | "addi"
  | "andi"
  | "ori"
  | "xori"
  | "slti"
  | "sltiu"
  | "slli"
  | "srli"
  | "srai"
  | "lw"
  | "sw"
  | "beq"
  | "bne"
  | "blt"
  | "bge"
  | "bltu"
  | "bgeu"
  | "jal"
  | "jalr"
  | "lui";

export type InsnFormat = "R" | "I" | "S" | "B" | "U" | "J";

export interface Instruction {
  pc: number;
  line: number;
  raw: string;
  text: string;
  op: OpCode;
  format: InsnFormat;
  rd: number;
  rs1: number;
  rs2: number;
  imm: number;
  machineCode: number;
  targetPc?: number;
}

export interface AsmError {
  line: number;
  message: string;
}

export interface AssembleResult {
  instructions: Instruction[];
  labels: Record<string, number>;
  errors: AsmError[];
}

export type PipelineStage = "IF" | "ID" | "EX" | "MEM" | "WB";
export type StageEvent = PipelineStage | "STALL" | "FLUSH";
export type ForwardSource = "NONE" | "EX_MEM" | "MEM_WB";

export interface ControlSignals {
  regWrite: boolean;
  memRead: boolean;
  memWrite: boolean;
  branch: boolean;
  jump: boolean;
  isJalr: boolean;
  readsRs1: boolean;
  readsRs2: boolean;
}

export interface PipeEntry {
  seqId: number;
  insn: Instruction;
  ctrl: ControlSignals;
  rs1Val: number;
  rs2Val: number;
  aluResult: number;
  storeVal: number;
  wbValue: number;
  memAddr: number;
}

export interface HazardEvent {
  cycle: number;
  type: "forward-ex-ex" | "forward-mem-ex" | "load-use-stall" | "data-stall" | "branch-flush";
  detail: string;
  reg?: number;
}

export interface MemAccessInfo {
  addr: number;
  value: number;
  isWrite: boolean;
}

export interface PipelineOptions {
  forwardingEnabled: boolean;
  maxCycles?: number;
}

export interface GanttRow {
  seqId: number;
  pc: number;
  text: string;
  stages: Record<number, StageEvent>;
}

export interface PipelineSnapshot {
  cycle: number;
  pc: number;
  ifId: PipeEntry | null;
  idEx: PipeEntry | null;
  exMem: PipeEntry | null;
  memWb: PipeEntry | null;
  regs: number[];
  prevRegs: number[];
  dmem: number[];
  memAccess: MemAccessInfo | null;
  forwardA: ForwardSource;
  forwardB: ForwardSource;
  forwardAReg: number | null;
  forwardBReg: number | null;
  stalled: boolean;
  stallReason: "none" | "load-use" | "data-raw";
  flushed: boolean;
  branchTaken: boolean;
  branchTarget: number | null;
  wbReg: number | null;
  wbVal: number | null;
  retired: number;
  stallCycles: number;
  flushCycles: number;
  exToExCount: number;
  memToExCount: number;
  halted: boolean;
  runtimeError: string | null;
  events: HazardEvent[];
  stagePcMap: Partial<Record<PipelineStage, number>>;
}

export interface SimulationState {
  instructions: Instruction[];
  forwardingEnabled: boolean;
  maxCycles: number;
  nextSeqId: number;
  snapshot: PipelineSnapshot;
  history: PipelineSnapshot[];
  ganttRows: GanttRow[];
  hazardLog: HazardEvent[];
}
