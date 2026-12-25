import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  Cpu,
  FastForward,
  Github,
  Moon,
  Pause,
  Play,
  RotateCcw,
  StepBack,
  StepForward,
  Sun,
  Zap,
  ZapOff,
} from "lucide-react";
import AsmEditor from "./components/AsmEditor.tsx";
import DatapathSvg from "./components/DatapathSvg.tsx";
import PipelineDiagram from "./components/PipelineDiagram.tsx";
import StateInspector from "./components/StateInspector.tsx";
import { assemble } from "./core/assembler.ts";
import { createInitialState, simulateAll, stepCycle } from "./core/pipeline.ts";
import type { SimulationState } from "./core/types.ts";
import { RISCV_PRESETS } from "./data/presets.ts";

type DocumentWithVT = Document & {
  startViewTransition?: (cb: () => void) => { finished: Promise<void> };
};

export default function App() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      return localStorage.getItem("riscv-lab-theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });

  const [presetId, setPresetId] = useState<string>(RISCV_PRESETS[0].id);
  const [code, setCode] = useState<string>(RISCV_PRESETS[0].code);
  const [forwardingEnabled, setForwardingEnabled] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speedMs, setSpeedMs] = useState<number>(360);
  const [activeCycleView, setActiveCycleView] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const preset = useMemo(
    () => RISCV_PRESETS.find((p) => p.id === presetId) ?? RISCV_PRESETS[0],
    [presetId]
  );

  const assembled = useMemo(() => assemble(code), [code]);

  const [sim, setSim] = useState<SimulationState>(() => {
    const init = assemble(RISCV_PRESETS[0].code);
    return createInitialState(init.instructions, RISCV_PRESETS[0].initialMem, {
      forwardingEnabled: true,
    });
  });

  const baselineStats = useMemo(() => {
    if (assembled.errors.length > 0 || assembled.instructions.length === 0) {
      return null;
    }
    const on = simulateAll(assembled.instructions, preset.initialMem, { forwardingEnabled: true });
    const off = simulateAll(assembled.instructions, preset.initialMem, { forwardingEnabled: false });
    return {
      onCycles: on.snapshot.cycle,
      offCycles: off.snapshot.cycle,
      onCpi: on.snapshot.retired > 0 ? (on.snapshot.cycle / on.snapshot.retired).toFixed(2) : "—",
      offCpi: off.snapshot.retired > 0 ? (off.snapshot.cycle / off.snapshot.retired).toFixed(2) : "—",
    };
  }, [assembled, preset.initialMem]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("riscv-lab-theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    if (!playing) {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    timerRef.current = window.setInterval(() => {
      setActiveCycleView(null);
      setSim((prev) => {
        if (prev.snapshot.halted || prev.snapshot.runtimeError) {
          setPlaying(false);
          return prev;
        }
        return stepCycle(prev);
      });
    }, speedMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [playing, speedMs]);

  const toggleTheme = (e: MouseEvent<HTMLButtonElement>) => {
    const next: "dark" | "light" = theme === "dark" ? "light" : "dark";
    const root = document.documentElement;
    const x = e.clientX || window.innerWidth - 36;
    const y = e.clientY || 32;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    root.style.setProperty("--theme-x", `${x}px`);
    root.style.setProperty("--theme-y", `${y}px`);
    root.style.setProperty("--theme-r", `${r}px`);

    const doc = document as DocumentWithVT;
    if (!doc.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTheme(next);
      return;
    }

    root.classList.remove("theme-to-dark", "theme-to-light");
    root.classList.add(next === "dark" ? "theme-to-dark" : "theme-to-light");
    const vt = doc.startViewTransition(() => {
      root.dataset.theme = next;
      setTheme(next);
    });
    vt.finished.finally(() => {
      root.classList.remove("theme-to-dark", "theme-to-light");
    });
  };

  const resetWith = (nextCode: string, nextMem: number[], nextForward: boolean) => {
    setPlaying(false);
    setActiveCycleView(null);
    const parsed = assemble(nextCode);
    setSim(
      createInitialState(parsed.instructions, nextMem, {
        forwardingEnabled: nextForward,
      })
    );
  };

  const handlePresetChange = (id: string) => {
    const next = RISCV_PRESETS.find((p) => p.id === id);
    if (!next) return;
    setPresetId(next.id);
    setCode(next.code);
    resetWith(next.code, next.initialMem, forwardingEnabled);
  };

  const handleToggleForwarding = () => {
    const nextForward = !forwardingEnabled;
    setForwardingEnabled(nextForward);
    resetWith(code, preset.initialMem, nextForward);
  };

  const handleStep = () => {
    setPlaying(false);
    setActiveCycleView(null);
    setSim((prev) => stepCycle(prev));
  };

  const handleStepBack = () => {
    setPlaying(false);
    const cur = activeCycleView ?? sim.snapshot.cycle;
    if (cur > 0) setActiveCycleView(cur - 1);
  };

  const handleRunAll = () => {
    setPlaying(false);
    setActiveCycleView(null);
    const parsed = assemble(code);
    if (parsed.errors.length > 0) return;
    setSim(
      simulateAll(parsed.instructions, preset.initialMem, {
        forwardingEnabled,
      })
    );
  };

  const displayedSnap =
    activeCycleView !== null && sim.history[activeCycleView]
      ? sim.history[activeCycleView]
      : sim.snapshot;

  const displayedLog = sim.hazardLog.filter((e) => e.cycle <= displayedSnap.cycle);
  const cpi =
    displayedSnap.retired > 0
      ? (displayedSnap.cycle / displayedSnap.retired).toFixed(2)
      : "—";
  const speedup =
    baselineStats && baselineStats.onCycles > 0
      ? (baselineStats.offCycles / baselineStats.onCycles).toFixed(2)
      : null;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Cpu size={18} />
          </span>
          <div>
            <h1 className="brand-title">RISC-V Pipeline Lab</h1>
            <p className="brand-sub">RV32I 五级流水线 · 前递旁路 · 冒险停顿与分支冲刷</p>
          </div>
        </div>

        <div className="preset-strip" role="tablist" aria-label="预设程序">
          {RISCV_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset-pill ${p.id === presetId ? "active" : ""}`}
              onClick={() => handlePresetChange(p.id)}
              title={p.subtitle}
            >
              {p.name}
            </button>
          ))}
        </div>

        <div className="top-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label="切换主题"
            title={theme === "dark" ? "切换浅色主题" : "切换深色主题"}
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <a
            className="icon-btn"
            href="https://github.com/faertong123/riscv-pipeline-lab"
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub 仓库"
            title="GitHub 仓库"
          >
            <Github size={16} />
          </a>
        </div>
      </header>

      <main className="main-container">
        <section className="control-strip card">
          <div className="ctrl-group">
            <button type="button" className="btn" onClick={() => resetWith(code, preset.initialMem, forwardingEnabled)} title="重置">
              <RotateCcw size={14} />
              重置
            </button>
            <button type="button" className="btn" onClick={handleStepBack} disabled={displayedSnap.cycle === 0} title="回退一周期">
              <StepBack size={14} />
              回退
            </button>
            <button type="button" className="btn primary" onClick={handleStep} disabled={sim.snapshot.halted || assembled.errors.length > 0}>
              <StepForward size={14} />
              单步
            </button>
            <button
              type="button"
              className={`btn ${playing ? "danger" : ""}`}
              onClick={() => {
                if (sim.snapshot.halted) resetWith(code, preset.initialMem, forwardingEnabled);
                setPlaying((v) => !v);
              }}
              disabled={assembled.errors.length > 0}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
              {playing ? "暂停" : "播放"}
            </button>
            <button type="button" className="btn" onClick={handleRunAll} disabled={assembled.errors.length > 0}>
              <FastForward size={14} />
              运行到底
            </button>
          </div>

          <div className="ctrl-group">
            <label className="speed-label mono">
              <span>{speedMs}ms</span>
              <input
                type="range"
                min={100}
                max={900}
                step={40}
                value={speedMs}
                onChange={(e) => setSpeedMs(Number(e.target.value))}
                aria-label="动画播放速度"
              />
            </label>

            <button
              type="button"
              className={`forward-toggle ${forwardingEnabled ? "on" : "off"}`}
              onClick={handleToggleForwarding}
              title="切换数据前递单元（EX→EX 与 MEM→EX）"
            >
              {forwardingEnabled ? <Zap size={14} /> : <ZapOff size={14} />}
              <span>数据前递: {forwardingEnabled ? "ON" : "OFF"}</span>
            </button>
          </div>
        </section>

        <section className="metrics-row">
          <div className="metric-card">
            <span>当前周期 (Cycle)</span>
            <strong className="mono">{displayedSnap.cycle}</strong>
            <small>{activeCycleView !== null ? `回看中 / 总计 ${sim.snapshot.cycle}` : displayedSnap.halted ? "已执行完成" : "运行中"}</small>
          </div>
          <div className="metric-card">
            <span>退休指令 (Retired)</span>
            <strong className="mono">{displayedSnap.retired}</strong>
            <small>PC = 0x{displayedSnap.pc.toString(16).padStart(2, "0")}</small>
          </div>
          <div className="metric-card accent">
            <span>CPI (周期/指令)</span>
            <strong className="mono">{cpi}</strong>
            <small>
              {baselineStats
                ? `ON ${baselineStats.onCycles}c vs OFF ${baselineStats.offCycles}c (${speedup}×)`
                : "等待汇编完成"}
            </small>
          </div>
          <div className="metric-card">
            <span>停顿气泡 (Stalls)</span>
            <strong className="mono warn">{displayedSnap.stallCycles}</strong>
            <small>{forwardingEnabled ? "仅 Load-Use 必停" : "所有 RAW 均停顿"}</small>
          </div>
          <div className="metric-card">
            <span>分支冲刷 (Flushes)</span>
            <strong className="mono danger">{displayedSnap.flushCycles}</strong>
            <small>EX 级解析控制冒险</small>
          </div>
          <div className="metric-card">
            <span>旁路前递 (Forwards)</span>
            <strong className="mono emerald">
              {displayedSnap.exToExCount + displayedSnap.memToExCount}
            </strong>
            <small>
              EX→EX {displayedSnap.exToExCount} · MEM→EX {displayedSnap.memToExCount}
            </small>
          </div>
        </section>

        {displayedSnap.runtimeError && (
          <div className="error-box">{displayedSnap.runtimeError}</div>
        )}

        <section className="card">
          <div className="card-head">
            <div>
              <h3>五级流水线数据通路与旁路前递</h3>
              <p className="card-sub">{preset.description}</p>
            </div>
            <div className="legend-row">
              <span className="legend-chip"><i className="dot-em" /> EX→EX</span>
              <span className="legend-chip"><i className="dot-cy" /> MEM→EX</span>
              <span className="legend-chip"><i className="dot-yl" /> STALL</span>
              <span className="legend-chip"><i className="dot-rd" /> FLUSH</span>
            </div>
          </div>
          <DatapathSvg snapshot={displayedSnap} forwardingEnabled={forwardingEnabled} />
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h3>时空甘特图 (Space-Time Diagram)</h3>
              <p className="card-sub">点击任意周期表头或单元格，可实时回溯该周期的寄存器、内存与数据通路状态</p>
            </div>
          </div>
          <PipelineDiagram
            rows={sim.ganttRows}
            totalCycles={sim.snapshot.cycle}
            currentCycle={displayedSnap.cycle}
            onSelectCycle={(c) => {
              setPlaying(false);
              setActiveCycleView(c === sim.snapshot.cycle ? null : c);
            }}
          />
        </section>

        <section className="split-grid">
          <AsmEditor
            code={code}
            onChange={setCode}
            instructions={assembled.instructions}
            errors={assembled.errors}
            stagePcMap={displayedSnap.stagePcMap}
            onAssemble={() => resetWith(code, preset.initialMem, forwardingEnabled)}
          />
          <StateInspector snapshot={displayedSnap} hazardLog={displayedLog} />
        </section>
      </main>

      <footer className="site-footer mono">
        <span>RISC-V Pipeline Lab · RV32I 5-Stage CPU Simulator</span>
        <span>MITNC-1.0 · Copyright (c) 2026 faertong123</span>
      </footer>
    </div>
  );
}
