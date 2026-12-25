import { useState } from "react";
import { ABI_NAMES } from "../core/assembler.ts";
import type { HazardEvent, PipelineSnapshot } from "../core/types.ts";

interface StateInspectorProps {
  snapshot: PipelineSnapshot;
  hazardLog: HazardEvent[];
}

type InspectorTab = "regs" | "mem" | "log";

export default function StateInspector({ snapshot, hazardLog }: StateInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>("regs");

  const memAccessWord = snapshot.memAccess ? snapshot.memAccess.addr >>> 2 : -1;

  return (
    <section className="card inspector-card">
      <div className="card-head">
        <h3>处理器状态观测</h3>
        <div className="mini-tabs">
          <button
            type="button"
            className={`mini-tab ${tab === "regs" ? "active" : ""}`}
            onClick={() => setTab("regs")}
          >
            寄存器 (32)
          </button>
          <button
            type="button"
            className={`mini-tab ${tab === "mem" ? "active" : ""}`}
            onClick={() => setTab("mem")}
          >
            数据内存 (64W)
          </button>
          <button
            type="button"
            className={`mini-tab ${tab === "log" ? "active" : ""}`}
            onClick={() => setTab("log")}
          >
            冒险日志 ({hazardLog.length})
          </button>
        </div>
      </div>

      {tab === "regs" && (
        <div className="regs-grid mono">
          {snapshot.regs.map((val, idx) => {
            const changed = snapshot.wbReg === idx || val !== snapshot.prevRegs[idx];
            return (
              <div
                key={idx}
                className={`reg-cell ${idx === 0 ? "zero" : ""} ${changed ? "changed" : ""}`}
                title={`x${idx} (${ABI_NAMES[idx]}) = ${val} (0x${(val >>> 0).toString(16).padStart(8, "0")})`}
              >
                <span className="reg-name">
                  {ABI_NAMES[idx]}
                  <small>x{idx}</small>
                </span>
                <span className="reg-val">{val}</span>
                <span className="reg-hex">0x{(val >>> 0).toString(16).padStart(8, "0")}</span>
              </div>
            );
          })}
        </div>
      )}

      {tab === "mem" && (
        <div className="mem-grid mono">
          {snapshot.dmem.map((val, idx) => {
            const addr = idx * 4;
            const isActive = idx === memAccessWord;
            const isWrite = isActive && snapshot.memAccess?.isWrite;
            return (
              <div
                key={idx}
                className={`mem-cell ${val !== 0 ? "nonzero" : ""} ${isActive ? (isWrite ? "mem-write" : "mem-read") : ""}`}
              >
                <span className="mem-addr">0x{addr.toString(16).padStart(2, "0")}</span>
                <span className="mem-val">{val}</span>
                <span className="mem-hex">0x{(val >>> 0).toString(16).padStart(4, "0")}</span>
              </div>
            );
          })}
        </div>
      )}

      {tab === "log" && (
        <div className="hazard-log mono">
          {hazardLog.length === 0 ? (
            <div className="empty-box">暂无前递、停顿或冲刷事件，继续执行查看实时冒险日志。</div>
          ) : (
            [...hazardLog].reverse().slice(0, 60).map((ev, i) => (
              <div key={i} className={`log-item log-${ev.type}`}>
                <span className="log-cycle">C{ev.cycle}</span>
                <span className="log-detail">{ev.detail}</span>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
