<div align="center">

![RISC-V Pipeline Lab Banner](docs/assets/banner.jpg)

# RISC-V Pipeline Lab

**纯浏览器端 RV32I 五级流水线 CPU 仿真器（数据通路 · 前递旁路 · 冒险停顿 · 时空甘特图）**

[![Launch App](https://img.shields.io/badge/Launch_App-GitHub_Pages-f97316?style=flat-square&logo=githubpages&logoColor=white)](https://faertong123.github.io/riscv-pipeline-lab/)
[![CI](https://github.com/faertong123/riscv-pipeline-lab/actions/workflows/deploy.yml/badge.svg)](https://github.com/faertong123/riscv-pipeline-lab/actions/workflows/deploy.yml)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-f97316?style=flat-square)](LICENSE)

**[→ Launch App](https://faertong123.github.io/riscv-pipeline-lab/)** · **[Portfolio](https://faertong123.github.io/)**

</div>

---

**RISC-V Pipeline Lab** 是一款零后端、纯 TypeScript 编写的 **RV32I 五级流水线（`IF → ID → EX → MEM → WB`）教学与调试仿真器**。内置两遍汇编器、真实 32 位机器码编码、可开关的数据前递单元（`EX→EX` 与 `MEM→EX`）、Load-Use 停顿气泡注入、EX 级分支冲刷、时空甘特图与 32 寄存器/64 字数据内存观测台。

## 核心特性

- **纯 TypeScript 两遍 RV32I 汇编器**：支持 `add/sub/and/or/xor/sll/srl/sra/slt/sltu`、`addi/andi/ori/xori/slti/sltiu/slli/srli/srai`、`lw/sw`、`beq/bne/blt/bge/bltu/bgeu`、`jal/jalr/lui` 及 `nop/mv/li/j/ret` 伪指令，实时显示 PC 与 32 位十六进制机器码。
- **精确五级流水线语义**：
  - **半周期写回旁路**：同周期 `WB` 先写寄存器堆再供 `ID` 读取；
  - **数据前递 ON/OFF 一键对比**：实时展示开启/关闭前递的周期数、CPI 与加速比；
  - **Load-Use 必停 1 周期**：检测 `lw` 后的紧邻 `rs1`/`rs2` 消费（含 `sw` 数据依赖）并注入气泡；
  - **EX 级控制冒险冲刷**：条件分支跳转与 `jal`/`jalr` 自动冲刷误取指令，绝不污染寄存器与内存；
  - **`x0` 硬件恒零与安全保护**：字对齐检查、内存越界保护与最大周期防死循环上限。
- **交互式可视化**：动态 SVG 数据通路（发光 `EX→EX` / `MEM→EX` 前递弧线与冲刷箭头）、可点击回溯的时空甘特图、实时冒险日志。
- **5 套经典预设实验**：
  1. `冒险与前递演示`（EX→EX / MEM→EX / Store 前递 / Load-Use）
  2. `Fibonacci 数列`（循环计算 `F1..F8` 存入 `dmem[0..7]`）
  3. `数组求和`（遍历求和 `150` 写入 `0x20`）
  4. `冒泡排序`（原地排序 `[35, 12, 48, 7] → [7, 12, 35, 48]`）
  5. `函数调用 (jal/ret)`（标准返回地址链接与子程序返回）

## 本地运行与测试

```powershell
npm install
npm test      # 18/18 Node.js 24 原生 TS 单元测试
npm run dev   # 启动本地开发服务器
npm run build # TypeScript 校验 + Vite 生产构建
```

## 许可证（License）

本项目采用 **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)**（`SPDX-License-Identifier: LicenseRef-MITNC-1.0`）发布。
