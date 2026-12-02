# KIP 2.0 形式化验证报告

**针对一致性修订前草案的历史报告。** 生命周期模型已于 2026-09-06 替换，契约已扩展。以下结果作为历史保留，不作为新修订版本的全新证明。当前的范围与结果请参见 [CONSISTENCY-REPORT_CN.md](./CONSISTENCY-REPORT_CN.md)。

**[English](./REPORT.md) | [中文](./REPORT_CN.md)**

**日期**：2026-08-15；增补 2026-09-02 (套件 5–7)；扩展全量 10 套件运行 2026-12-02 (§12)
**目标**：`SPECIFICATION.md` (2.0-draft)、`profiles/CognitiveMemoryProfile-2.0.md` 及 `grammar/*.ebnf`
**工件**：[`alloy/kip-core.als`](./alloy/kip-core.als), [`tla/KipTransactions.tla`](./tla/KipTransactions.tla), [`governance/check_governance.py`](./governance/check_governance.py), [`grammar/check_ebnf.py`](./grammar/check_ebnf.py), [`lifecycle/check_lifecycle.py`](./lifecycle/check_lifecycle.py), [`watch/check_watch.py`](./watch/check_watch.py), [`purge/check_purge.py`](./purge/check_purge.py), [`run.sh`](./run.sh)

---

## 1. 这里的“形式化验证”意味着什么——以及它不能意味着什么

KIP 2.0 清晰地划分为具有截然不同可验证性的各层：

| 层级 | 是否可验证？ | 所用方法 |
| --- | --- | --- |
| 文法 (KQL/KML/META EBNF) | 是，机械可验证 | 静态一致性分析（本套件） |
| 核心数据模型不变式 (§5–§23) | 是，有界可验证 | Alloy 6 时序模型检测 |
| 事务运行时 (§32–§36) | 是，有界可验证 | TLA+ / TLC 显式状态模型检测 |
| 治理评估 (§29–§31) | 是，有界穷举可验证 | 穷举判定过程检测 |
| 后果通道 / 技能生命周期 (§15.7, §29.8, §41.6; Profile §6, §14, §21) | 是，有界穷举可验证 | 显式状态 Python 模型检测 (套件 5) |
| 并发下的 Watch 触发 (Profile §5.11) | 是，有界可验证 | 显式状态 Python 模型检测 (套件 6) |
| 擦除：物理清除、法律保全、载荷清除 (§19.1, §60) | 是，有界穷举可验证 | 显式状态 Python 模型检测 (套件 7) |
| 世界时间：继承、缺失起点的缺省规则、时间界限、`kip:memory-default` 优先级 (§21.13, §25.2–§25.5) | 是，有界穷举配对 + 采样三元组 | Python 模型检测（套件 8；新增于 2026-09-23，详见记忆-大脑修订记录） |
| 认知投影*策略* | 否——有意未作规定 | （仅限框架属性） |
| 作为行为的记忆/学习 | 否——属于实证性、Brain 层面 | §21.3 风格的消融基准测试，而非证明 |

两条适用于下述所有结果的长期注意事项：

1. **有界的，而非无界的**：Alloy/TLC 在有限范围内（小范围假设 / small-scope hypothesis）验证所有行为。它们在范围内具有可证伪完全性：任何在 ≤ N 个原子/步骤内可表达的不变式违反都会被发现。
2. **模型与规范的差距**：这些模型形式化的是我们对文本规范的*解读*。若规范存在歧义，歧义本身将作为一项发现进行报告，而非被隐式解决。

---

## 2. 套件 1 — 核心数据模型的 Alloy 6 时序模型

`alloy/kip-core.als` 将概念 (Concept) / 命题 (Proposition) / 断言 (Assertion) / 证据 (Evidence)（+ 胶囊导入 Capsule import、通过活动 Activity 的派生 derivation、权限类别 authority classes、合并 merge）建模为一个状态迁移系统。规范所强制的不可变性（§6.3 `_system.origin`，§12.5 命题元组，§13.7 断言负载 payload）在结构上进行编码：从构建上这些字段*无法*被更改。可变状态（元素创建、生命周期状态、`merged_into`、权限 authority、提权审计 elevation audit）仅通过对规范写入操作进行编码的事件演变。

