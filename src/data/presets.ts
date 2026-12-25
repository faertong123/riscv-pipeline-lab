export interface RiscvPreset {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  initialMem: number[];
  code: string;
}

export const RISCV_PRESETS: RiscvPreset[] = [
  {
    id: "hazard_demo",
    name: "冒险与前递演示",
    subtitle: "EX→EX · MEM→EX · Store 前递 · Load-Use 停顿",
    description:
      "一屏展示全部经典数据冒险：背靠背 ALU 前递、间隔两条指令的 MEM→EX 前递、sw 数据前递，以及 lw→add 必停 1 周期的 Load-Use 气泡。",
    initialMem: [42, 100],
    code: `# 经典数据冒险与前递全景演示
addi t0, zero, 10      # t0 = 10
addi t1, t0, 5         # EX->EX 前递 t0 (t1 = 15)
add  t2, t1, t0        # EX->EX 前递 t1, MEM->EX 前递 t0 (t2 = 25)
sw   t2, 8(zero)       # EX->EX 前递 t2 写入 dmem[2] = 25
lw   t3, 0(zero)       # 从 dmem[0] 读取 42
add  t4, t3, t2        # Load-Use 冒险! 前递开启也需停顿 1 周期 (t4 = 67)
sub  t5, t4, t0        # EX->EX 前递 t4 (t5 = 57)
sw   t5, 12(zero)      # dmem[3] = 57
`,
  },
  {
    id: "fibonacci",
    name: "Fibonacci 数列",
    subtitle: "循环计算 F1..F8 存入内存",
    description:
      "使用循环与 bne 分支计算前 8 项斐波那契数（1, 1, 2, 3, 5, 8, 13, 21）依次写入数据内存 dmem[0..7]，直观对比开/关前递的 CPI 差距。",
    initialMem: [],
    code: `# Fibonacci 数列: 将 F1..F8 写入 dmem[0..7]
addi t0, zero, 0       # 地址指针
addi t1, zero, 1       # a = 1
addi t2, zero, 1       # b = 1
addi t3, zero, 8       # 循环次数 N = 8
loop:
sw   t1, 0(t0)         # 存储当前项
add  t4, t1, t2        # next = a + b
mv   t1, t2            # a = b
mv   t2, t4            # b = next
addi t0, t0, 4         # 指针 +4 字节
addi t3, t3, -1        # 计数 -1
bne  t3, zero, loop    # 控制冒险: 跳转回 loop
sw   t1, 32(zero)      # dmem[8] = F9 (34)
`,
  },
  {
    id: "array_sum",
    name: "数组求和",
    subtitle: "Load-Use 循环与内存累加",
    description:
      "遍历预置数组 dmem[0..4] = [10, 20, 30, 40, 50]，每轮 lw 后紧接 add 都会触发 Load-Use 停顿，最终将总和 150 写回 dmem[8] (0x20)。",
    initialMem: [10, 20, 30, 40, 50],
    code: `# 数组求和: dmem[0..4] -> dmem[8] (0x20)
addi t0, zero, 0       # 数组基址指针
addi t1, zero, 5       # 元素个数
addi a0, zero, 0       # 累加器 sum = 0
sum_loop:
lw   t2, 0(t0)         # 加载当前元素
add  a0, a0, t2        # Load-Use! 紧接消费 t2
addi t0, t0, 4         # 下一个字
addi t1, t1, -1        # 剩余计数 -1
bne  t1, zero, sum_loop
sw   a0, 32(zero)      # 写入结果 150 到 0x20
`,
  },
  {
    id: "bubble_sort",
    name: "冒泡排序",
    subtitle: "原地升序排序 4 个整数",
    description:
      "双层嵌套循环原地排序预置数组 [35, 12, 48, 7] -> [7, 12, 35, 48]，包含大量条件分支冲刷、内存读写与前递数据流。",
    initialMem: [35, 12, 48, 7],
    code: `# 冒泡排序: 将 dmem[0..3] = [35, 12, 48, 7] 升序排列
addi s0, zero, 3       # 外层轮数 i = n - 1 = 3
outer:
addi s1, zero, 0       # 内层索引 j = 0
addi t0, zero, 0       # 当前元素字节地址
inner:
lw   t1, 0(t0)         # a[j]
lw   t2, 4(t0)         # a[j+1]
bge  t2, t1, no_swap   # 若 a[j+1] >= a[j] 无需交换
sw   t2, 0(t0)         # 交换写回
sw   t1, 4(t0)
no_swap:
addi t0, t0, 4
addi s1, s1, 1
blt  s1, s0, inner
addi s0, s0, -1
bne  s0, zero, outer
`,
  },
  {
    id: "subroutine_call",
    name: "函数调用 (jal/ret)",
    subtitle: "返回地址链接与过程返回",
    description:
      "演示 RISC-V 标准函数调用约定：jal ra 跳转并保存返回地址 PC+4，子程序 double_add 返回 2*(a0+a1)，最终经 ret (jalr x0, 0(ra)) 跳回主流程。",
    initialMem: [],
    code: `# 函数调用与返回演示 (jal / jalr ret)
addi a0, zero, 13      # 参数 1 = 13
addi a1, zero, 29      # 参数 2 = 29
jal  ra, double_add    # 跳转并保存 ra = PC + 4
sw   a0, 0(zero)       # 期望 dmem[0] = 84
j    done              # 跳过函数体
double_add:
add  t0, a0, a1        # t0 = 42
slli a0, t0, 1         # a0 = 84 (左移 1 位乘 2)
ret                    # jalr zero, 0(ra)
done:
addi s0, a0, 16        # s0 = 100
`,
  },
];
