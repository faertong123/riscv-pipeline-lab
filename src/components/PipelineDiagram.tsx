import type { GanttRow, StageEvent } from "../core/types.ts";

interface PipelineDiagramProps {
  rows: GanttRow[];
  totalCycles: number;
  currentCycle: number;
  onSelectCycle: (cycle: number) => void;
}

const STAGE_CLASS: Record<StageEvent, string> = {
  IF: "st-if",
  ID: "st-id",
  EX: "st-ex",
  MEM: "st-mem",
  WB: "st-wb",
  STALL: "st-stall",
  FLUSH: "st-flush",
};

export default function PipelineDiagram({
  rows,
  totalCycles,
  currentCycle,
  onSelectCycle,
}: PipelineDiagramProps) {
  if (rows.length === 0 || totalCycles === 0) {
    return (
      <div className="empty-box">
        点击上方 <strong>Step</strong>、<strong>Play</strong> 或 <strong>Run</strong> 开始单周期步进，此处将实时绘制时空甘特图（Space-Time Diagram）。
      </div>
    );
  }

  const cycles = Array.from({ length: totalCycles }, (_, i) => i + 1);
  const visibleRows = rows.slice(-48);

  return (
    <div className="gantt-scroll">
      <table className="gantt-table mono">
        <thead>
          <tr>
            <th className="gantt-sticky-col">指令 (PC)</th>
            {cycles.map((c) => (
              <th
                key={c}
                className={`gantt-cycle-th ${c === currentCycle ? "current" : ""}`}
                onClick={() => onSelectCycle(c)}
                title={`跳转到第 ${c} 周期`}
              >
                C{c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => (
            <tr key={row.seqId}>
              <td className="gantt-sticky-col" title={row.text}>
                <span className="gantt-pc">0x{row.pc.toString(16).padStart(2, "0")}</span>{" "}
                <span className="gantt-text">{row.text}</span>
              </td>
              {cycles.map((c) => {
                const ev = row.stages[c];
                return (
                  <td
                    key={c}
                    className={`gantt-cell ${c === currentCycle ? "col-current" : ""}`}
                    onClick={() => onSelectCycle(c)}
                  >
                    {ev ? <span className={`stage-pill ${STAGE_CLASS[ev]}`}>{ev === "STALL" ? "STL" : ev === "FLUSH" ? "FLS" : ev}</span> : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