### 检查的定理（预期 UNSAT = 在范围内无反例）

| # | 性质 | 规范 | 结果 |
| --- | --- | --- | --- |
| C1 | 规范命题唯一性在所有不包含合并的操作交错下均得以保持 | §12.3–§12.4 | **已验证** |
| C2 | 历史是单调的——任何操作都不会删除元素（物理清除 purge 排除在范围外） | §11.1, §13.8, §15.5 | **已验证** |
| C3 | 无生命周期复活：已撤回 (retracted) / 已废弃 (superseded) / 已过期 (expired) 的断言永不返回活跃状态 (active) | §14 | **已验证** |
| C4 | 同空间闭包 (Same-Space closure) 在每次操作后均成立，包括派生写入 | §5.3 | **已验证**（模型修复后——见 F3） |
| C5 | 防环合并保持规范解析良定义 | §11 (已修复) | **已验证** |
| C6 | 带有导入祖先的元素，除非其谱系中存在显式提权，否则权限永远不会超过描述性 (Descriptive) 权限 | §29.6, §31.4, §31.5 | **已验证** |
| C7 | 派生永远不会造出新的认知根（无证据乘法 / No Evidence Multiplication） | §23.1–§23.2 | **已验证** |

### 见证轨迹（预期 SAT = 场景可表示/可达）

| # | 场景 | 规范 | 结果 |
| --- | --- | --- | --- |
| R1 | 合并确实可能导致两个存活的命题在同一个规范元组上发生碰撞——这就是 §11.4 的 MAY-consolidate 条款必须存在的原因 | §11.4 | **已见证** |
| R2 | **发现 F1**：原样书写的 §11 允许出现合并环（A→B，然后 B→A），导致规范解析未定义 | §11 | **已见证** |
| R3 | 若派生忽略了输入权限（违反 §29.6），导入的内容将在没有提权的情况下被洗白为可执行 (Executable) 权限——这证明了 §29.6 是承重规则 | §29.6 | **已见证** |
| R4 | 三个支撑证据项坍缩为一个单一的独立根：复制/派生链不会造出相互佐证 | §23.1, §23.4 | **已见证** |

C6 值得特别强调：它是在创建/派生/导入/提权/合并/生命周期事件的*所有*交错执行上成立的归纳安全性质——正是 Architecture §16.2 所承诺的“源头无法通过摘要/整合链被洗白”的保证。与之对应的 R3 见证轨迹表明，一旦实现不是严格根据输入谱系来计算派生权限，该保证就会立即失效。

**范围与开销**。检查在 2 个 Space、2 个 Principal、每个种类元素范围为 2–4 个原子的条件下，针对 6–8 步的轨迹（使用 glucose 后端）运行。大多数证明目标在数秒内解决；C6 是开销较大的一个——其公开的范围（2 个 Concept / 3 个 Evidence / 1 个 Capsule / 6 步，约 40 秒）针对最小洗白链 *import → derive → derive → elevate* 加上合并交互进行了精简配置，超出该范围再增加一个元素或步骤就会超过 10 分钟的 SAT 预算。在范围内，检查对所有事件交错是穷尽的。

---

## 3. 套件 2 — 事务运行时的 TLA+/TLC 模型

`tla/KipTransactions.tla` 对并发客户端提交带有可选 `EXPECT VERSION` 守卫和幂等键 (§32–§36) 的写入批次进行建模。引擎的提交是一步原子操作（这是 §32.1 自身的假定要求）；模型所*检查*的是其上的协议逻辑。

### 规范符合模式 (`KipTransactions_spec.cfg`)

2 个客户端 × 2 个元素 × 3 个键 × 2 个值；**771,913 个不同状态**，全部 6 个不变式均成立：

| 不变式 | 含义 | 规范 |
| --- | --- | --- |
| `LogExpectationsConsistent` | 每个已提交的受守卫写入所观察到的版本恰好是其所期望的版本（无更新丢失） | §32.3 (12), §35.1, §35.5 |
| `AnswersConsistent` | 同一个幂等键永远不会返回两个不同的成功结果 | §34.3 |
| `SeqDense` | `space_seq` 稠密、单调，仅由发生状态变更的提交分配，且等于提交记录 (Commit Record) 的索引 | §32.8, §33.1, §36.1 |
| `IdemUniqueCommit` | 每个幂等键最多对应一条提交记录 (Commit Record) | §34 |
| `VersionsMatchLog` | `_system.version` 与各分平面计数器均与该元素已提交写入次数精确一致 | §35.1, §35.5 |
| `NoFalsePlaneConflict` | 分平面守卫（`OF <plane>`）绝不会因其他平面推进 `_system.version` 而被误判冲突中止 | §35.1 |
| `TypeOK` | 状态类型正确 | — |

