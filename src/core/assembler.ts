import type { AsmError, AssembleResult, InsnFormat, Instruction, OpCode } from "./types.ts";

export const ABI_NAMES = [
  "zero", "ra", "sp", "gp", "tp", "t0", "t1", "t2",
  "s0", "s1", "a0", "a1", "a2", "a3", "a4", "a5",
  "a6", "a7", "s2", "s3", "s4", "s5", "s6", "s7",
  "s8", "s9", "s10", "s11", "t3", "t4", "t5", "t6",
] as const;

const REG_MAP: Record<string, number> = { fp: 8 };
for (let i = 0; i < 32; i++) {
  REG_MAP[`x${i}`] = i;
  REG_MAP[ABI_NAMES[i]] = i;
}

const R_OPS = new Set<OpCode>(["add", "sub", "and", "or", "xor", "sll", "srl", "sra", "slt", "sltu"]);
const I_ALU_OPS = new Set<OpCode>(["addi", "andi", "ori", "xori", "slti", "sltiu", "slli", "srli", "srai"]);
const B_OPS = new Set<OpCode>(["beq", "bne", "blt", "bge", "bltu", "bgeu"]);

const R_FUNCT: Record<string, { f3: number; f7: number }> = {
  add: { f3: 0, f7: 0x00 },
  sub: { f3: 0, f7: 0x20 },
  sll: { f3: 1, f7: 0x00 },
  slt: { f3: 2, f7: 0x00 },
  sltu: { f3: 3, f7: 0x00 },
  xor: { f3: 4, f7: 0x00 },
  srl: { f3: 5, f7: 0x00 },
  sra: { f3: 5, f7: 0x20 },
  or: { f3: 6, f7: 0x00 },
  and: { f3: 7, f7: 0x00 },
};

const I_FUNCT3: Record<string, number> = {
  addi: 0,
  slli: 1,
  slti: 2,
  sltiu: 3,
  xori: 4,
  srli: 5,
  srai: 5,
  ori: 6,
  andi: 7,
};

const B_FUNCT3: Record<string, number> = {
  beq: 0,
  bne: 1,
  blt: 4,
  bge: 5,
  bltu: 6,
  bgeu: 7,
};

export function regName(idx: number): string {
  return ABI_NAMES[idx] ?? `x${idx}`;
}

function stripComment(line: string): string {
  const idxHash = line.indexOf("#");
  const idxSlash = line.indexOf("//");
  let cut = line.length;
  if (idxHash >= 0) cut = Math.min(cut, idxHash);
  if (idxSlash >= 0) cut = Math.min(cut, idxSlash);
  return line.slice(0, cut).trim();
}

function parseReg(token: string | undefined): number | null {
  if (!token) return null;
  const key = token.trim().toLowerCase();
  return Object.hasOwn(REG_MAP, key) ? REG_MAP[key] : null;
}

