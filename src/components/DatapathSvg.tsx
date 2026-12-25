import { regName } from "../core/assembler.ts";
import type { PipeEntry, PipelineSnapshot } from "../core/types.ts";

interface DatapathSvgProps {
  snapshot: PipelineSnapshot;
  forwardingEnabled: boolean;
}

function stageLabel(entry: PipeEntry | null, emptyText: string): string {
  return entry ? entry.insn.text : emptyText;
}

export default function DatapathSvg({ snapshot, forwardingEnabled }: DatapathSvgProps) {
  const stages = [
    {
      id: "IF",
      title: "IF · 取指",
      x: 112,
      sub: snapshot.ifId ? `PC 0x${snapshot.ifId.insn.pc.toString(16).padStart(2, "0")}` : "空闲 / 排空",
      text: stageLabel(snapshot.ifId, "—"),
      active: Boolean(snapshot.ifId),
      accent: snapshot.flushed ? "#f87171" : "#f97316",
      badge: snapshot.stalled ? "STALL" : snapshot.flushed ? "FLUSH" : "",
    },
    {
      id: "ID",
      title: "ID · 译码",
      x: 286,
      sub: snapshot.idEx
        ? `rs1:${regName(snapshot.idEx.insn.rs1)} rs2:${regName(snapshot.idEx.insn.rs2)}`
        : snapshot.stalled
          ? "注入气泡 (Bubble)"
          : "空闲 / 气泡",
      text: stageLabel(snapshot.idEx, snapshot.stalled ? "bubble" : "—"),
      active: Boolean(snapshot.idEx),
      accent: snapshot.stalled ? "#facc15" : "#38bdf8",
      badge: snapshot.stalled ? "BUBBLE" : "",
    },
    {
      id: "EX",
      title: "EX · 执行",
      x: 460,
      sub: snapshot.exMem
        ? `ALU = ${snapshot.exMem.aluResult}`
        : "空闲 / 气泡",
      text: stageLabel(snapshot.exMem, "—"),
      active: Boolean(snapshot.exMem),
      accent: snapshot.branchTaken ? "#f87171" : "#f97316",
      badge: snapshot.branchTaken ? "TAKEN" : "",
    },
    {
      id: "MEM",
      title: "MEM · 访存",
      x: 634,
      sub: snapshot.memAccess
        ? `${snapshot.memAccess.isWrite ? "SW" : "LW"} [0x${snapshot.memAccess.addr.toString(16)}]=${snapshot.memAccess.value}`
        : snapshot.memWb
          ? `WB=${snapshot.memWb.wbValue}`
          : "空闲 / 气泡",
      text: stageLabel(snapshot.memWb, "—"),
      active: Boolean(snapshot.memWb),
      accent: snapshot.memAccess ? "#38bdf8" : "#34d399",
      badge: snapshot.memAccess ? (snapshot.memAccess.isWrite ? "ST" : "LD") : "",
    },
    {
      id: "WB",
      title: "WB · 写回",
      x: 808,
      sub:
        snapshot.wbReg !== null
          ? `${regName(snapshot.wbReg)} ← ${snapshot.wbVal}`
          : "无写回",
      text:
        snapshot.wbReg !== null
          ? `${regName(snapshot.wbReg)} = ${snapshot.wbVal}`
          : "—",
      active: snapshot.wbReg !== null,
      accent: "#34d399",
      badge: snapshot.wbReg !== null ? "WE" : "",
    },
  ];

  const exToExActive =
    forwardingEnabled && (snapshot.forwardA === "EX_MEM" || snapshot.forwardB === "EX_MEM");
  const memToExActive =
    forwardingEnabled && (snapshot.forwardA === "MEM_WB" || snapshot.forwardB === "MEM_WB");

  const exRegs = [
    snapshot.forwardA === "EX_MEM" && snapshot.forwardAReg !== null ? regName(snapshot.forwardAReg) : null,
    snapshot.forwardB === "EX_MEM" && snapshot.forwardBReg !== null ? regName(snapshot.forwardBReg) : null,
  ].filter(Boolean);

  const memRegs = [
    snapshot.forwardA === "MEM_WB" && snapshot.forwardAReg !== null ? regName(snapshot.forwardAReg) : null,
    snapshot.forwardB === "MEM_WB" && snapshot.forwardBReg !== null ? regName(snapshot.forwardBReg) : null,
  ].filter(Boolean);

  return (
    <div className="datapath-wrap">
      <svg
        viewBox="0 0 960 228"
        className="datapath-svg"
        role="img"
        aria-label="RISC-V 五级流水线数据通路与前递示意"
      >
        <defs>
          <marker id="arrow-base" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--line-strong)" />
          </marker>
          <marker id="arrow-ex" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
          </marker>
          <marker id="arrow-mem" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
          </marker>
          <marker id="arrow-flush" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#f87171" />
          </marker>
        </defs>

        {/* PC box */}
        <g transform="translate(18, 72)">
          <rect
            width="70"
            height="72"
            rx="12"
            fill="var(--surface-2)"
            stroke={snapshot.stalled ? "#facc15" : "var(--accent)"}
            strokeWidth="1.6"
          />
          <text x="35" y="24" textAnchor="middle" fill="var(--muted)" fontSize="10" fontWeight="700">
            PC
          </text>
          <text x="35" y="46" textAnchor="middle" fill="var(--text)" fontSize="13" fontWeight="800" className="mono">
            0x{snapshot.pc.toString(16).padStart(2, "0")}
          </text>
          <text x="35" y="61" textAnchor="middle" fill={snapshot.stalled ? "#facc15" : "var(--accent)"} fontSize="9" fontWeight="700">
            {snapshot.stalled ? "HOLD" : snapshot.flushed ? "REDIRECT" : "+4"}
          </text>
        </g>

        {/* Pipeline connector arrows */}
        {[88, 252, 426, 600, 774].map((x1, idx) => {
          const x2 = idx === 0 ? 112 : x1 + 34;
          return (
            <line
              key={idx}
              x1={x1}
              y1={108}
              x2={x2}
              y2={108}
              stroke="var(--line-strong)"
              strokeWidth="2"
              markerEnd="url(#arrow-base)"
            />
          );
        })}

        {/* Forwarding Arc: EX/MEM -> EX (top, Emerald) */}
        <path
          d="M 616 70 C 616 26, 512 26, 512 70"
          fill="none"
          stroke={exToExActive ? "#34d399" : "var(--line)"}
          strokeWidth={exToExActive ? "3" : "1.5"}
          strokeDasharray={exToExActive ? undefined : "5 5"}
          markerEnd={exToExActive ? "url(#arrow-ex)" : undefined}
          opacity={forwardingEnabled ? (exToExActive ? 1 : 0.45) : 0.14}
        />
        <rect
          x="505"
          y="10"
          width="118"
          height="20"
          rx="10"
          fill={exToExActive ? "rgba(52,211,153,0.18)" : "var(--surface-2)"}
          stroke={exToExActive ? "#34d399" : "var(--line)"}
          opacity={forwardingEnabled ? 1 : 0.35}
        />
        <text
          x="564"
          y="24"
          textAnchor="middle"
          fill={exToExActive ? "#34d399" : "var(--muted)"}
          fontSize="10"
          fontWeight="700"
          className="mono"
        >
          {exToExActive ? `EX→EX (${exRegs.join(",")})` : "EX→EX Bypass"}
        </text>

        {/* Forwarding Arc: MEM/WB -> EX (bottom, Cyan) */}
        <path
          d="M 792 146 C 792 198, 528 198, 528 146"
          fill="none"
          stroke={memToExActive ? "#38bdf8" : "var(--line)"}
          strokeWidth={memToExActive ? "3" : "1.5"}
          strokeDasharray={memToExActive ? undefined : "5 5"}
          markerEnd={memToExActive ? "url(#arrow-mem)" : undefined}
          opacity={forwardingEnabled ? (memToExActive ? 1 : 0.45) : 0.14}
        />
        <rect
          x="592"
          y="194"
          width="136"
          height="20"
          rx="10"
          fill={memToExActive ? "rgba(56,189,248,0.18)" : "var(--surface-2)"}
          stroke={memToExActive ? "#38bdf8" : "var(--line)"}
          opacity={forwardingEnabled ? 1 : 0.35}
        />
        <text
          x="660"
          y="208"
          textAnchor="middle"
          fill={memToExActive ? "#38bdf8" : "var(--muted)"}
          fontSize="10"
          fontWeight="700"
          className="mono"
        >
          {memToExActive ? `MEM→EX (${memRegs.join(",")})` : "MEM→EX Bypass"}
        </text>

        {/* Branch Flush Arc: EX -> PC */}
        {snapshot.branchTaken && (
          <>
            <path
              d="M 488 70 C 420 14, 53 14, 53 70"
              fill="none"
              stroke="#f87171"
              strokeWidth="2.4"
              markerEnd="url(#arrow-flush)"
            />
            <rect x="200" y="10" width="150" height="20" rx="10" fill="rgba(248,113,113,0.18)" stroke="#f87171" />
            <text x="275" y="24" textAnchor="middle" fill="#f87171" fontSize="10" fontWeight="700" className="mono">
              FLUSH → 0x{(snapshot.branchTarget ?? 0).toString(16)}
            </text>
          </>
        )}

        {/* Stage Cards */}
        {stages.map((st) => (
          <g key={st.id} transform={`translate(${st.x}, 72)`}>
            <rect
              width="140"
              height="72"
              rx="14"
              fill={st.active ? "var(--surface-2)" : "var(--surface-1)"}
              stroke={st.active ? st.accent : "var(--line)"}
              strokeWidth={st.active ? "1.8" : "1.2"}
              opacity={st.active || st.badge ? 1 : 0.72}
            />
            <text x="12" y="21" fill={st.active ? st.accent : "var(--muted)"} fontSize="10.5" fontWeight="800">
              {st.title}
            </text>
            {st.badge && (
              <g transform="translate(86, 8)">
                <rect width="46" height="17" rx="8.5" fill={st.accent} opacity="0.2" />
                <text x="23" y="12" textAnchor="middle" fill={st.accent} fontSize="9" fontWeight="800" className="mono">
                  {st.badge}
                </text>
              </g>
            )}
            <text x="12" y="44" fill="var(--text)" fontSize="12" fontWeight="700" className="mono">
              {st.text.length > 16 ? `${st.text.slice(0, 15)}…` : st.text}
            </text>
            <text x="12" y="61" fill="var(--muted)" fontSize="9.8" className="mono">
              {st.sub.length > 21 ? `${st.sub.slice(0, 20)}…` : st.sub}
            </text>
          </g>
        ))}

        {/* Footer legend inside SVG */}
        <text x="18" y="210" fill="var(--muted)" fontSize="10" className="mono">
          Forwarding: {forwardingEnabled ? "ON (EX→EX & MEM→EX)" : "OFF (Stall on RAW)"}
          {"  ·  "}
          Cycle {snapshot.cycle}
          {snapshot.halted ? " · HALTED" : ""}
        </text>
      </svg>
    </div>
  );
}