截至 2026-12-02 更新，`KipTransactions.tla` 已同时建模元素总版本 `_system.version`（`ver`）与各分平面版本计数器（`planeVer`），并覆盖 `GuardModes = {"none", "element", "plane"}`。其中 `KipTransactions_spec.cfg` 验证双并发平面（`"attributes"`、`"mnemonic"`），`KipTransactions_multielem_spec.cfg` 保留多元素原子提交校验（`{e1, e2}`），`KipTransactions_plane_false_conflict.cfg` 通过注入 `PlaneGuardChecksTotal = TRUE` 复现违反 `NoFalsePlaneConflict` 的假冲突反例，`KipTransactions_plane_witness.cfg` 则见证了在另一平面推进总版本后 `OF <plane>` 写入仍可正常提交（触发 `NoCrossPlaneCommitWitness`）。

### 错误注入模式 1：快照时验证 (`_toctou.cfg`)

在准备时快照（prepare-time snapshot）而非提交时状态（commit-time state）验证 `EXPECT VERSION`（§32.3 阶段 12 所禁止的做法）会产生一个 **5 状态的反例**：c1 获取版本 0 的快照并提交 `EXPECT VERSION 0`；c2 先提交（版本 → 1）；c1 的陈旧提交被接受——典型的更新丢失 (lost update)。这表明提交时重新验证的要求是承重核心，而非代码风格。

### 错误注入模式 2：no_effect 未留存 (`_noretain.cfg`)

仅在幂等键下留存*引发状态变更*结果的实现（对 §32.8 + §33.1 的可能误读）违反了 §34.3：submit(k) → `no_effect`；另一个事务改变了状态；使用相同字节重试 retry(k) 此时*成功提交*。同一个键产生了两个不同的成功结果。**这就是发现 F2**——见 §9。

---

## 4. 套件 3 — 治理评估判定过程

`governance/check_governance.py` 将 §30（拒绝优先、协议不变式覆盖策略、默认拒绝）形式化为一个纯判定过程，并在有界完备域（90 条带通配符范围的候选规则 × 28 个请求 × 规则集大小上限为 2 的所有组合 × 所有排列 × 所有 1 规则扩展——共 **10,939,388 次判定检查**）上进行了穷举检查：

| 性质 | 含义 | 结果 |
| --- | --- | --- |
| P1 全域性 (Totality) | 每个请求均被明确判定为允许 (allow) 或拒绝 (deny) | **成立** |
| P2 顺序无关性 (Order-independence) | 策略规则*列表*的行为等同于规则*集合* | **成立** |
| P3 拒绝单调性 (Deny-monotonicity) | 添加一条拒绝规则绝不会将 deny 翻转为 allow | **成立** |
| P4 允许无法覆盖拒绝 (Allow-cannot-override) | 显式拒绝 / 不变式拒绝在添加任何允许规则后依然有效 | **成立** |
| P5 不变式至高性 (Invariant supremacy) | §30.3 协议非法操作在*任何*策略下均被拒绝 | **成立** |
| P6 重复幂等性 (Duplicate idempotence) | 重复添加同一条规则不会产生任何改变 | **成立** |

这些是 §30 所依赖但未曾明确陈述的性质；现在根据对评估顺序的自然解读，它们在经过检查的构建中均得到保证。

---

## 5. 套件 4 — EBNF 文法一致性

`grammar/check_ebnf.py` 解析了三种 ISO-14977 风格的文法：

| 检查项 | KQL (77 条规则) | KML (106 条规则) | META (109 条规则) |
| --- | --- | --- | --- |
| G1 格式良构性 | ok | ok | ok |
| G2 无重复定义 | ok | ok | ok |
| G3 无未定义非终结符 | ok | ok | ok |
| G4 起始符号可达所有规则 | ok | ok | ok |