function parseImm(token: string | undefined): number | null {
  if (!token) return null;
  const cleaned = token.trim().toLowerCase();
  if (/^[+-]?0x[0-9a-f]+$/.test(cleaned)) {
    const val = Number.parseInt(cleaned, 16);
    return Number.isFinite(val) ? val : null;
  }
  if (/^[+-]?0b[01]+$/.test(cleaned)) {
    const sign = cleaned.startsWith("-") ? -1 : 1;
    const digits = cleaned.replace(/^[+-]?0b/, "");
    return sign * Number.parseInt(digits, 2);
  }
  if (/^[+-]?\d+$/.test(cleaned)) {
    const val = Number.parseInt(cleaned, 10);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

function parseMemOperand(token: string | undefined): { imm: number; rs1: number } | null {
  if (!token) return null;
  const m = token.trim().match(/^([+-]?(?:0x[0-9a-fA-F]+|\d+))?\s*\(\s*([a-zA-Z0-9]+)\s*\)$/);
  if (!m) return null;
  const imm = m[1] ? parseImm(m[1]) : 0;
  const rs1 = parseReg(m[2]);
  if (imm === null || rs1 === null) return null;
  return { imm, rs1 };
}

function splitOperands(rest: string): string[] {
  if (!rest.trim()) return [];
  return rest.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
}

function encodeR(op: OpCode, rd: number, rs1: number, rs2: number): number {
  const { f3, f7 } = R_FUNCT[op];
  return ((f7 << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | 0x33) >>> 0;
}

function encodeI(opcode: number, f3: number, rd: number, rs1: number, imm: number): number {
  const imm12 = imm & 0xfff;
  return ((imm12 << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | opcode) >>> 0;
}

function encodeS(f3: number, rs1: number, rs2: number, imm: number): number {
  const imm12 = imm & 0xfff;
  const hi = (imm12 >>> 5) & 0x7f;
  const lo = imm12 & 0x1f;
  return ((hi << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | (lo << 7) | 0x23) >>> 0;
}

function encodeB(op: OpCode, rs1: number, rs2: number, offset: number): number {
  const f3 = B_FUNCT3[op];
  const imm13 = offset & 0x1fff;
  const b12 = (imm13 >>> 12) & 0x1;
  const b10_5 = (imm13 >>> 5) & 0x3f;
  const b4_1 = (imm13 >>> 1) & 0xf;
  const b11 = (imm13 >>> 11) & 0x1;
  return ((b12 << 31) | (b10_5 << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | (b4_1 << 8) | (b11 << 7) | 0x63) >>> 0;
}

function encodeU(rd: number, imm20: number): number {
  return (((imm20 & 0xfffff) << 12) | (rd << 7) | 0x37) >>> 0;
}

function encodeJ(rd: number, offset: number): number {
  const imm21 = offset & 0x1fffff;
  const b20 = (imm21 >>> 20) & 0x1;
  const b10_1 = (imm21 >>> 1) & 0x3ff;
  const b11 = (imm21 >>> 11) & 0x1;
  const b19_12 = (imm21 >>> 12) & 0xff;
  return ((b20 << 31) | (b10_1 << 21) | (b11 << 20) | (b19_12 << 12) | (rd << 7) | 0x6f) >>> 0;
}

function formatHex(val: number): string {
  return `0x${(val >>> 0).toString(16).padStart(8, "0")}`;
}

export function formatMachineCode(code: number): string {
  return formatHex(code);
}

interface RawStmt {
  line: number;
  raw: string;
  stmt: string;
}

export function assemble(source: string): AssembleResult {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const errors: AsmError[] = [];
  const labels: Record<string, number> = {};
  const statements: RawStmt[] = [];

  // Pass 1: collect labels & normalized statements
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    let body = stripComment(lines[i]);
    if (!body) continue;

    while (true) {
      const m = body.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
      if (!m) break;
      const lbl = m[1];
      if (Object.hasOwn(labels, lbl)) {
        errors.push({ line: lineNo, message: `重复定义标签 '${lbl}'` });
      } else {
        labels[lbl] = statements.length * 4;
      }
      body = m[2].trim();
      if (!body) break;
    }

    if (body) {
      statements.push({ line: lineNo, raw: lines[i].trim(), stmt: body });
    }
  }

  // Pass 2: parse & encode RV32I instructions
  const instructions: Instruction[] = [];

  for (let idx = 0; idx < statements.length; idx++) {
    const { line, raw, stmt } = statements[idx];
    const pc = idx * 4;
    const m = stmt.match(/^([a-zA-Z]+)\s*(.*)$/);
    if (!m) {
      errors.push({ line, message: `无法识别的指令语法：'${stmt}'` });
      continue;
    }
    const mnemonic = m[1].toLowerCase();
    const ops = splitOperands(m[2]);

    let op: OpCode;
    let format: InsnFormat;
    let rd = 0;
    let rs1 = 0;
    let rs2 = 0;
    let imm = 0;
    let machineCode = 0;
    let targetPc: number | undefined;
    let displayText = "";

    // Expand common pseudo-instructions cleanly
    if (mnemonic === "nop") {
      if (ops.length !== 0) {
        errors.push({ line, message: "nop 不接受操作数" });
        continue;
      }
      op = "addi";
      format = "I";
      rd = 0; rs1 = 0; imm = 0;
      machineCode = encodeI(0x13, 0, 0, 0, 0);
      displayText = "nop";
    } else if (mnemonic === "mv") {
      if (ops.length !== 2) {
        errors.push({ line, message: "mv 需要 2 个操作数：mv rd, rs" });
        continue;
      }
      const d = parseReg(ops[0]);
      const s = parseReg(ops[1]);
      if (d === null || s === null) {
        errors.push({ line, message: `无效寄存器：'${stmt}'` });
        continue;
      }
      op = "addi";
      format = "I";
      rd = d; rs1 = s; imm = 0;
      machineCode = encodeI(0x13, 0, rd, rs1, 0);
      displayText = `mv ${regName(rd)}, ${regName(rs1)}`;
    } else if (mnemonic === "li") {
      if (ops.length !== 2) {
        errors.push({ line, message: "li 需要 2 个操作数：li rd, imm" });
        continue;
      }
      const d = parseReg(ops[0]);
      const v = parseImm(ops[1]);
      if (d === null || v === null) {
        errors.push({ line, message: `无效操作数：'${stmt}'` });
        continue;
      }
      if (v < -2048 || v > 2047) {
        errors.push({ line, message: `li 立即数超出 12 位有符号范围 [-2048, 2047]：${v}（可用 lui 加载高位）` });
        continue;
      }
      op = "addi";
      format = "I";
      rd = d; rs1 = 0; imm = v;
      machineCode = encodeI(0x13, 0, rd, 0, imm);
      displayText = `li ${regName(rd)}, ${imm}`;
    } else if (mnemonic === "j") {
      if (ops.length !== 1) {
        errors.push({ line, message: "j 需要 1 个目标标签或偏移：j label" });
        continue;
      }
      const lbl = ops[0];
      let offset: number | null = null;
      if (Object.hasOwn(labels, lbl)) {
        offset = labels[lbl] - pc;
        targetPc = labels[lbl];
      } else {
        offset = parseImm(lbl);
        if (offset !== null) targetPc = pc + offset;
      }
      if (offset === null) {
        errors.push({ line, message: `未定义标签 '${lbl}'` });
        continue;
      }
      if ((offset & 1) !== 0 || offset < -1048576 || offset > 1048574) {
        errors.push({ line, message: `j 跳转偏移无效或越界：${offset}` });
        continue;
      }
      op = "jal";
      format = "J";
      rd = 0; imm = offset;
      machineCode = encodeJ(0, offset);
      displayText = Object.hasOwn(labels, lbl) ? `j ${lbl}` : `j ${offset}`;
    } else if (mnemonic === "ret") {
      if (ops.length !== 0) {
        errors.push({ line, message: "ret 不接受操作数" });
        continue;
      }
      op = "jalr";
      format = "I";
      rd = 0; rs1 = 1; imm = 0;
      machineCode = encodeI(0x67, 0, 0, 1, 0);
      displayText = "ret";
    } else if (R_OPS.has(mnemonic as OpCode)) {
      if (ops.length !== 3) {
        errors.push({ line, message: `${mnemonic} 需要 3 个寄存器操作数：${mnemonic} rd, rs1, rs2` });
        continue;
      }
      const d = parseReg(ops[0]);
      const s1 = parseReg(ops[1]);
      const s2 = parseReg(ops[2]);
      if (d === null || s1 === null || s2 === null) {
        errors.push({ line, message: `无效寄存器：'${stmt}'` });
        continue;
      }
      op = mnemonic as OpCode;
      format = "R";
      rd = d; rs1 = s1; rs2 = s2;
      machineCode = encodeR(op, rd, rs1, rs2);
      displayText = `${op} ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}`;
    } else if (I_ALU_OPS.has(mnemonic as OpCode)) {
      if (ops.length !== 3) {
        errors.push({ line, message: `${mnemonic} 需要 3 个操作数：${mnemonic} rd, rs1, imm` });
        continue;
      }
      const d = parseReg(ops[0]);
      const s1 = parseReg(ops[1]);
      const v = parseImm(ops[2]);
      if (d === null || s1 === null || v === null) {
        errors.push({ line, message: `无效操作数：'${stmt}'` });
        continue;
      }
      op = mnemonic as OpCode;
      const isShift = op === "slli" || op === "srli" || op === "srai";
      if (isShift && (v < 0 || v > 31)) {
        errors.push({ line, message: `${op} 移位量必须在 [0, 31] 内：${v}` });
        continue;
      }
      if (!isShift && (v < -2048 || v > 2047)) {
        errors.push({ line, message: `${op} 立即数超出 12 位有符号范围 [-2048, 2047]：${v}` });
        continue;
      }
      format = "I";
      rd = d; rs1 = s1; imm = v;
      const shiftEnc = op === "srai" ? (0x400 | (imm & 0x1f)) : isShift ? (imm & 0x1f) : imm;
      machineCode = encodeI(0x13, I_FUNCT3[op], rd, rs1, shiftEnc);
      displayText = `${op} ${regName(rd)}, ${regName(rs1)}, ${imm}`;
    } else if (mnemonic === "lw") {
      if (ops.length !== 2) {
        errors.push({ line, message: "lw 需要 2 个操作数：lw rd, imm(rs1)" });
        continue;
      }
      const d = parseReg(ops[0]);
      const mem = parseMemOperand(ops[1]);
      if (d === null || !mem) {
        errors.push({ line, message: `无效 lw 操作数：'${stmt}'` });
        continue;
      }
      if (mem.imm < -2048 || mem.imm > 2047) {
        errors.push({ line, message: `lw 偏移超出 [-2048, 2047]：${mem.imm}` });
        continue;
      }
      op = "lw";
      format = "I";
      rd = d; rs1 = mem.rs1; imm = mem.imm;
      machineCode = encodeI(0x03, 2, rd, rs1, imm);
      displayText = `lw ${regName(rd)}, ${imm}(${regName(rs1)})`;
    } else if (mnemonic === "sw") {
      if (ops.length !== 2) {
        errors.push({ line, message: "sw 需要 2 个操作数：sw rs2, imm(rs1)" });
        continue;
      }
      const s2 = parseReg(ops[0]);
      const mem = parseMemOperand(ops[1]);
      if (s2 === null || !mem) {
        errors.push({ line, message: `无效 sw 操作数：'${stmt}'` });
        continue;
      }
      if (mem.imm < -2048 || mem.imm > 2047) {
        errors.push({ line, message: `sw 偏移超出 [-2048, 2047]：${mem.imm}` });
        continue;
      }
      op = "sw";
      format = "S";
      rs1 = mem.rs1; rs2 = s2; imm = mem.imm;
      machineCode = encodeS(2, rs1, rs2, imm);
      displayText = `sw ${regName(rs2)}, ${imm}(${regName(rs1)})`;
    } else if (B_OPS.has(mnemonic as OpCode)) {
      if (ops.length !== 3) {
        errors.push({ line, message: `${mnemonic} 需要 3 个操作数：${mnemonic} rs1, rs2, label` });
        continue;
      }
      const s1 = parseReg(ops[0]);
      const s2 = parseReg(ops[1]);
      const lbl = ops[2];
      if (s1 === null || s2 === null) {
        errors.push({ line, message: `无效寄存器：'${stmt}'` });
        continue;
      }
      let offset: number | null = null;
      if (Object.hasOwn(labels, lbl)) {
        offset = labels[lbl] - pc;
        targetPc = labels[lbl];
      } else {
        offset = parseImm(lbl);
        if (offset !== null) targetPc = pc + offset;
      }
      if (offset === null) {
        errors.push({ line, message: `未定义标签 '${lbl}'` });
        continue;
      }
      if ((offset & 1) !== 0 || offset < -4096 || offset > 4094) {
        errors.push({ line, message: `分支偏移无效或越界：${offset}` });
        continue;
      }
      op = mnemonic as OpCode;
      format = "B";
      rs1 = s1; rs2 = s2; imm = offset;
      machineCode = encodeB(op, rs1, rs2, offset);
      displayText = `${op} ${regName(rs1)}, ${regName(rs2)}, ${Object.hasOwn(labels, lbl) ? lbl : offset}`;
    } else if (mnemonic === "jal") {
      let d = 1;
      let lbl: string;
      if (ops.length === 1) {
        lbl = ops[0];
      } else if (ops.length === 2) {
        const parsedD = parseReg(ops[0]);
        if (parsedD === null) {
          errors.push({ line, message: `无效寄存器：'${ops[0]}'` });
          continue;
        }
        d = parsedD;
        lbl = ops[1];
      } else {
        errors.push({ line, message: "jal 格式：jal rd, label 或 jal label" });
        continue;
      }
      let offset: number | null = null;
      if (Object.hasOwn(labels, lbl)) {
        offset = labels[lbl] - pc;
        targetPc = labels[lbl];
      } else {
        offset = parseImm(lbl);
        if (offset !== null) targetPc = pc + offset;
      }
      if (offset === null) {
        errors.push({ line, message: `未定义标签 '${lbl}'` });
        continue;
      }
      if ((offset & 1) !== 0 || offset < -1048576 || offset > 1048574) {
        errors.push({ line, message: `jal 跳转偏移无效或越界：${offset}` });
        continue;
      }
      op = "jal";
      format = "J";
      rd = d; imm = offset;
      machineCode = encodeJ(rd, offset);
      displayText = `jal ${regName(rd)}, ${Object.hasOwn(labels, lbl) ? lbl : offset}`;
    } else if (mnemonic === "jalr") {
      if (ops.length === 2) {
        const d = parseReg(ops[0]);
        const mem = parseMemOperand(ops[1]);
        if (d === null || !mem) {
          errors.push({ line, message: `无效 jalr 操作数：'${stmt}'` });
          continue;
        }
        rd = d; rs1 = mem.rs1; imm = mem.imm;
      } else if (ops.length === 3) {
        const d = parseReg(ops[0]);
        const s1 = parseReg(ops[1]);
        const v = parseImm(ops[2]);
        if (d === null || s1 === null || v === null) {
          errors.push({ line, message: `无效 jalr 操作数：'${stmt}'` });
          continue;
        }
        rd = d; rs1 = s1; imm = v;
      } else {
        errors.push({ line, message: "jalr 格式：jalr rd, imm(rs1) 或 jalr rd, rs1, imm" });
        continue;
      }
      if (imm < -2048 || imm > 2047) {
        errors.push({ line, message: `jalr 偏移超出 [-2048, 2047]：${imm}` });
        continue;
      }
      op = "jalr";
      format = "I";
      machineCode = encodeI(0x67, 0, rd, rs1, imm);
      displayText = `jalr ${regName(rd)}, ${imm}(${regName(rs1)})`;
    } else if (mnemonic === "lui") {
      if (ops.length !== 2) {
        errors.push({ line, message: "lui 需要 2 个操作数：lui rd, imm20" });
        continue;
      }
      const d = parseReg(ops[0]);
      const v = parseImm(ops[1]);
      if (d === null || v === null) {
        errors.push({ line, message: `无效 lui 操作数：'${stmt}'` });
        continue;
      }
      if (v < 0 || v > 0xfffff) {
        errors.push({ line, message: `lui 立即数必须在 [0, 0xfffff] 内：${v}` });
        continue;
      }
      op = "lui";
      format = "U";
      rd = d; imm = v;
      machineCode = encodeU(rd, imm);
      displayText = `lui ${regName(rd)}, 0x${imm.toString(16)}`;
    } else {
      errors.push({ line, message: `不支持的 RV32I 指令：'${mnemonic}'` });
      continue;
    }

    instructions.push({
      pc,
      line,
      raw,
      text: displayText,
      op,
      format,
      rd,
      rs1,
      rs2,
      imm,
      machineCode,
      targetPc,
    });
  }

  return { instructions, labels, errors };
}
