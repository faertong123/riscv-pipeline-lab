import { PlayCircle, AlertTriangle } from "lucide-react";
import { formatMachineCode } from "../core/assembler.ts";
import type { AsmError, Instruction, PipelineStage } from "../core/types.ts";

interface AsmEditorProps {
  code: string;
  onChange: (next: string) => void;
  instructions: Instruction[];
  errors: AsmError[];
  stagePcMap: Partial<Record<PipelineStage, number>>;
  onAssemble: () => void;
}

const STAGE_ORDER: PipelineStage[] = ["IF", "ID", "EX", "MEM", "WB"];

export default function AsmEditor({
  code,
  onChange,
  instructions,
  errors,
  stagePcMap,
  onAssemble,
}: AsmEditorProps) {
  const pcToStages = new Map<number, PipelineStage[]>();
  for (const st of STAGE_ORDER) {
    const pc = stagePcMap[st];
    if (pc !== undefined) {
      const list = pcToStages.get(pc) ?? [];
      list.push(st);
      pcToStages.set(pc, list);
    }
  }

  return (
    <section className="card editor-card">
      <div className="card-head">
        <div>
          <h3>RV32I 汇编编辑器</h3>
          <p className="card-sub">支持 R/I/S/B/U/J、lw/sw、jal/ret 及 nop/mv/li/j 伪指令</p>
        </div>
        <button type="button" className="btn primary sm" onClick={onAssemble}>
          <PlayCircle size={14} />
          重新汇编
        </button>
      </div>

      {errors.length > 0 && (
        <div className="error-box">
          <div className="error-title">
            <AlertTriangle size={14} />
            发现 {errors.length} 处汇编错误：
          </div>
          <ul>
            {errors.slice(0, 6).map((err, i) => (
              <li key={i} className="mono">
                第 {err.line} 行：{err.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <textarea
        className="asm-textarea mono"
        value={code}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        aria-label="RISC-V assembly source code"
      />

      <div className="insn-list-head mono">
        <span>PC</span>
        <span>机器码</span>
        <span>反汇编</span>
        <span>当前阶段</span>
      </div>
      <div className="insn-list">
        {instructions.map((insn) => {
          const active = pcToStages.get(insn.pc) ?? [];
          return (
            <div key={insn.pc} className={`insn-row mono ${active.length > 0 ? "active" : ""}`}>
              <span className="insn-pc">0x{insn.pc.toString(16).padStart(2, "0")}</span>
              <span className="insn-hex">{formatMachineCode(insn.machineCode)}</span>
              <span className="insn-text" title={insn.text}>{insn.text}</span>
              <span className="insn-badges">
                {active.map((st) => (
                  <span key={st} className={`stage-pill st-${st.toLowerCase()}`}>
                    {st}
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