跨文法检查 (G5)：60 个共享非终结符。三组别名在定义上验证为等价（`meta_value` ≡ `scalar_or_parameter` ≡ `scalar_value`；`structural_field` ≡ `schema_symbol`）。存在两处真实但符合预期的差异，目前已固定在经过审查的白名单中：

- `proposition_tuple` — 仅 KQL 允许原始谓词*路径表达式*；KML/META 要求精确的 `predicate_atom`（见已记录的 KQL 文法决策 4）；
- `where_clause` — 仅 KQL 具有 `BELIEF` / `BELIEF SLOT` 模式（投影属于查询端；变更语言没有信念匹配）。

共享规则中的任何*新增*漂移现在都将导致 CI 失败。有关规范清理的建议见 F4。

---

## 6. 套件 5 — 后果通道与技能生命周期 (新增于 2026-09-02)

`lifecycle/check_lifecycle.py` 是一个类似于套件 3 的显式状态模型检测器：对记录决策（带有指明所应用 Skill 的 `action_gate`）、观测客观结果（仪器写入、行动主体写入或外部导入）、开启试用以及运行确定性裁决规则的所有可能交错执行进行广度优先搜索，覆盖共享同一个任务族的两个 Skill 以及通过外部导入且在源端已处于 `adopted` 状态的第三个 Skill。每个可达状态和迁移转换均被严格检查。

| 性质 | 含义 | 规范 / Profile |
| --- | --- | --- |
| I1 仅限归因 (AttributionOnly) | 裁决的 inputs（因而 Skill 的计算型 `GradingState` 视图）仅包含经由决策链接至应用了该技能的、且具备仪器起源的结果；仅观测到结果本身绝不改变任何计票 | 规范 §15.7, 不变量 37; Profile §6.2, §14 规则 7 |
| I2 计票前必有基线 (BasisBeforeCount) | 对处于试用/采纳状态 Skill 的裁决，其 `current_trial` 所选取的不可变 TrialRecord 基线必须先于所有被计入的结果 | 验证学习 §4 |
| I3 仅限裁决流转 (VerdictOnly) | 生命周期状态仅在追加了 `lifecycle_verdict` 的步骤中发生改变 | Profile §9, §14 规则 1 |
| I4 结果可复算 (Recomputable) | 基于记录的基线与 inputs 重新执行该规则，能完全重现每次记录的状态变迁 | Profile §14 规则 2 |
| I5 撤销门槛不高于采纳 (RevocationNotHarder) | 降级门槛 ≤ 晋升门槛；`adopted → revoked` 所需的打分结果数可少于采纳所需数量 | Profile §14 规则 3 |
| I6 导入重置 (ImportResets) | 导入的 Skill 初始处于 `proposed` 状态，无任何打分和试用记录；导入的结果不出现在任何本地裁决的 inputs 中 | Profile §21; 规范 §41.6 |
| I7 自评自赞清晰可见 (SelfGradingVisible) | 在持有 `record_outcome` 门控下不存在行动主体自身写入的结果；未开启门控时，消费了自评结果的每个裁决均能仅从起源信息暴露 | 规范 §29.8, 不变量 36 |

运行结果（`run.sh` 第 5 节）：规范模式下 **368,247 个状态，所有性质全部成立，所有三个见证轨迹均可达**（采纳；采纳后因单次关联失败被撤销；S1 被采纳而同族的 S2 保持未计分）。自评部署变体（`--self-graded`，210 万状态）同样成立。四个错误注入配置均产生其对应的反例：`--family-join`（2026-09-02 之前的旧设计：以任务族作为归因依据）因 S2 被 S1 的结果打分而违反 I1；`--skip-trial` 违反 I2；`--count-imported` 违反 I1 和 I6；`--no-gate`（接受行动主体自身的结果且不作标记）违反 I7。

---

## 7. 套件 6 — 并发下的 Watch 触发 (新增于 2026-09-02)

`watch/check_watch.py` 建模了两个维护工作进程各自以不同节奏消费同一个 Change Stream 变更流，并在至少一次重新投递的情况下，均试图通过 Profile §5.11 所规定的迁移触发同一个 Watch：在同一个事务中包含一个键为 `watch_fire:<watch>:<seq>`（或 `…:silence:<due_at>`）的 `watch_fire` Activity，外加对状态受守卫的 `UPDATE … EXPECT VERSION`。对四种场景（带单次和两次匹配的 delta，以及在 `due_at` 之前有或无匹配的 silence）进行了穷举探索。

| 性质 | 含义 |
| --- | --- |
| W1 每个键仅触发一次 (OncePerKey) | 每个触发键至多产生一个 `watch_fire` Activity 和一个 SleepTask |
| W2 已触发状态仅对应一次执行 (FiredIsOnce) | 处于 `fired` 状态的 Watch 恰好对应一次触发 |
| W3 仅匹配触发 (MatchOnly) | delta Watch 仅在其条件匹配的变更信封上触发 |
| W4 版本恰好递增一次 (VersionOnce) | Watch 的版本号恰好递增一次 (§35.5) |
| W5 静默健全性 (SilenceSound) | silence Watch 仅在求值者消费完到期点之前的变更流且确认无匹配后方可触发 |
| W6 目标可达 (Reachable) | 在应当触发的场景下触发必定可达 |

运行结果（`run.sh` 第 6 节）：规范模式全部成立。当触发为单一事务时，**任何单一守卫就足以保证安全** —— `--no-client-key`（仅 EXPECT VERSION）和 `--no-guard`（仅 client_key）均成立 —— 只有当两个守卫同时缺失时才会发生重复触发（`--no-guard --no-client-key`：为 `watch_fire:W:2` 生成了两个 Activity 和两个 SleepTask，违反 W1/W2）。`--premature-silence`（在本地挂钟到期但尚未消费完到期点变更流时抢跑触发）违反 W5：即使匹配的变更在 `due_at` 之前已提交，静默 Watch 仍被错误触发。**这是发现 F5。**

---

## 8. 套件 7 — 物理清除、法律保全与载荷清除 (新增于 2026-09-02)

`purge/check_purge.py` 在包含 5 个元素的世界（两个 Evidence、一条引用其中之一的 Assertion、一个带有指向这三者溯源引用的 Activity、一个带有可选结构引用的 Concept）中，枚举了所有合法的法律保全赋值（32 种）以及长度 ≤ 3 的所有清除序列（在三种引用策略下的元素清除与载荷清除 —— 共 26,248 次操作），在每次操作后验证：

| 性质 | 含义 | 规范 |
| --- | --- | --- |
| P1 保全元素永不擦除 (HeldNeverErased) | 处于保全状态的元素永不被存根化、擦除或载荷清除，包括作为级联依赖方时 | §19.1, §60.3 |
| P2 拒绝策略尊重引用 (DenyRespectsRefs) | `deny_if_referenced` 绝不擦除仍被必需引用所指向的元素 | §60.3 |
| P3 无悬空必需引用 (NoDanglingRequired) | 来自存活或墓碑元素的必需引用，必定解析为存活、墓碑或存根 —— 绝不能解析为空 | §60.3 存根 |
| P4 级联受阻于保全 (CascadeStopsAtHold) | 经授权的级联擦除未受保全的依赖项，绝不擦除受保全的项 | §60.3 |
| P5 载荷清除保留记录 (PayloadPurgeKeeps) | `PURGE PAYLOAD` 之后记录保持存活，引用和溯源依然存在，重复执行为 `no_effect` | §60.6, 不变量 34 |
| P6 不可复活 (NoResurrection) | 存根永不变回复活；已清除的载荷永不返回 | §60.3, §60.6 |
| P7 存根保持认知根 (StubPreservesRoots) | 对 Evidence 存根化或载荷清除后仍保留其 `provenance_root_group`，使同源引用不会虚增独立根计数、独立根也不会误合并 | §23, §60.3 |

运行结果（`run.sh` 第 7 节）：规范模式在所有见证轨迹下满足 P1–P7（级联擦除未受保全的依赖项、保全阻止级联、载荷清除、以及存根化后的 `provenance_root_group` 检查）。`--hold-after-policy` 违反 P1（受保全元素在 `authorized_cascade` 下被擦除），`--no-stub` 违反 P3（当 Evidence 在 `tombstone_reference` 下被清除时，Assertion 的引用悬空），`--payload-drops-citations` 违反 P5，`--stub-drops-root-group` 违反 P7（指向存根化 `E1` 的同源引用独立根数从 1 虚增为 2）。

---

## 9. 发现项

> **状态**：以下建议已于 2026-08-15 在添加本报告的同一变更集中应用——规范 §11.1 / §29.6 / §34.3 (中英文版)、三个文法头部、`KIPSyntax.md` (中英文版) 以及 `design/KIP-2.0-Transactions.md` §17 (中英文版)。

### F1 — §11 概念合并允许解析环（规范性缺陷）

§11.1 仅约束了合并的*源*（“A 未被合并过”甚至未明确写出——模型对此作了善意假定）。没有任何规定禁止先将 A→B 合并，然后再将 B→A 合并：Alloy 在两次合并事件中就触发了该环（见证 R2），此后规范解析（`沿 merged_into 追踪至不动点`）将永不终止，`canon[]` 变为未定义——这将对 §12.3 规范命题标识、§11.4 碰撞整合以及任何通过合并链解析引用的实现产生连锁反应。

**建议**：在 §11 中补充——“合并绝不能在 `merged_into` 中造成环；如果合并的目标（通过传递关系）解析到源自身，运行时必须拒绝该合并。”防环变体已被验证为无环 (C5)。

### F2 — §32.8 与 §34.3 的交互未充分说明（说明性澄清）

§34.3 要求对重复键返回“原始留存的事务结果”，这预设了该结果已被留存。§32.8 规定 `no_effect` 事务不分配 `space_seq`，而 §33.1 仅将提交记录 (Commit Record) 附加到产生状态变更的提交上。如果实现者据此推断 `no_effect` 结果因此无需进行幂等留存，就会引入被 TLC 机械化发现的违反 §34.3 的缺陷（套件 2，模式 2）。

**建议**：在 §34 中补充一句话：“留存适用于每一个已定稿的结果，包括 `no_effect`；`no_effect` 结果必须像任何已提交结果一样被留存和重放。”（至于*中止*的事务是否被留存同样未作说明，值得补充一句明确说明；模型将中止视为未留存。）

### F3 — 派生写入时必须重新验证同空间闭包（实现指导）

Alloy 模型的早期版本仅在主要创建路径上检查了 §5.3 闭包；检查器随即生成了一个派生断言，其命题位于外部空间中（C4 反例）。规范本身并没有错——§5.3 全局声明了该闭包——但在 §29.6 的 `derive` 义务列表（密级传播、来源保留、权限不放大）中未提及引用闭包，而派生/推理写入恰恰是实现中最容易漏掉重新验证的地方。

**建议**：在 §29.6 或 §32.3 阶段 10 的验证描述中明确指出同空间闭包适用于*所有*写入路径，包括派生写入和维护写入。

### F4 — 同名但不同形态的文法规则（代码规范卫生）

`proposition_tuple` 和 `where_clause` 在三个文法中同名但形态存在有意差异；`scalar_value` / `scalar_or_parameter` / `meta_value` 形态完全相同却拥有三个名称。这两个方向都容易在未来的编辑中引入无意识的漂移。

**建议**：要么重命名有差异的规则（例如 KQL 的 `raw_proposition_tuple`）并统一别名名称，要么在 CI 中保留 `grammar/check_ebnf.py`，使经过审查的白名单成为允许差异的唯一权威来源。

### F5 — 静默 Watch 必须将变更流消费至到期点 (Profile 缺口，已于 2026-09-02 修复)

Profile §5.11 原先表述为静默 Watch“在 `due_at` 到期且无匹配时触发”，这容易被求值者误读为单纯的挂钟时间检查。套件 6 展示了竞态条件：匹配的变更在 `due_at` 之前已提交，但求值者在尚未拉取该变更信封时就看到挂钟已过，因而在根本未曾发生的静默上错误触发了 Watch（`--premature-silence`，场景 `envelopes=(True, False), due=2`）。**已修复**：§5.11 现已明确要求求值者在判定静默前，必须先将 Change Stream 消费至 `due_at` 时当前生效的 `space_seq`；BrainMaintenance §17 亦作出相同规定。

### F6 — 任务族层级的直接关联属于错误的归因机制 (设计缺陷，已于 2026-09-02 修复)

套件 5 的 `--family-join` 模式复现了 2026-08-31 草案中的后果通道设计，当时直接使用 task family 作为结果与 Skill 之间的关联依据：在同一个任务族下包含两个 Skill 时，因应用 S1 的决策所产生的结果会同时给 S2 打分，且未链接至任何决策的结果也会同时给两者打分。重构后的新设计 —— 仅通过 `outcome_observation → action_gate` 链路进行精确归因，在试用开启时选定试用记录，任务族仅作为对比基线数据流 —— 在模型的所有交错执行下全部验证通过（I1–I7）。该模型正是复审意见 P0-2 的机械化形式验证。

### F7 — 保全先于策略求值，且存根具有承重意义 (确认)

套件 7 证实了 §60.3 中看似撰写细节的两句话具有关键安全意义：在引用策略之后求值 `legal_hold` 会导致 `authorized_cascade` 误擦除受保全的元素（`--hold-after-policy`）；而在元素清除时不保留哈希摘要存根会导致指向它的每个必需引用悬空（`--no-stub`）—— 引用了已清除 Evidence 的 Assertion 将指向虚无。两者在规范中已具有规范性；验证套件确保其在实现中被严格维护。

### 值得陈述的积极保证

- §23 认知独立性机制完全达到了 `post/Knowledge_Experience_Memory_Skill.md` 的要求：复制/摘要/派生链无法造出佐证 (C7 + R4)，且循环来源无法放大支持度，因为引擎验证的谱系在构建上是无环的，而导入的声称谱系会坍缩为单一胶囊根。
- 源头/权限安全核心 (Architecture §16, Spec §31.5) 在范围内具有归纳可靠性 (C6)，且被证实是承重核心 (R3)。
- §30 治理评估顺序是汇聚的：策略表现为集合而非列表。

---

## 10. 有意未验证的内容

- **版本平面 (§35.1) — 已于 2026-12-02 闭合**：2026-09-02 快照中尚未建模的分平面守卫现已在 `KipTransactions.tla` 中扩展为 `(ver[e], planeVer[e][plane])`，完成了 `NoFalsePlaneConflict`、元素级与分平面 `LogExpectationsConsistent`、`VersionsMatchLog`、跨平面并发提交正向见证（`KipTransactions_plane_witness.cfg`）及忽略平面的错误注入（`KipTransactions_plane_false_conflict.cfg`）的模型检测。
- **信念/投影策略、置信度公式、遗忘曲线、排名算法**：规范有意不予规定（Architecture §21.1–§21.2）。
- **长期记忆质量、学习收敛性、自我模型连贯性**：这些属于 Brain + 模型的实证性质；规范自身明确指出恰当的评测工具是消融基准测试（§21.3，Architecture §21.3），而非数学证明。
- **Alloy 模型内部的物理清除 (§19.3, §29.7)**：Alloy 范围保持 `Live` 单调递增；擦除由套件 7 独立验证。自 2026-12-02 起，套件 7（`formal/purge/check_purge.py`）已新增性质 `P7 StubPreservesRoots`（及错误注入 `--stub-drops-root-group`），验证对 Evidence 存根化或载荷清除后 `provenance_root_group` 独立根计数守恒（§23, §60.3）；完整的多跳派生图仍由 Alloy 与擦除分开检测。
- **裁决规则本身**：套件 5 固定了一个确定性规则（`adopt-if-better-v1`）以供运行验证；Brain 选用何种具体规则属于策略范畴，检查的性质侧重于归因、基线和可复算性，而非该规则本身是否明智。
- **胶囊规范化/哈希摘要 (§37.7)**：确定性序列化属于测试向量范畴（由一致性套件负责），非模型检测问题。
- **密码学完整性（签名验证、哈希防碰撞）**：假设哈希无碰撞且签名不可伪造；§37.8 的“完整性 ≠ 真实性”在权限模型中通过结构化方式强制实施。

## 11. 复现说明

```bash
export ALLOY_JAR=/path/to/org.alloytools.alloy.dist.jar   # Alloy ≥ 6.2
export TLA_JAR=/path/to/tla2tools.jar
formal/run.sh
```

需要 Java 17+ 与 Python 3.10+。该脚本会对每个验证目标的*预期*结果进行断言 —— 包括注入错误的配置必定产生反例 —— 因此绿色的运行结果（退出码 0）意味着上述全部论据依然完全成立。若缺少 JAR 包，套件 1–2 会被跳过，并在套件 3–7 运行后以退出码 3 结束：Python 套件自身大约耗时 1 分钟，其中大部分时间用于套件 5 的自评变体。

---

## 12. 最后一次全量运行 —— 2026-09-02

全部七个套件，由 `run.sh` 在同一台机器上运行（Java 17.0.20, Alloy 6.2.0, TLC 2.19, Python 3），物理耗时 4 分 33 秒，退出码 0：

| 套件 | 运行结果 |
|---|---|
| 1 Alloy 核心数据模型 | C1–C7 UNSAT (在范围内无反例)；R1–R4 SAT (找到见证轨迹) |
| 2 TLC 事务模型 | `_spec.cfg` 所有不变式均成立；`_toctou.cfg` 与 `_noretain.cfg` 产生预期的反例 |
| 3 治理策略评估 | 10,939,388 次决策检查，P1–P6 全部成立 |
| 4 EBNF 文法检查 | G1–G5 全部通过 (适配 `TRANSITION` 后的最新文法) |
| 5 后果通道与技能生命周期 | 规范与自评变体均满足 I1–I7；四个错误注入均产生预期的反例 |
| 6 Watch 触发机制 | 规范与单守卫变体均满足 W1–W6；`--no-guard --no-client-key` 重复触发，`--premature-silence` 无因抢跑触发 |
| 7 物理清除 / 法律保全 / 载荷清除 | P1–P6 全部成立；三个错误注入均产生预期的反例 |

该次运行晚于 2026-09-02 的草案修订（§14.2 废弃替代作为修订、§35.1 版本平面、§52.5 `TRANSITION`、§31.3 `governance.authority_class`）。这些修订均未改变模型所检查的本质内容：Alloy 的 `authority` 关系即为 §31.3 命名的字段，套件 1 和 5 中的生命周期迁移即为 `TRANSITION` 所表达的跃迁，当时 TLA+ 模型中每个元素的单计数器对应裸形式的 `EXPECT VERSION`。

### 全部 10 套件全量运行 —— 2026-12-02

`formal/run.sh` 全部 10 个套件在同一台机器上完整运行（OpenJDK 21.0.13、Alloy 6.2.0、TLC 2.19、Python 3.15.2、Node 26.13.0），**退出码 0（`ALL VERIFICATION SUITES PASS`）**：

| 套件 | 运行结果 |
|---|---|
| 1 Alloy 核心数据模型 | C1–C7 UNSAT；R1–R4 SAT |
| 2 TLC 事务模型 | `_spec.cfg`（双平面）与 `_multielem_spec.cfg`（双元素）满足全部不变式含 `NoFalsePlaneConflict`；`_toctou.cfg`、`_noretain.cfg`、`_plane_false_conflict.cfg` 与 `_plane_witness.cfg` 均产出预期反例/见证 |
| 3 治理策略评估 | 10,939,388 次决策检查，P1–P6 全部成立 |
| 4 EBNF 文法检查 | KQL (80)、KML (103)、META (107)，62 个共享非终结符（2 项白名单），G1–G5 PASS |
| 5 技能生命周期 / 后果通道 | 规范与 `--self-graded` 均满足 I1–I11；全部 9 个错误注入均产出预期反例 |
| 6 并发 Watch 触发 | 规范与双单守卫变体均满足 W1–W6；2 个错误注入均产出预期反例 |
| 7 物理清除 / 法律保全 / 载荷清除 | P1–P7 全部成立（含存根 `provenance_root_group` 独立根计数守恒）；全部 4 个错误注入（含 `--stub-drops-root-group`）均产出预期反例 |
| 8 世界时间 | 336 条见证断言、112,896 对穷举、43,008 推理对、40,000 采样三元组；T1–T9 与 P1–P3 成立；全部 7 个错误注入均产出预期反例 |
| 9 草稿词汇治理 | 16,476 状态，V1–V7 全部成立；全部 5 个错误注入均产出预期反例 |
| 10 Node 契约、摘要与引擎套件形状 | 8/8 工件摘要校验通过；126/126 契约、Memory Interface、可靠性与引擎套件形状测试通过 |
