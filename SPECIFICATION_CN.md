# KIP 2.0 协议规范 (Specification)

**[English](./SPECIFICATION.md) | [中文](./SPECIFICATION_CN.md)**

## 规范状态 (Status)

**规范性草案 / 协议统一候选版 —— 范围已冻结 (Normative Draft / Protocol Consolidation Candidate — scope frozen)**

版本：**2.0-draft**

本文档是 KIP 2.0 协议设计的**规范性统合定义**。

在草案阶段，工件标识符采用稳定名称 —— `kip://profiles/cognitive-memory@2.0.0`、`urn:kip:2.0:schema:*` —— 草案修订版本由其内容摘要标识，而非通过新的版本号或带日期的标识符。不保留早期的草案包。正式发布时名称与内容摘要将一同冻结。

2.0 的范围已冻结：一项新契约仅在伴随其引擎证据时才能进入本草案 —— `conformance/engine-suite/` 中的可执行用例，或 `brain/BrainEvaluation_CN.md` 下测得的大脑结果。在草案期间，该用例可以在测试套件清单中标记为 `pending_engine` 进入，以确保更正不会因引擎尚未实现未更正行为而受阻；正式发布要求每个用例均经由真实引擎验证。更正、简化与证据无需受该门禁约束。

**分层冻结策略 (Layered release policy)：** 为避免高阶实证学习门禁阻塞已成熟底层运行时的定版，KIP 2.0 按层冻结（§89）。真实引擎与 Brain 绑定分别通过适用的引擎用例和 `memory_basic` 记忆接口向量后，`KIP-Core`、记忆接口 `memory_basic` 级别（`profiles/memory-bundles.json`）以及 `kip://domains/general@1.0.0` 即优先冻结为 KIP 2.0 稳定基线。冻结范围包括通用领域包传递固定的完整记忆包和验证 Schema。正式发布后，若扩展要修改已固定的内容，须使用新的工件标识并更新依赖引用的摘要。更高阶的扩展层 —— `memory_experience`、`memory_learning`、`brain/KIP-2.0-Validated-Learning_CN.md` 与 `brain/KIP-2.0-Brain-Runtime_CN.md` —— 保持为独立演进的扩展草案，待跑通 `brain/BrainEvaluation_CN.md` 中的消融与可靠运行时实测门禁后再独立转正，且不拆分或重命名既有 Schema 包的符号谱系。

十篇 `design/` 设计说明与 `KIP-2.0-Architecture.md` 属于参考性资料。`design/` 说明自 2026-09-02 起**正式冻结**：它们属于统合前的草案，不再维护，凡与本规范相异之处均属过时。

以下工件是本规范的规范性配套件：

- `grammar/KIP-2.0-KQL.ebnf`、`grammar/KIP-2.0-KML.ebnf`、`grammar/KIP-2.0-META.ebnf` —— 规范性语法
- `schemas/kip-request.schema.json`、`schemas/kip-response.schema.json`、`schemas/kip-change-envelope.schema.json` —— 规范性传输层结构
- `schemas/kip-common.schema.json`、`schemas/kip-projection.schema.json`、`schemas/kip-cognitive-records.schema.json`、`schemas/kip-element.schema.json`、`schemas/kip-capsule.schema.json`、`schemas/kip-schema-package.schema.json` —— 共享定义、结果与工件形态
- `profiles/CognitiveMemoryProfile-2.0_CN.md` 与 `profiles/cognitive-memory-2.0.0.schema.json` —— 标准 Profile 及其包
- `profiles/general-domain-1.0.0.schema.json` —— 最小通用领域包（人物、地点、组织）
- `profiles/policy-memory-default.json` —— `kip:memory-default` 认知投影策略（§21.13）
- `profiles/policy-strength-half-life-30d.json` —— 标准记忆强度策略（§59.1，Profile §6.1）
- `KIP-2.0-Memory-Interface_CN.md`、`schemas/kip-memory.schema.json` 与 `profiles/memory-bundles.json` —— 可选的智能体到大脑（Agent-to-Brain）绑定及其级别
- `KIP-2.0-Capsule-Specification_CN.md` —— 本规范的 §37–§41 与 §95，以相同章节编号在伴随文档中承载
- `KIP-2.0-Optional-Profiles-and-Migration_CN.md` —— §100、§101、§103 及附录 I：历史读取、高保证加固与 KIP 1.x 迁移，每一项均为一项能力（§67.4）
- `brain/KIP-2.0-Validated-Learning_CN.md` —— 技能试用、评估与经验证的资格地位（记忆接口级别 `memory_learning`）
- `brain/KIP-2.0-Brain-Runtime_CN.md` —— 持久注意力、租约、派发与接收端隔离（能力 `durable_brain_runtime`）
- `KIP-2.0-Invariants_CN.md` —— 不变量注册表：§102 的 Core 不变量（Part A）与 Profile 不变量（Part B）
- `conformance/` —— 引擎套件、向量、测试夹具、参考模型及其模式（`conformance/README.md`）

`KIPSyntax_CN.md` 是面向 LLM 的参考性语法速查卡，不属于规范性工件。

若本规范与早期的 KIP 2.0 设计文档发生冲突，**以本规范为准**。

KIP 1.x 仅作为兼容与迁移参考来源，不构成 KIP 2.0 语义的规范性定义。

---

# 0. 规范性用词 (Normative Language)

关键词 **必须 (MUST)**、**严禁 (MUST NOT)**、**必需 (REQUIRED)**、**应当 (SHALL)**、**不得 (SHALL NOT)**、**应当 (SHOULD)**、**不应当 (SHOULD NOT)**、**推荐 (RECOMMENDED)**、**不推荐 (NOT RECOMMENDED)**、**可以 (MAY)** 和 **可选 (OPTIONAL)** 在且仅在全部大写时，按照 BCP 14（RFC 2119、RFC 8174）的描述进行解释。该规则同样约束每篇规范性配套文档。

除非另有明确声明，使用这些术语表述的协议不变量均为规范性约束。小写词汇如 "must"、"never" 和 "cannot" 承载其普通的语义含义；规范性要求始终通过大写的关键词进行表述。

示例、设计依据、解释性图表以及非规范性实现说明不得推翻规范性要求。

**中文术语说明**：Epistemic 译作“认知”，特指信念及其依据，如认知投影（Epistemic Projection）、认知置信度（epistemic confidence）。Cognitive 的范围更广，涵盖记忆、学习与推理等整体认知状态和过程。二者在中文中的共同用词不表示概念等同；并列或容易混淆时保留英文或使用“信念层面”等限定语。参见[术语表](./CONTEXT_CN.md#核心状态与信任)。本说明仅解释译法。

---

# 1. 引言 (Introduction)

KIP —— **知识交互协议 (Knowledge Interaction Protocol)** —— 是智能体 (Agent) 与持久化**认知中枢 (Cognitive Nexus)** 之间进行交互的协议。

KIP 2.0 将 KIP 从一个持久化知识图谱协议泛化为**面向智能体记忆大脑的认知状态协议 (Cognitive State Protocol for Agent Memory Brains)**。

一个 KIP 2.0 认知中枢能够持久化并暴露：

```text
semantic entities              (语义实体)
truth-neutral propositions     (真值中立命题)
attributed assertions          (归属断言)
evidence                       (证据)
provenance activities          (溯源活动)
experiences                    (经验)
skills                         (技能)
profile-specific memory state  (Profile 特定记忆状态)
governed access/control state  (受治理的访问/控制状态)
transaction history            (事务历史)
portable cognitive artifacts   (可移植认知构件)
```

本协议是**模型优先 (Model-First)** 的：其语言与运行时专为基于大语言模型 (LLM) 的智能体进行可靠生成与消费而设计，同时保持足够的确定性以支持可互操作的系统实现。

KQL/KML/META 定义了大脑到中枢（Brain-to-Nexus）的接口。业务智能体也可以改用可选的[记忆接口 (Memory Interface)](./KIP-2.0-Memory-Interface_CN.md)：observe（观测）、recall（召回）、revise（修订）、feedback（反馈）与 forget（遗忘）。Brain 模块解释这些意图并管理其 KIP 操作；它可以嵌入在智能体内部，也可以使用独立的模型。两条路径均保留相同的认知状态契约。事务回执证明了持久状态，而该绑定的处理回执则额外指明了输入何时已被处理并能够参与召回。

KIP 2.0 将三个根本问题彻底解耦：

```text
Meaning (含义)
    可以表达什么？

Belief (信念)
    大脑当前应当将什么视为认知上被接受的事实？

Authority (权威/权限)
    谁可以读取、写入、投影、共享、执行或提升认知？
```

严禁将这些维度混为一谈。

---

# 2. 核心原则 (Core Principles)

## 2.1 命题存在不代表为真 (Proposition existence does not imply truth)

存储的命题 (Proposition) 代表一个真值中立的语义陈述。

```text
命题存在 (Proposition exists)
    ≠
命题为真 (Proposition is true)
    ≠
大脑接受该命题 (Brain accepts Proposition)
```

被接受的信念必须通过**认知投影 (Epistemic Projection)** 衍生得出。

---

## 2.2 断言承载认知承诺 (Assertions carry epistemic commitment)

断言 (Assertion) 记录了一个语义行动主体对某个命题所采取的立场。

承载以下属性的是断言而非命题：

```text
asserted_by (断言主体)
stance (立场)
mode (模式)
confidence (置信度)
asserted_at (断言时间)
valid_time (世界有效时间)
Evidence citations (证据引用)
epistemic lifecycle (认知生命周期)
```

---

## 2.3 矛盾是可表达的状态 (Contradiction is representable state)

冲突的断言**必须**允许并存。

认知中枢**严禁**将矛盾本身视为数据损坏。

---

## 2.4 溯源不等于权限 (Provenance is not authority)

密码学来源、声称的溯源、源身份、证据血统与治理权限彼此各不相同。

```text
有效签名 (valid signature)
    ≠
真实性 (truth)
    ≠
信任 (trust)
    ≠
行动权限 (action authority)
```

---

## 2.5 引擎来源与声称溯源互不相同 (Engine origin and claimed provenance are different)

作者自行编写的来源声称**严禁**覆盖或伪装为引擎认证的来源。

引擎来源属于受保护的系统状态。

---

## 2.6 身份不等于显示名称 (Identity is not a display name)

`name` 与别名属于接地 (grounding) 状态。

**严禁**将它们视为通用唯一身份标识。

---

## 2.7 领域不等于空间 (Domain is not Space)

语义领域/主题 (Domain/topic) 并非治理边界。

**记忆空间 (MemorySpace)** 才是主要的归属权、隔离、策略以及事务排序边界。

---

## 2.8 置信度不等于记忆可提取性 (Confidence is not memory accessibility)

以下信号彼此正交：

```text
Assertion confidence (断言置信度)
source trust (源信任度)
memory_strength (记忆强度)
salience (显著性)
utility (效用度)
validity/currentness (有效性/时效性)
```

运行时**严禁**静默地将其中一种信号替代为另一种信号。

---

## 2.9 存在多个时钟维度 (Multiple clocks exist)

KIP 2.0 至少区分以下时钟：

```text
world valid time (世界有效时间)
observation time (观测时间)
assertion time (断言时间)
engine transaction time (引擎事务时间)
```

历史认知与对历史事实的当前重构**必须**保持可区分。

---

## 2.10 检索相关性不等于信念 (Search relevance is not belief)

SEARCH 检索的相关性**严禁**被解释为：

```text
真值概率 (truth probability)
断言置信度 (Assertion confidence)
源信任度 (source trust)
认知投影状态 (Epistemic Projection status)
```

---

## 2.11 外部认知不得自行提升权限 (External cognition cannot self-escalate authority)

导入或衍生的内容**严禁**自行赋予更强的治理权限。

---

## 2.12 留存的历史原始记录必须保持可重构 (Raw history must remain reconstructable where retained)

在留存期内，纠错、修订、合并与固化**应当**保留历史含义，而非重写过去。

在隐私/法律合规要求下，物理清除 (purge)**可以**移除历史字节。

---

## 2.13 读取不代表学习 (Read does not imply learning)

读取/查询操作**严禁**自动增加作为认知状态的：

```text
置信度 (confidence)
记忆强度 (memory_strength)
佐证 (corroboration)
证据计数 (Evidence count)
```

学习/强化必须通过显式的认知变更进行。

---

## 2.14 模型优先的人机工效是协议约束 (Model-first ergonomics are a protocol constraint)

KIP **应当**保持足够的紧凑性、声明性与结构规律性，以便大模型可靠生成。

语法糖**可以**存在，但**必须**能够脱糖为相同的规范性语义。

适配器**应当**捕获机械性的读取锚定、摘要、重试标识和分页，而无需大模型自行编造。模型仍负责识别语义意图、所使用的真实证据和不确定性。特定角色的指令速查卡**可以**仅暴露所需的语言表面；精简的面向模型的视图**必须**保留实质性不确定性，并提供对其完整计算基线的受治理访问途径。

---

# 3. 协议架构 (Protocol Architecture)

KIP 2.0 包含以下概念分层：

```text
┌──────────────────────────────────────────────┐
│ Agent / Brain (智能体 / 记忆大脑)             │
├──────────────────────────────────────────────┤
│ KQL    Cognitive Query Language (认知查询语言)│
│ KML    Cognitive Mutation Language (认知变更) │
│ META   Introspection / Grounding / Verify    │
├──────────────────────────────────────────────┤
│ Epistemic Projection (认知投影)              │
│ Cognitive Profiles (认知 Profiles)           │
├──────────────────────────────────────────────┤
│ Semantic / Epistemic / Mnemonic State        │
│ (语义 / 认知 / 记忆状态)                      │
├──────────────────────────────────────────────┤
│ Governance Control Plane (治理控制平面)       │
├──────────────────────────────────────────────┤
│ Schema Packages (模式包)                     │
├──────────────────────────────────────────────┤
│ Transaction Runtime / Commit History (事务)  │
├──────────────────────────────────────────────┤
│ Protocol Runtime / Wire Contract (协议运行时) │
├──────────────────────────────────────────────┤
│ Storage / Index / Execution Implementation   │
│ (底层存储 / 索引 / 执行实现)                  │
└──────────────────────────────────────────────┘
```

KIP 不强制规定具体的数据库架构。

系统实现**可以**使用：

```text
图数据库 (graph database)
关系数据库 (relational database)
文档存储 (document store)
嵌入式存储 (embedded store)
分布式状态机 (distributed state machine)
容器/罐式存储 (canister storage)
混合索引 (hybrid indexes)
```

前提是可观测的 KIP 语义符合规范要求。

---

# 4. 基础定义 (Foundational Definitions)

## 4.1 认知中枢 (Cognitive Nexus)

**认知中枢 (Cognitive Nexus)** 是智能体通过 KIP 与之交互的持久化、受治理的状态环境。

一个认知中枢包含一个或多个记忆空间 (MemorySpace)。

---

## 4.2 认知状态 (Cognitive State)

**认知状态 (Cognitive State)** 是可能参与智能体未来计算的持久化外部状态。

它包括语义记录、信念层面的认知记录、记忆/Profile 状态以及相关的溯源信息。

---

## 4.3 知识 (Knowledge)

KIP 采用如下工作定义：

> **知识是经验的压缩规律 (Knowledge is compressed regularity of experience)。**

KIP 不要求每一个存储的命题都必须具备被接受为知识的资格。

---

## 4.4 记忆 (Memory)

> **记忆是使过往参与未来计算的机制 (Memory is the mechanism by which the past participates in future computation)。**

仅靠持久化存储本身不足以保证功能性记忆的实现。

---

## 4.5 经验 (Experience)

**经验 (Experience)** 是一个情境化轨迹，描述了主体在特定状态、行动、观测、反馈与结果中追求某个目标的过程。

认知记忆 Profile **可以**将经验近似表示为：

```text
E = (g, b0, a0, o1, b1, a1, o2, ..., y, δ)
```

KIP Core 不要求存储私有的思维链 (chain-of-thought)。

---

## 4.6 技能 (Skill)

**技能 (Skill)** 是可复用的过程性认知，通常通过将经验编译为策略/程序而形成。

技能的描述性效用与治理权限**必须**保持分离。

技能的生命周期地位由已评定的结果证据（§15.7）所挣得，绝不能由其作者自行断言；生命周期机制本身归属于 Profile 层。

---

## 4.7 学习 (Learning)

**学习 (Learning)** 是由经验或其他认知输入引起的、在未来行为中表现出的持久且契合情境的改变。

KIP 变更操作可以实现非参数化认知适应，但其本身并不等同于行为层面的学习证明。

---

# 5. 记忆空间 (MemorySpace)

## 5.1 定义 (Definition)

**记忆空间 (MemorySpace)** 是 KIP 最主要的治理、身份标识、隔离、Schema 以及事务排序边界。

示例：

```text
personal://yan
org://alink
project://kip
```

---

## 5.2 单一归属空间 (One home Space)

每个持久化认知元素**必须**拥有且仅拥有一个归属记忆空间。

---

## 5.3 同空间闭包 (Same-Space closure)

基线核心结构/本地引用**必须**在同一个记忆空间内部解析，除非使用了显式支持的跨空间引用 (Foreign Space Reference)。

**严禁**隐式遍历跨空间引用。

---

## 5.4 空间序列号 (Space sequence)

一个记忆空间内每次导致状态变更的已提交事务，都会被赋予一个单调递增的序列号：

```text
space_seq
```

序列号为 `k` 之后的空间状态可表示为：

```text
S(k)
```

---

## 5.5 空间不得从对话上下文中推断 (Space is not inferred from conversation context)

运行时**严禁**因为以下因素静默切换记忆空间：

```text
主题 (topic)
对话对手方 (counterparty)
语义行动主体 (semantic actor)
胶囊来源 (Capsule source)
外部概念 (foreign Concept)
```

记忆空间必须通过执行上下文显式或安全地解析。

---

## 5.6 空间自身身份 (Space self identity)

一个记忆空间**可以**指定至多一个**自身身份 (self identity)**：即指向该空间视为其语义 `$self` 的概念引用（通常为 Person/Agent 概念）。

该指定属于受保护的空间/治理配置状态：

```text
它不是普通的认知内容
普通的 KML 严禁创建或修改它
修改它需要受保护的治理操作
```

`$self` 是文档层面的概念名称，并非 KIP 的字面语法。智能体通过 `DESCRIBE PRIMER` / 执行上下文 (§64.2) 获取被指定为自身概念的确切引用。

所有关于来源/目标 `$self` 的胶囊规则 (§38.4, §38.5) 均指此指定的自身身份。未指定自身身份的记忆空间没有供这些规则映射的 `$self`。

---

# 6. 核心数据模型 (Core Data Model)

## 6.1 核心元素类型 (Core element kinds)

KIP 2.0 定义了以下核心认知元素类型：

```text
Concept (概念)
Proposition (命题)
Assertion (断言)
Evidence (证据)
Activity (活动)
```

`MemorySpace` 是治理容器，而非普通的认知元素。

Profile 对象（例如）：

```text
Experience (经验)
ExperienceStep (经验步骤)
Skill (技能) / SkillRevision (技能修订版本)
Commitment (承诺)
Insight (洞见)
SelfModel (自我模型)
Watch (守望)
WorkingState (工作状态)
```

**应当**表示为带类型的概念加上经过校验的切面 (Facet) 或结构引用 (Structural Reference)，除非未来的核心规范版本显式将其提升为核心元素。

---

## 6.2 通用认知元素外壳 (Common Cognitive Element envelope)

持久化认知元素具备如下概念形态：

```json
{
  "id": "opaque-local-id",
  "kind": "concept|proposition|assertion|evidence|activity",
  "space_id": "space-id",

  "governance": {
    "classification": "policy-defined",
    "authority_class": "descriptive",
    "policy_ref": "optional"
  },

  "retention": {
    "retention_class": "standard",
    "expires_at": null,
    "legal_hold": false
  },

  "facets": {},

  "_system": {
    "version": 1,
    "created_at": "...",
    "updated_at": "...",
    "created_tx": "...",
    "updated_tx": "...",
    "state": "active",

    "origin": {
      "principal_id": "...",
      "channel": "...",
      "import_id": null
    }
  }
}
```

具体的物理存储表示形式由系统实现决定。

---

## 6.3 `_system`

`_system` 由引擎负责维护。其 `created_at` 和 `updated_at` 时间戳**必须**遵循 §6.5。

普通的 KML **严禁**直接写入：

```text
version
plane_versions
created_at
updated_at
created_tx
updated_tx
state
origin
space_seq
```

`version` 在每次对元素提交变更时递增。`plane_versions` 则为每个**版本平面 (version plane)** 维护一个独立计数器 —— `attributes`（字段与属性）、`structural`（结构引用）、`retention`（留存记录）以及 `facets`（每个 Facet 符号对应一个计数器）—— 且每个计数器仅在该平面发生变更时才递增。`EXPECT VERSION ... OF <plane>`（§35.1）守卫单一平面，因此对一个平面的并发写入不会破坏对另一个平面的乐观锁判定。

---

## 6.4 移除通用元数据黑盒 (Generic metadata bag removed)

KIP 2.0 不再提供规范性的通用作者可写 `metadata` 黑盒。

数据**必须**放置在适当的语义平面中：

```text
语义载荷 (semantic payload)        → 类型化字段 / 属性 (typed fields / attributes)
认知状态 (epistemic state)         → 断言 (Assertion)
证据 (Evidence)                    → 证据 (Evidence)
溯源 (provenance)                  → 活动 / 来源 (Activity / origin)
治理 (governance)                  → 治理状态 (Governance state)
存储生命周期 (storage lifecycle)   → 留存 (retention)
记忆/Profile状态 (mnemonic state)  → 切面 (Facets)
引擎事实 (engine truth)            → _system
```

兼容层**可以**将未映射的 KIP 1 元数据保留在带命名空间的遗留切面中，但**严禁**利用该机制绕过受保护的协议语义。

---
## 6.5 时间戳格式与精度 (Timestamp format and precision)

协议时间戳**必须**采用 UTC 字符串，精度固定为毫秒，规范形式为 `YYYY-MM-DDTHH:mm:ss.SSSZ`，例如 `2026-08-14T03:00:00.123Z`。日期和时间**必须**是有效的日历值；`T` 和 `Z` **必须**大写，秒的小数部分**必须**恰好包含三位十进制数字，整秒也必须带 `.000`。

此约定适用于所有协议时间戳字段与时间值命令参数，包括 `_system.created_at`、`_system.updated_at`、`Assertion.asserted_at`、`Assertion.valid_time.from` / `until`、`Evidence.observed_at`、`Activity.started_at` / `ended_at`、`retention.expires_at`、提交记录、回执及变更信封中的 `committed_at`，以及 `FOR TIME` 和 `DESCRIBE SNAPSHOT AT TIME` 等时间输入。此约定也定义了 `format: "timestamp"`（§9.2、§20.15），包括它在模式包和 Profile 字段中的使用。时间戳是否可以缺省或为 `null`，仍由各字段的既有规则决定；`null` 不是时间戳。

对于缺少秒的小数部分、小数位数不等于三位、使用 `Z` 以外的时区偏移表示、使用数值型纪元时间或日期/时间无效的输入，**必须**拒绝，**严禁**静默补零、舍入、截断或转换。不符合此格式的字符串报 `ConstraintViolation`；非字符串时间戳报 `TypeMismatch`（§87.2）。格式校验不会改写字符串字面量的身份（§9.6）。

引擎生成的时间戳**必须**采用相同的规范形式。若引擎时钟分辨率高于毫秒，则**必须**在输出协议时间戳前截去不足一毫秒的部分。物理存储形式仍由实现决定（§6.2），但协议往返传输和时间比较**必须**保留毫秒值。毫秒精度不保证时钟准确度、唯一性或提交顺序：多次提交**可以**共享同一时间戳；`space_seq` 仍是每个 Space 内的提交顺序坐标。此时间戳约定不改变时长的单位，也不要求任意 Evidence 载荷文本遵循此格式。

---

# 7. 标识符 (Identifiers)

## 7.1 本地标识符 `id` (Local `id`)

每个持久化认知元素都拥有一个不可变的认知中枢本地 `id`。

规范要求：

```text
在认知中枢实现范围内唯一 (unique within the Nexus implementation scope)
对客户端不透明 (opaque to clients)
绝不复用于其他元素 (never reused for another element)
新元素由引擎统一分配 (engine-assigned for new elements)
```

---

## 7.2 名称 `name`

`name` 是可变的接地/显示状态。

允许存在重复的名称。

---

## 7.3 键 `key`

一个概念**可以**拥有一个不可变的空间本地逻辑键 `key`。

`key` **必须**在以下作用域内唯一：

```text
(space_id, lineage of schema_ref, key)
```

该作用域是概念类型的**符号谱系 (lineage)**（§20.14），而非单一特定的精确包版本：在 `Person@1.0.0` 下以 `"alice"` 为键的概念，与包升级到 `1.1.0` 后对键为 `"alice"` 的 `Person` 执行的 upsert，寻址的是**同一个身份**，因此包升级绝不会凭空创建出第二个 `"alice"`。

因此 `key` 是其概念类型*之内*的身份标识，而非跨类型的身份标识：一个 `Person` 与一个 `Topic` 可以同时以 `"alice"` 为键，它们是两个不同的身份。正是这一点，使得以 `(type, name)` 作为身份标识的 1.x 数据库能够把这些名称迁移为键，而不会合并本不相干的概念。

仅指定 `key` 而未指定类型的选择器**可能**匹配到多个概念。运行时**严禁**通过从中挑选一个来解析此类选择器，而应报告 `IdentityConflict`。挑选行为正是 §7.2 针对名称所禁止的"任意挑选赢家"，只不过换成了经由 `key` 发生。

`key` 适用于：

```text
面向模型的幂等身份标识 (idempotent model-facing identity)
稳定的应用程序身份标识 (stable application identity)
从遗留名称身份标识迁移 (migration from legacy name identity)
```

---

## 7.4 规范身份标识 `canonical_id`

一个概念**可以**拥有一个高保证的跨系统规范标识符 `canonical_id`。

设置/修改规范身份标识**必须**遵循比普通属性更严格的身份/治理策略。

未经核实的外部身份声明**应当**表示为“命题 + 断言”；认知记忆 Profile 正为此目的提供了 `same_as` 谓词，用于驱动人工/算法身份审查而非自动合并。

---

## 7.5 客户端键 `client_key`

在历史上相互独立的创建操作**可以**携带一个持久化的客户端逻辑键，以实现重试安全的创建。

示例：

```text
message:42:evidence
tool-run:991:assertion
experience:turn:100
```

`client_key` 与概念的 `key` 互不相同。

---

# 8. 引用 (References)

## 8.1 本地元素引用 (Local Element Reference)

基线引用是指向持久化元素 ID 的同空间引用。

---

## 8.2 规范身份引用 (Canonical Identity Reference)

系统实现**可以**暴露通过校验后的 `canonical_id` 进行引用的能力。

引用解析**必须**遵循治理与身份策略。

---

## 8.3 外部空间引用 (Foreign Space Reference)

跨空间引用属于可选的扩展能力。

它们**必须**是显式的，且**严禁**：

```text
赋予读取权限 (grant read authority)
赋予变更权限 (grant mutation authority)
触发自动遍历 (trigger automatic traversal)
触发自动导入 (trigger automatic import)
```

---

## 8.4 字面量 (Literal)

命题的宾语 (object)**可以**是字面量。

命题的主语 (subject)**严禁**是字面量。

---

# 9. 字面量模型 (Literal Model)

## 9.1 逻辑形态 (Logical shape)

字面量以原始 JSON 标量书写 —— 字符串、数字、布尔值或 `null` (§9.5) —— 其 `datatype` 即为书写它时采用的 JSON 类型：

```text
"+08:00"
42
true
```

概念上字面量是 `{value, datatype}` 二元组 (§9.6)，但该二元组在传输介质上永不显式拼写：位于字面量位置的对象不是字面量，而值需要更多结构的谓词则声明 `format` (§20.15) 或模式定义的值对象 (§9.2)。因此运行时永远不必判定一个对象究竟是字面量还是值。

---

## 9.2 基线标量类型 (Baseline scalar types)

```text
string (字符串)
number (数值)
boolean (布尔值)
null (空值)
```

数组和任意嵌套对象不是基线核心字面量。

结构化数据**应当**使用概念或模式/Profile 定义的值对象 (value objects)。

`datatype` 取这四个名称之一，谓词的 `literal_types`（§20.15）取自同一词汇表；不存在其他基线数据类型。更精细的值形态——时间戳、URI、标识符——是由谓词声明的 `format` 约束（§20.15）或模式定义的值对象：在写入时校验，绝不属于字面量身份的一部分（§9.6）。

---

## 9.3 数值规则 (Numeric rules)

可移植 JSON 数值使用有限的 IEEE 754 binary64。整数值在命令文本、绑定参数、网络计数器和工件中均**必须**处于 `[-9007199254740991, 9007199254740991]` 范围内。该约束同等地适用于整数、小数与指数写法；改变记数法无法绕过该约束。非零下溢至零、非有限值以及超出范围的整数，**必须**在其源数字丢失之前被拒绝。小数值采用 binary64 舍入。对于更大的精确整数或十进制数，使用 Schema 定义的 string/value 对象。

解码器在绑定或脱糖之前**必须**校验源数值词元。将不同的精确整数隐式舍入为同一数值属于不合规行为。规范化工件 Profile 为 `kip-jcs-safe-v1`（§37.7）；先前草案中不支持的数值契约需要显式迁移，而非隐式重新解释。

---

## 9.4 不含语言标签 (No language tag)

基线字面量不携带语言标签，§9.1 也没有为其留出位置：字符串字面量只是字符串本身。多语言文本应在能够陈述其身份规则的地方建模：带有按语言划分属性的 Concept，或由其模式包声明两个带标签字符串如何比较的模式定义值对象（§9.2）。

---

## 9.5 `null`

仅当谓词 Schema 明确允许时，`null` 方可作为语义字面量使用。

对于未知状态，通常**应当**通过缺省/不确定性来表达，而非凭空捏造一个 `null` 事实。

---

## 9.6 规范化形式 (Canonical form)

字面量身份（§12.3）比对规范化形式，运行时在写入时**必须**对字面量进行规范化：

```text
string      NFC 规范化后的 Unicode 标量值；不进行裁剪 (trim)，不进行大小写折叠
number      经过校验的 binary64 数值 (§9.3)：1、1.0 与 1e0 为同一 Literal；
            -0 规范化为 0；数值相等的有效整数与浮点数相等
boolean     按值比较
null        按值比较，仅限谓词允许的场合 (§9.5)
```

两个具有相同规范化 `value` 与 `datatype` 的字面量是同一个字面量。胶囊序列化（§37.7）**必须**输出规范化形式，以便在一个引擎上计算出的摘要能在另一个引擎上复现。

---

# 10. 概念 (Concept)

## 10.1 定义 (Definition)

**概念 (Concept)** 是可被引用的认知实体或类型化认知对象。

概念的存在本身并不证明其在现实世界中的指示对象真实存在。

---

## 10.2 概念形态 (Concept shape)

概念特定字段可包括：

```json
{
  "schema_ref": "kip://...@2.0.0/Person",
  "key": "alice",
  "name": "Alice",
  "canonical_id": null,
  "aliases": [],
  "attributes": {}
}
```

外加通用外壳字段。

---

## 10.3 `schema_ref`

每个概念**必须**通过一个指向确切 Schema 符号标识的 `schema_ref` 来标明其概念类型，
且该 `schema_ref` **必须**能在该空间的 Schema 环境中解析到一个概念类型定义。

不存在"无类型概念"。`schema_ref` 在创建时即固定，因此若运行时铸造出一个不带类型的
概念，那将是一个后续任何写入都无法修复、任何 `{type: …}` 模式都永远匹配不到的元素。

元素依照 `schema_ref` 中的精确版本进行校验。模式匹配与身份判定则使用该符号的谱系（lineage，§20.14），因此在所属模式包升级后，元素依然能通过其本地类型名正常访问。将元素迁移至其谱系下的另一个版本属于 `manage_schema`（§20.10）管辖的模式迁移操作，绝不能通过普通 KML 执行。

---

## 10.4 属性 (Attributes)

概念属性**应当**包含：

```text
显示/配置状态 (display/configuration state)
本地结构化状态 (local structured state)
操作/Profile 取值 (operational/profile values)
```

前提是这些数据不需要独立的认知生命周期。

---

## 10.5 属性提升规则 (Attribute escalation rule)

若某个取值需要独立的：

```text
来源 (source)
置信度 (confidence)
矛盾 (contradiction)
有效时间 (valid time)
撤回 (retraction)
证据 (evidence)
共享 (sharing)
历史 (history)
```

则**应当**将其提升为：

```text
命题 + 断言 (Proposition + Assertion)
```

而非保留为可变属性。

---

# 11. 概念合并 (Concept Merge)

## 11.1 非破坏性合并 (Non-destructive merge)

身份整合**严禁**重写所有历史引用。

若概念 `A` 被合并到概念 `B`：

```text
A 保持可寻址 (A remains addressable)
A 状态变为已合并 (A becomes merged)
A.merged_into = B
未来的规范解析为 A → B (future canonical resolution A → B)
```

合并**严禁**在 `merged_into` 中制造环：若合并目标（经传递解析）已解析回合并源，运行时**必须**拒绝该次合并。这保证规范解析（沿 `merged_into` 追溯至不动点）必然终止。

---

## 11.2 原始历史引用 (Raw historical references)

引用了 `A` 的历史命题在原始历史中**可以**继续引用 `A`。

---

## 11.3 新写入操作 (New writes)

普通的新写入操作通过 `B` 解析实体身份，而引擎审计**必须**保留实际传入的端点以及所使用的解析决策/版本。解析为既有规范命题的 ASSERT 或创建操作，仍保留其自身的输入引用绑定；仅凭规范元组无法恢复该原始意图。有关实体识别修复，参见 §11.5。

---

## 11.4 合并后的命题冲突 (Proposition collision after merge)

若合并后多个命题规范化为同一个元组，运行时**可以**整合规范语义解析，同时保留：

```text
原始命题 ID (original Proposition IDs)
断言引用 (Assertion references)
原始溯源信息 (raw provenance)
历史可查询性 (historical queryability)
```

---

## 11.5 实体识别修复 (Identity repair)

每次合并都是一项受保护的、不可变的身份解析决策，携带 id、源实体、目标实体、行动者来源（actor origin）、基准与解析版本。引擎审计**必须**保留某次写入实际提供的引用及其规范解析结果，包括 `ASSERT` 的各端点。对于调用方已经规范化的引用，引擎仅记录其接收到的内容，且**严禁**声称知晓其从未见过的更早指称对象。

声明了 `identity_repair` 能力（§67.4）的运行时在 `merge_identity` 权限下提供一项受保护的操作，由与其他治理操作相同的受保护控制绑定承载（普通 KML 无法设置 `merged_into`）：

```text
{decision_id, expected_identity_version, action: "withdraw", reason_evidence}
```

该操作**必须**以原子方式执行：

```text
在当前读取中撤回指定的解析决策
校验无环性与身份约束（冲突的键或规范 ID 导致 IdentityConflict 失败）
推进身份版本并发出 identity 控制变更（§36.1）
保留被撤回的决策以供 AS OF 与 HISTORY 查询
```

源实体重新变为可独立解析；原始命题元组与旧断言不发生移动或重写。该修复产生一个在被撤回的解析决策下所做写入的复审集合：若某次写入所提供的原始引用没有歧义，则引导创建显式更正的新断言；若其预期的指称对象已丢失，则保持为 `needs_review`（§57.6）并被排除在自动应用之外。旧解析决策下的依赖项、缓存的认知投影以及导入的映射均被置为失效。

修复是对当前解释的更正，绝非在未保留归属时声称能完美拆分数据，且绝不赋予信任度或权限 —— `same_as`（Profile §7）用于提供复审输入，而非直接修复。不具备该能力的运行时**必须**拒绝该操作，而不是删除并重新创建已合并的源实体。

---

## 11.6 便携键 (Portable keys)

概念的 `key`（§7.3）属于空间本地标识，除非其所属模式包通过 `issuer_namespace`、`key_scope` 与规范化规则声明了可移植身份。胶囊通过键进行的身份映射（§38.2）**必须**同时匹配谱系、已核验的发行方、作用域与规范化后的键。不同所有者空间中的相同本地键否则代表不同的独立身份。

---

# 12. 命题 (Proposition)

## 12.1 定义 (Definition)

**命题 (Proposition)** 是一个不可变、真值中立的语义陈述：

```text
(subject, predicate_ref, object)
```

---

## 12.2 结构形态 (Shape)

```json
{
  "subject": {"id": "C-1"},
  "predicate_ref": "kip://...@1.0.0/timezone",
  "object": "+08:00"
}
```

外加依然适用的通用外壳字段。

---

## 12.3 结构身份标识 (Structural identity)

在同一个记忆空间内，规范命题的身份由其规范元组决定：

```text
规范主语 (canonical subject)
谓词谱系 (predicate lineage, §20.14)
规范宾语 (canonical object)
```

*规范 (Canonical)* 意味着合并解析之后：若端点的 `merged_into` 链（§11.4, §61）最终指向 B，则其规范端点就是 B。元组按写入的原样物理存储，绝不会因合并而被改写；规范化解析仅在身份比较与模式匹配时动态应用（§43.2）。存储的 `predicate_ref` 是命题创建时解析出的精确引用；身份比较时则比较其谱系。因此，在同一模式包的较新版本下执行 `ENSURE PROPOSITION` 将解析为现有的命题，而不会铸造出一个平行的副本；无论槽位内的命题最初是在哪个版本下创建的，`BELIEF SLOT` 都能看到该槽位内的全部 Assertion。

---

## 12.4 唯一性 (Uniqueness)

一个空间**应当**为每个语义元组维护至多一个规范的活动命题。

并发创建**必须**确定性地解析为单一规范语义标识。

---

## 12.5 不可变性 (Immutability)

创建之后，元组**严禁**被修改。

更改：

```text
subject (主语)
predicate (谓词)
object (宾语)
```

将创建/解析为另一个命题。

---

## 12.6 无原生认知字段 (No epistemic fields)

命题原生**严禁**承载：

```text
confidence (置信度)
asserted_by (断言主体)
source (来源)
observed_at (观测时间)
valid time (有效时间)
stance (立场)
retraction (撤回)
```

---

## 12.7 否定立场与布尔假的区别 (Negative stance vs boolean false)

以下两者在概念上截然不同：

```text
对命题 P 的断言立场 stance = reject

命题的宾语 object = false
```

Schema **可以**将布尔候选值关联为互斥关系，但核心层**必须**保持这种结构上的区分。

---

# 13. 断言 (Assertion)

## 13.1 定义 (Definition)

**断言 (Assertion)** 是对恰好一个命题在历史上可归属的认知承诺。

---

## 13.2 概念形态 (Conceptual shape)

```json
{
  "proposition": {"id": "P-1"},
  "asserted_by": {"id": "C-actor"},

  "stance": "support",
  "mode": "stated",
  "confidence": 0.9,

  "asserted_at": "...",

  "valid_time": {
    "from": "...",
    "until": null
  },

  "evidence": [
    {
      "id": "E-1",
      "role": "support"
    }
  ],

  "context_refs": [],

  "lifecycle": {
    "status": "active",
    "supersedes": [],
    "superseded_by": [],
    "retracted_at": null
  }
}
```

外加通用外壳字段。

每个 `valid_time` 端点可以是一个精确的 Timestamp（§6.5）、`null`，或用于表示仅知晓处于某个范围内的瞬间的**时间界限**（time bound）`{earliest, latest}`（§25.5）。缺失的 `from` 意味着该值的开始时间不晚于该主张被作出的时间 —— 认知投影将其解读为界限 `{latest: asserted_at}` —— 未闭合的 `until` 意味着断言未声明结束时间，而非该值永久成立（§25.2、§25.4）。

`asserted_at` 是行动者作出该主张的瞬间，绝不是 Brain 记录它的瞬间。对于从捕获的源材料中提取的主张，它是源的 `observed_at` 或源本身记录的瞬间。当未写明 `from` 时，它是该主张的起始键（start key，§25.4），因此晚于作出时间才记录的主张**必须**携带其原始时间：若写入记录时间，一条旧主张将获取今天的起始键，从而终结它在实际上早于的当前值。

---

## 13.3 `asserted_by` (断言主体)

`asserted_by` 是语义行动主体。

它不同于：

```text
_system.origin.principal_id
```

后者用于标识经过身份认证的执行调用主体。

`context_refs` 是可选的（OPTIONAL）：指向限定断言适用范围的 Concept 引用 —— 即该立场成立的情境、目的或领域（§25.3）。它在创建时通过 `SET FIELDS` 设置，属于不可变载荷的一部分（§13.7）；上下文匹配**必须**遵循 §25.3 中的集合包含基线；显式版本化的策略**可以**添加声明的继承规则。限定了上下文的断言对于未提供上下文的请求是不适格的（`context_mismatch`）。

---

## 13.4 立场 (Stance)

基线立场包括：

```text
support (支持)
reject (拒绝/反对)
uncertain (不确定)
```

---

## 13.5 模式 (Mode)

基线模式包括：

```text
observed (观测所得)
stated (他人陈述/口述)
inferred (推理所得)
predicted (预测得出)
hypothetical (假设/设想)
imported (外部导入)
```

模式本身不会自动赋予信任度。

---

## 13.6 置信度 (Confidence)

`confidence` 是可选的；当存在时，其取值范围在 `[0,1]` 之间。

其语义为：

> 该断言对其自身立场的主张力度有多强。

**严禁**将其解释为：

```text
源信任度 (source trust)
大脑信念概率 (Brain belief probability)
记忆强度 (memory strength)
显著性 (salience)
效用度 (utility)
```

缺少置信度并不等同于 `0`、`0.5` 或不可信。

---

## 13.7 不可变的断言载荷 (Immutable assertion payload)

创建之后，历史认知载荷**应当**保持不可变，包括：

```text
proposition (命题)
asserted_by (断言主体)
stance (立场)
mode (模式)
confidence (置信度)
asserted_at (断言时间)
valid_time (有效时间)
context_refs (上下文引用，§13.3)
Evidence citations (证据引用，创建时固定，§17.5)
```

---

## 13.8 修订 (Revision)

若认知承诺发生实质性改变，应当创建一个新的断言。

不得直接修改旧断言的置信度/立场/取值来代表当前信念。

---

# 14. 断言生命周期 (Assertion Lifecycle)

基线状态包括：

```text
active (活跃)
retracted (已撤回)
superseded (已废弃替代)
expired (已过期)
```

---

## 14.1 已撤回 (Retracted)

撤回意味着断言者或授权代表撤销了该断言。

若未发生真实的撤销行为，管理审查**严禁**虚假地将断言标记为已撤回。

---

## 14.2 已废弃替代 (Superseded)

替代意味着在兼容的主体、上下文与修订血统中，一个较新的断言取代了较旧的断言。

兼容指三者同时满足：相同的规范 `asserted_by` 行动者；相同的命题，或者（对于数值更正）具有相同规范主语与相同谓词谱系（§20.14）的命题；以及相同的规范 `context_refs` 集合（§25.3）。任一项不同的替换断言都将失败并报错 `SupersessionMismatch`：废弃替代绝不会把主张转移给另一个行动者，也绝不会把它移入另一个作用域。仅在作用域上出错的主张（例如只在工作中成立，却被陈述为普遍成立）应当撤回（§14.1），并重新断言带作用域的主张。

替代属于**修订**：取代的断言声称被取代的断言在其覆盖的时间范围内是错误的 —— 无论是取值错误，还是其声称的区间错误。因此，认知投影针对每一次 `FOR TIME`（而不仅限于当前）都会丢弃被取代的断言。

若只更正数值，Formation **必须**显式保留被更正的现实世界有效区间，同时将 `asserted_at` 设为此次更正的时间。复制原先写明的各端点；若原 `from` 缺失，将其显式具体化为 `{latest: <原 asserted_at>}`，而不能再次省略。在替换断言上省略 `from` 会使用更正时间（§25.2），使更正后的数值在更早时间处于未决状态。若更正同时修改区间，则写入来源实际更正后的区间；supersession 绝不自动推断或继承区间。

废弃替代不是普通的分歧争议，且绝不是记录现实世界随时间变迁的方式。曾经成立但后来不再成立的值，由一条从变迁发生时开始的新 `active` 断言记录：较早的开放式断言通过时间继承（temporal succession，§25.4）被其继任者终结，保持 `active` 状态，并继续回答“当时何者为真”（§48.4、附录 G.4）。对于纯粹终止而没有继任者的新值，由同一行动者从变迁日期起发表一条相反立场的断言予以终结（附录 F.2）。运行时和大脑**严禁**使用 supersession 来记录世界变迁：取代一条在其所属时间内曾经为真的主张，相当于把行动者的历史篡改为其从未犯过的错误，并抹去了本协议旨在保留的历史。

废弃替代（Supersession）、世界变迁（§25.4）与录入修复（recording repair，§57.8）属于三种截然不同的历史：废弃替代表示行动者的主张是错误的；时间继承表示现实世界发生了变迁；录入修复表示 Brain 记录了行动者从未主张过的内容。

---

## 14.3 已过期 (Expired)

`expired` 是一种**计算得出**的状态，绝不是存储状态：凡是其有效区间（§25.2、§25.4）在投影的 `valid_at`（`FOR TIME`）或之前结束的断言，无论是由其自身的 `until` 还是由继任者终结，对于该投影而言即为 `expired`。没有任何 KML 语句能直接产生该状态，变更信封（Change Envelope）绝不携带它，存储的生命周期状态仍然为 `active`、`retracted` 或 `superseded`。`HISTORY` 不会显示向 `expired` 的状态流转，因为该状态从未被提交。

该状态是根据现实世界有效时间计算得出的，并与存储留存期严格区分。时间区间为左闭右开 `[from, until)`（§25.2）。

---

# 15. 证据 (Evidence)

## 15.1 定义 (Definition)

**证据 (Evidence)** 是被断言引用或用于溯源的可寻址认知构件。

---

## 15.2 证据分类体系 (Evidence classes)

推荐的基线类别：

```text
observation (直接观测)
user_statement (用户陈述)
agent_statement (智能体陈述)
tool_result (工具执行结果)
measurement (测量数据)
message (消息通信)
document (文档材料)
web_resource (网络资源)
external_assertion (外部系统断言)
human_feedback (人工反馈)
derived_result (衍生计算结果)
outcome (结果证据)
```

模式/Profile 扩展**可以**添加带命名空间的类别。

---

## 15.3 概念形态 (Conceptual shape)

```json
{
  "evidence_class": "tool_result",

  "payload": {
    "mode": "inline|external",
    "inline": null,
    "content_ref": null
  },

  "content_digest": "sha256:...",
  "media_type": "application/json",
  "observed_at": "...",

  "source": [],
  "generated_by": null,

  "lifecycle": {
    "status": "active",
    "corrects": [],
    "corrected_by": []
  }
}
```

---

## 15.4 证据身份标识 (Evidence identity)

内容摘要 (content digest) 相同并不必然代表属于同一个证据。

对同一构件的两次独立观测可能是两个不同的证据事件。

---

## 15.5 证据不可变性 (Evidence immutability)

原始证据载荷与观测身份**应当**保持不可变。

若证据构件有误，**应当**通过创建新证据并建立修正血统来进行纠错。

不可变性禁止的是把载荷改写成另一个值，而非授权范围内的销毁：载荷清除（§60.6）抹除的是字节本身，证据记录、`content_digest`、引用关系与溯源角色均完整保留。

---

## 15.6 证据角色具有上下文相关性 (Evidence role is contextual)

相对于某个特定断言，证据被引用的角色可以是：

```text
support (支持佐证)
challenge (质疑反驳)
context (背景上下文)
```

---

## 15.7 结果证据 (Outcome Evidence)

**结果证据 (Outcome Evidence)**（`evidence_class: "outcome"`）记录一次决策、行动或程序试用发生之后，现实世界实际产生的客观反馈。它是**后果通道 (consequence channel)**：使后续裁决能够对照被客观记录的现实 —— 而非行动者自身的单方陈述 —— 来评定认知。

结果证据**应当**由仪器化组件写入 —— 遥测、验证器、测试装置、工具，或人工审查者 —— 经由运行时摄取路径（§71.1），使载荷以传输原样进入并保持原样（不变式 33）。

行动者对其**自身行动结果**的陈述**严禁**被记录为 `outcome` 证据。它是 `agent_statement`（或 `user_statement`）：可作为上下文引用，但永远不是被评定的后果本身。对仪器输出进行摘要或重新转述得到的是 `derived_result` 而非 `outcome`，且衍生转换绝不会增加认知独立性（§23.1）。

在开放协议中，这一分离是**可审计的**而非密码学上绝对的。引擎底层起源（§2.5）始终记录写入元素的已认证主体 (Principal)；治理**应当**支持将 `outcome` 类证据的创建限定于指定的仪器化主体；通道的任何消费者 —— 生命周期裁决、信任校准（§22.6）、效用校准 —— **必须**能够追踪其所评定之每个结果的起源链，且**应当**拒绝起源不符合其策略的结果。

每项结果证据**应当**携带一个**任务族 (task family)**：即其所属的带命名空间的可比后果流（例如 `"deploy/rollback"`、`"outreach/reply"`）。被评定的认知通过携带相同的任务族名称来订阅对应的数据流，因此仪器无需预先知晓哪些模式规则会消费其写入的数据。认知记忆 Profile（Cognitive Memory Profile）定义了标准的 `OutcomeRecord` 切面（任务族、结果状态、影响幅度）以及消费该通道的技能生命周期机制。

任务族用于定位候选的比对素材；它绝不直接归因后果，也绝不自动定义基线。结果通过仪器化写入的 `outcome_observation` Activity 对决策进行评分，该 Activity 将实际的尝试（Attempt）、决策与结果证据（Outcome Evidence）建立溯源链接。标准 Profile 在执行前将尝试绑定到确切的技能修订版本（SkillRevision）与试用。对同一次尝试的多次观察，在每个度量指标/时间窗口内保持为一个抽样单元。未链接的结果保留在数据流素材中，直至显式的可比基线选择准入它们。配套规范[已验证学习](./brain/KIP-2.0-Validated-Learning_CN.md)定义了独立尝试、可比性与保留的回放输入；仅凭共享的任务族或规则摘要无法证明上述任何一项。

写入 `outcome` 类的证据及链接它的观测活动，需要持有 `record_outcome` 权限（§29.8）。

通过数据导入进来的 outcome 携带 `_system.origin.import_id`（§6.2）。它是在其他系统由本地从未授权过的仪器观测到的：它属于可供阅读的普通证据，绝不能作为本地的评定打分，打分消费者**必须**排除此类导入的 outcome（§41.6）。

---

# 16. 活动 (Activity)

## 16.1 定义 (Definition)

**活动 (Activity)** 是一个溯源元素，表示转换、处理、推理、审查、导入、巩固或其他认知/运行时活动。

---

## 16.2 基线类别 (Baseline classes)

示例：

```text
extraction (提取)
tool_execution (工具执行)
human_review (人工审查)
inference (推理衍生)
summarization (摘要归纳)
semantic_consolidation (语义巩固)
procedural_consolidation (程序巩固)
skill_compilation (技能编译)
import (导入)
schema_migration (模式迁移)
entity_merge (实体合并)
experience_formation (经验形成)
belief_revision (信念修订)
```

---

## 16.3 概念形态 (Conceptual shape)

```json
{
  "activity_class": "inference",
  "started_at": "...",
  "ended_at": "...",

  "inputs": [],
  "outputs": [],
  "associated_actors": [],

  "parameters_digest": "sha256:...",
  "status": "completed"
}
```

---

## 16.4 活动不等于事务 (Activity is not Transaction)

活动描述的是处理过程/溯源关系。

事务描述的是原子的持久化状态跃迁。

---

## 16.5 溯源拓扑 (Provenance topology)

KIP **应当**支持概念上等价于如下形式的溯源结构：

```text
input (输入)
  ↓
Activity (活动)
  ↓
output (输出)
```

---

## 16.6 终态活动不可变性 (Terminal activity immutability)

进入终态之后：

```text
completed (已完成)
failed (失败)
cancelled (已取消)
```

活动的骨干溯源拓扑**应当**保持不可变。

后续纠错应当通过创建另一条活动/审计记录来表示。进入终态的 Activity 在提交时捕获由引擎维护的 `_system.input_versions` 与 `_system.output_versions`，包括最终输出版本。对于派生写入，输入版本对照显式的 DependencyBasis 读取钉固值进行校验，而不是根据提交时的当前状态盲目猜测。输出版本标识实际提交的输出。未钉固的审计 Activity 可以报告事务快照版本，但**绝不能**声称这些版本证明行动者实际消费了它们。这些映射不由作者直接写入，且不能替代保留的回放工件。

---

# 17. 结构引用 (Structural References)

## 17.1 定义 (Definition)

**结构引用 (Structural Reference)** 是记录之间的拓扑结构，而非客观世界层面的语义命题。

示例：

```text
Assertion → Evidence (断言 → 证据)
Evidence → Activity (证据 → 活动)
Activity → inputs/outputs (活动 → 输入/输出)
Experience → ExperienceStep (经验 → 经验步骤)
Skill → current_revision SkillRevision (技能 → 当前修订版本 SkillRevision)
```

---

## 17.2 核心区别 (Distinction)

```text
(Alice, prefers, DarkMode)
    语义命题 (semantic Proposition)

Experience.has_step → Step
    结构引用 (Structural Reference)
```

运行时**严禁**静默将其中一种转换为另一种。

---

## 17.3 认知意义 (Epistemic meaning)

结构的存在本身不需要附加断言立场。

若针对某种结构关系本身的陈述需要进行认知处理，应将其单独建模为语义命题。

当结构关系随后变得具有认知意义时，不要重写拓扑结构。保留结构引用的同时，添加针对该关系的语义命题 + 断言（即*语义阴影 / semantic shadow*）：结构边保持为记录事实，而语义阴影则承载立场、证据、有效性与可争议性。

---

## 17.4 有序结构引用 (Ordered Structural References)

结构字段**可以**被声明为**有序 (ordered)**。

对于有序字段，引擎针对每个源元素维护该引用的稳定、密集、从零开始的全序：

```text
未指定显式索引添加的引用按变更顺序追加
显式 {index: n} 赋值声明预期的从零开始的位置
单次变更计划中冲突的显式位置必须校验失败
超出当前稠密范围 0..len 的显式 {index: n} 必须校验失败（位置是稠密的；追加即 len）
已提交的顺序必须密集 (0..n-1) 且确定
```

查询将每个引用的当前位置暴露为虚拟字段：

```text
?edge.index
```

绑定在结构模式上 (§43.7)。无序字段不暴露索引。

顺序仅属于记录拓扑：

```text
索引顺序 ≠ 因果关系 (index order ≠ causality)
```

被引用元素之间的因果声明属于语义命题 + 断言（对于 ExperienceStep，参见认知记忆 Profile 的 `caused_by` 谓词）。

---

## 17.5 结构变更 (Structural mutation)

可变概念上的结构引用以 SET/UNSET 成对书写，与属性、切面一致：

```text
SET STRUCTURAL   { (field, target) {options} }    添加一条引用
                                                  （单值基数字段：替换之）
UNSET STRUCTURAL { (field, target) }              移除该条引用
```

移除按单条引用进行。从有序字段移除后，其余顺序重新致密化（§17.4）。基数在提交时校验：移除必填字段的最后一条引用将失败。

记录类元素不受影响。断言、证据与终态活动的拓扑保持不可变（§13.7、§15.5、§16.6）；未终态的活动通过 `TRANSITION ... TO "completed" SET STRUCTURAL` 敲定其引用（§52.5）。记录上错误的引用以新记录纠正，绝不以移除纠正。

---

# 18. 切面与 Profile (Facets and Profiles)

## 18.1 切面 (Facet)

**切面 (Facet)** 是附加到核心元素上的带命名空间且经过校验的扩展对象。

示例：

```json
{
  "facets": {
    "kip://profiles/cognitive-memory@2.0.0/MnemonicState": {
      "memory_strength": 0.8,
      "salience": 0.9
    }
  }
}
```

---

## 18.2 切面约束 (Facet restrictions)

切面**严禁**绕过核心层的：

```text
不可变性 (immutability)
治理规则 (Governance)
来源记录 (origin)
认知区分 (epistemic distinctions)
```

模式包**可以**将某个 Facet、Facet 字段或结构字段声明为**计算得出 (computed)**：引擎在求值读取时从其他状态推导其值。计算成员是只读的——对它的写入以 `ConstraintViolation` 失败——没有版本平面，绝不作为状态导出，也绝不成为证据。它的存在是为了让只有一个权威来源的值（不可变记录、Activity 溯源、衰减策略）能够方便地读取，而无需第二份可能与之不一致的可写副本。

---

## 18.3 认知记忆 Profile (Cognitive Memory Profile)

认知记忆 Profile **应当**至少为以下对象定义类型/切面/结构字段：

```text
Event (事件)
Experience (经验)
ExperienceStep (经验步骤)
Insight (洞见)
Commitment (承诺)
Watch (守望)
Skill (技能) / SkillRevision (技能修订版本)
SleepTask (睡眠/固化任务)
SelfModel (自我模型)
WorkingState (工作状态)
MnemonicState (记忆状态)
DecisionRecord (决策记录)
OutcomeRecord (结果记录)
```

具体的 Profile 模式包版本与核心层相互独立。

---

## 18.4 记忆信号 (Mnemonic signals)

推荐的信号：

```text
memory_strength (记忆强度)
salience (显著性)
utility (效用度)
```

这些信号必须与认知层面的置信度/信任度保持严格区分。

---

# 19. 留存与遗忘 (Retention and Forgetting)

KIP 严格区分多种不同形式的遗忘与移除机制：

```text
认知层面的撤回/废弃替代 (epistemic retraction/supersession)
记忆层面的衰减减弱 (mnemonic weakening)
归档 (archive)
墓碑标记 (tombstone)
治理层面的排除隔离 (Governance exclusion)
载荷清除 (payload purge)
物理清除 (physical purge)
```

**严禁**将上述机制等同视之。

---

## 19.1 留存 (Retention)

通用留存控制挂钩**可以**包括：

```text
retention_class (留存类别)
expires_at (过期时间)
legal_hold (法律保全/诉讼保全锁定)
```

`retention_class` 与 `expires_at` 是存储生命周期，而绝非世界有效性（§19.2）。`legal_hold` 阻断抹除：它究竟阻断什么见 §60.3，它如何作用于载荷清除见 §60.6。

---

## 19.2 留存过期与有效时间的区别 (Retention expiry vs valid time)

```text
retention.expires_at
    存储 / 生命周期 (storage/lifecycle)

Assertion.valid_time.until
    现实世界的适用期 (world applicability)
```

两者完全不同。

---

## 19.3 物理清除 (Physical purge)

物理清除是高影响操作。

对证据/反驳证据的物理清除**应当**格外审慎并接受全面审计。

在策略允许的情况下，物理清除**应当**保留一个摘要存根 (§60.3)，以确保在原始字节被销毁后，审计链条与溯源根标识仍能持久存在。

仅针对证据载荷字节的销毁使用载荷清除 (§60.6)，它保留证据记录本身。

---

# 20. 模式包 (Schema Packages)

## 20.1 用途与定位 (Purpose)

模式包 (Schema Packages) 为 KIP 数据定义权威的语义契约。

Schema 不仅仅用于数据校验：它定义了类型、谓词、切面、结构字段、约束规则、别名、兼容性以及面向模型的语义内涵的唯一标识。

---

## 20.2 模式包引用语法 (Package reference grammar)

基线概念语法：

```text
kip://<package-path>@<exact-version>[/<symbol>]
```

示例：

```text
kip://core@2.0.0
kip://core@2.0.0/Assertion
kip://profiles/cognitive-memory@2.0.0/Experience
kip://ldclabs/organization@1.3.0/works_for
```

---

## 20.3 模式包路径 (Package path)

推荐的路径语法：

```text
小写 ASCII 分段 (lowercase ASCII segments)
分段以 "/" 分隔
分段字符集：
    a-z
    0-9
    "-"
```

形式化词法语法**可以**在后续更新中进一步收紧。

---

## 20.4 精确版本持久化 (Exact-version persistence)

持久化的 KIP 状态**必须**保存确切的 Schema 版本标识。

版本范围/浮动别名**仅可**在持久化之前的符号解析阶段使用。

---

## 20.5 符号类别 (Symbol kinds)

模式包**可以**定义的符号包括：

```text
Concept Type (概念类型)
Predicate (谓词)
Facet (切面)
Structural Field (结构字段)
constraint/rule descriptors (约束/规则描述符)
aliases (别名)
migration descriptors (迁移描述符)
model hints (模型提示)
```

模式包字段或切面（Facet）定义**可以**携带 `value_schema`，即 JSON Schema 2020-12 约束。合规的加载器**必须**解析其钉固的 Schema 依赖项，并在字段可变性与引用约束之外对其进行校验；不支持的契约将导致激活失败，绝不能被静默忽略。标准 Profile 在其 `validation_schemas` 清单中按摘要钉固了伴随 Schema。切面的 `attachment` 约束（`activity_classes` / `terminal_only`）与 `applicable_to` 一道具有强制约束力；终态记录字段绝不能通过修改 Activity 类别、UPDATE 或 UNSET 来绕过。

验证 Schema 锁定**必须**包含 `$ref` 与 `$dynamicRef` 的可传递 Schema 资源闭包，以实际的 Schema `$id` 为键，包括使用 HTTPS 而非 URN 标识的依赖项。所有锁定的 Schema 必须仅使用这些经校验的资源以及验证器的 JSON Schema 元模式完成编译。任何未解析或未钉固的资源均会导致激活失败；先前缓存的或通过网络拉取的 Schema 绝不能暗中提供支持。

模式包定义可以为嵌套元素引用声明具型的 `reference_paths`（胶囊伴随规范 §41.7）。这些路径及其命名空间对闭包校验和 Capsule 映射具有约束力；无法支持这些路径的加载器必须拒绝激活，严禁将 ID 视为任意文本处理。可选的缺失/null 引用保持缺失/null。即使 JSON Schema 校验器仅将 `format` 视为纯注解，时间戳格式校验也必须包含真实的日历合法性校验。

---

## 20.6 本地名称 (Local names)

当本地名称（例如）：

```text
Person
timezone
MnemonicState
has_step
```

能够通过当前活动的 Schema 环境无歧义解析时，KQL/KML/META **可以**直接使用它们。

---

## 20.7 歧义别名 (Ambiguous aliases)

若本地符号存在歧义，运行时**必须**报错失败，严禁擅自猜测。

推荐错误代码：

```text
SchemaSymbolAmbiguous
```

---

## 20.8 Schema 环境 (Schema Environment)

**Schema 环境 (Schema Environment)** 是针对特定记忆空间当前生效的模式包版本集以及别名/默认值解析规则的精确组合。

它属于受保护的治理状态。

---

## 20.9 Schema 锁定 (Schema Lock)

记忆空间**应当**维护确切的 Schema Lock 或等价的确定性环境记录。

---

## 20.10 Schema 变更操作 (Schema mutation)

普通的 KML **严禁**执行以下操作：

```text
安装模式包 (install packages)
激活模式包 (activate packages)
修改默认配置 (change defaults)
修改别名 (change aliases)
封禁模式包 (block packages)
```

这些操作必须通过受保护的 Schema/治理操作完成。

---

## 20.11 模式包构件 (Package artifact)

模式包构件**应当**具备以下特征：

```text
不可变 (immutable)
带版本号 (versioned)
可哈希 (hashable)
可选用数字签名 (optionally signed)
依赖关系显式声明 (dependency-explicit)
默认不可执行 (non-executable by default)
```

---

## 20.12 仅校验模式加载 (Validation-only loading)

内嵌于认知胶囊中的模式包**可以**仅临时加载用于：

```text
验证 (verification)
校验 (validation)
预览 (preview)
```

而无需在目标记忆空间中正式激活。

---

## 20.13 核心内置模式包 (The Core Package)

`kip://core` 是一个**由本规范自身定义的虚拟内置模式包**。

```text
其版本即为协议版本 (对于本规范即为 kip://core@2.0.0)
它在每个 Schema 环境中隐式处于激活状态
严禁停用、替换或遮蔽它
它没有独立的模式包物理构件
对 kip://core 的依赖声明可以省略构件摘要；其身份标识即为协议版本
```

`kip://core@2.0.0` 导出以下符号。

**核心元素类型** (可引用为例如 `kip://core@2.0.0/Assertion`):

```text
Concept (概念)
Proposition (命题)
Assertion (断言)
Evidence (证据)
Activity (活动)
```

**保留的核心结构字段** (由源元素的核心类型直接解析，而非通过包别名):

```text
evidence       Assertion → Evidence            带角色限定的证据引用 (§56.2)
source         Evidence  → Concept | Evidence  观测/构件的来源
generated_by   Evidence  → Activity            产出该证据的活动
inputs         Activity  → any Core element    溯源输入元素
outputs        Activity  → any Core element    溯源输出元素
associated_actors  Activity  → Concept         参与该过程的语义行动者（非授权方，非 Principal）
```

**核心注册枚举值**:

```text
stance                support | reject | uncertain
mode                  observed | stated | inferred | predicted | hypothetical | imported
Assertion lifecycle   active | retracted | superseded | expired (计算得出，§14.3)
Evidence lifecycle    active | corrected (§57.2)
Evidence role         support | challenge | context
Activity status       pending | running | completed | failed | cancelled
Activity terminal     completed | failed | cancelled
belief status         accepted | rejected | contested | uncertain | insufficient
```

模式包**严禁**在其解析作用域内定义或设置别名来遮蔽保留的核心符号名称。文档注明为可扩展的注册项（例如 `activity_class` 取值）**可以**通过包注册扩展添加新值。

---
## 20.14 符号谱系 (Symbol Lineage)

一个 Schema 模式符号具有两重身份：

```text
精确身份 (exact identity)      kip://<package-path>@<exact-version>/<symbol>
谱系身份 (lineage identity)    kip://<package-path>/<symbol>
```

精确身份是持久化状态所保存的内容（§20.4），也是合法性校验所依据的准绳：元素依据其 `schema_ref` 所指明的定义进行校验，Proposition 的 object 依据其 `predicate_ref` 所指明的 Predicate 定义进行校验。

谱系身份则是**实体身份识别与模式匹配**所依据的基准。所有按符号进行比较、匹配或去重的规则均在谱系层面运作，使在同一模式包的不同版本下写入的元素始终保持为同一个认知群体：

```text
键唯一性 (key uniqueness)              §7.3
命题元组身份 (Proposition tuple identity) §12.3
type: / MATCH 语法糖                   §43.1, §54.4
模式中的谓词解析                       §43.2, §46, §47, §55
切面与结构字段名称                     §44.1, §17
胶囊身份映射                           §38.2
```

规则：

- 本地名称解析为一个谱系，而非单一版本。仅当两个不同的包路径导出了同名符号时，才会发生歧义（§20.7）。
- 读取操作能看到谱系中所有可读的版本。创建元素的新写入操作将其绑定至当前 Schema 环境中该谱系的当前写入版本。
- 同一包路径下定义相同符号名的两个版本，定义的是同一个谱系。若包需要表达不同的语义，**必须**使用不同的符号名或不同的包路径；即使内容完全相同，分支 fork 也是不同的谱系。
- 较新版本**可以**声明符号更名（指明其继承者）或废弃。解析与身份遵从声明的更名；废弃的符号在该版本终止其谱系，但绑定到较早版本的元素依然可被读取。
- 将元素的精确 `schema_ref` 更改为同一谱系下的另一个版本属于 `manage_schema`（§20.10）管辖的模式迁移，绝不能通过普通 KML 执行。

若无此规则，模式包升级将人为割裂记忆：在旧版本下写入的未决 Commitment 将不再匹配 `{type: "Commitment"}`，按 `key` 执行的 upsert 将铸造出重复项，在较新 Predicate 版本上的 `BELIEF SLOT` 查询将在堆满断言的槽位上荒谬地报告 `insufficient`。

---

## 20.15 谓词定义字段 (Predicate definition fields)

谓词定义承载了 §12.7、§24 和 §25 所引用的各项声明。模式包**必须**使用以下字段进行表达：

```text
subject               {concept_types: [...]} | {kinds: [...]}
object                {concept_types: [...]} | {kinds: [...]} | {literal_types: [...]}
                      外加 nullable: true（当 null 属于允许的 object 时，§9.5），
                      以及 format: "timestamp" | "uri" | <package-defined name>
                      （用于谓词对其形状施加约束的字符串字面量，§9.2；format 在写入时校验，绝不影响身份；
                      timestamp 遵循 §6.5）
functional            true  → 每个主语在特定世界有效时间下至多有一个被接受的 object；
                              多个值构成冲突集 (§25.1)
functional_by         "object_type" → 在共享 Concept Type 谱系的候选对象所属的每个分区内函数化：
                              每个主语和分区在特定世界有效时间下至多有一个被接受的 object
                              (§25.1)；严禁与 functional: true 混用，且 object 必须声明为
                              Concept（{kinds: ["Concept"]} 或 concept_types）：Literal 没有
                              用于分区的 Concept Type
open_world            true  → 命题不存在代表依据不足 insufficient (§24)
                      false → 当前 Space 快照对该谓词具备权威性，缺失可视为封闭世界否决 (§24.2)
complete              true  → 函数槽位的候选对象具有排他性：接受一个即自动拒绝其他 (§25，排他值)
boolean_completeness  true  → 对于布尔值谓词，object 为 false 即为 object 为 true 的否定 (§12.7)；
                              为 false 时两者在结构上保持为不同主张
temporal_conflict     "overlapping_valid_time" → 两个被接受的值仅在其有效时间区间重叠时才冲突 (§25.2)
                      "none" → 值之间永远不在时间上冲突
```

字段缺失时的默认值：`functional: false`，`functional_by` 缺失，`open_world: true`，`complete: false`，`boolean_completeness: false`，`temporal_conflict: "overlapping_valid_time"`。认知投影策略**可以**比声明更严格，但绝不能更宽松：它不能将 `open_world: true` 的谓词视为封闭世界。

**槽位 (slot)** 是函数式谓词的 主语–谓词 对；对于 `functional_by` 谓词，它是 主语–谓词–分区 三元组。本规范关于函数式槽位陈述的每一条规则 —— 冲突集（§25.1）、`complete`、时间继承（§25.4）、`BELIEF SLOT`（§47）—— 均按每个分区独立适用。`functional_by` 适用于候选备选项之间的偏好等关系：同一种类别的两个选项相互竞争，而针对不同类别的偏好则可以共存。分区是选项的概念类型，因此选项 Concept **必须**按照其所属类别（某种配色方案、某种编辑器）进行定型，绝不能使用通用兜底类型：共享通用兜底类型的选项属于同一个分区，较新者将终结较旧者，无论它们具体针对什么。若尚无已安装的包对该类别命名，则由草稿词汇提供（§20.16）。

---

## 20.16 草稿词汇 (Draft vocabulary)

大脑会遇到任何已安装模式包均未命名的关系。强行要求此类认知仅保留为证据会导致其丢失；而授予大脑 `manage_schema` 权限则会赋予普通认知以控制平面的权威。声明了 `draft_vocabulary` 能力（§67.4）的 Space 保留一套**草稿词汇**：位于保留路径 `kip://local/draft` 的 Space 本地模式包，仅可通过 KML 语句 `DEFINE` 在 `propose_schema` 权限（§29）下进行扩展。

```prolog
DEFINE CONCEPT TYPE "Instrument" {
  description: "A musical instrument."
}

DEFINE PREDICATE "main_instrument" {
  description: "The instrument the subject mainly plays.",
  subject: {concept_types: ["Person"]},
  object: {concept_types: ["Instrument"]},
  functional: true
}
```

规则：

- 模式包路径前缀 `local/` 保留给 Space 本地包。草稿谱系由其宿主 Space 限定：胶囊身份映射（§38.2）保持源端的 `kip://local/...` 符号带有源命名空间，**严禁**按名称与目标端的草稿符号合并。若导入要在某个源草稿符号下写入元素，则需要在导入的映射工件（胶囊配套规范 §41.7）中，把该符号显式映射到目标端同一类别的符号 —— 目标端的草稿符号或某个已安装包的符号。未映射的源草稿符号将失败并报错 `SchemaPackageUnavailable`，错误中列出每一个未映射的符号；导入方绝不按名称映射，也绝不为它们合成目标端模式包。
- `DEFINE` 仅可追加。若该名称已是模式环境中同一类别的某个符号 —— 来自 Core、Profile、Space 模式锁中任何状态的任何包，或较早的草稿符号 —— 则失败并报错 `SchemaSymbolConflict`；保留的 Core 名称（§20.13）对所有类别都冲突。符号类别是各自独立的命名空间，与模式包内部一致。草稿符号绝不遮蔽其他符号，且定义后绝不变更。之后激活的包若导出了与某个草稿符号同名的符号，则该本地名称变为歧义（§20.7），直至该草稿符号晋升到它为止。
- 定义体是该类别之包定义（`schemas/kip-schema-package.schema.json`）去掉 `ref` 与 `kind` 后的主体，这两项由运行时补全。两种类别都**必须**提供字符串 `description`：它是后来的读者所能获得的该符号的唯一含义。参数在任何检查之前完成绑定；下文未列出的成员一律失败并报错 `ConstraintViolation`。
- 草稿谓词**可以**声明 `subject`、`object`、`functional`、`functional_by`、`open_world`、`complete`、`boolean_completeness` 与 `temporal_conflict`，其含义与默认值见 §20.15。省略的 `subject` 或 `object` 表示该端点不受约束，因此按宾语概念类型分区的 `functional_by` 需要声明为概念的宾语。它**严禁**声明 `open_world: false` 或 `complete: true`：封闭世界解读与排他值完备性是对数据权威性的主张，唯有已安装的正式包方可声明。
- 草稿概念类型**可以**声明 `attributes: {open: true, fields: {...}}`，每个字段声明 `type`（§9.2 的名称或其数组），并可选声明 `description`。它不声明任何必填属性、其他字段成员、切面（Facet）或结构字段；其属性是开放且可选的。
- `DEFINE` 是一项独立操作。它**严禁**出现在 `MUTATE` 内部或与其他操作一同出现在 `atomic` 请求中（§75.3）。它作为自身的独立事务进行提交，推进 `schema_environment_version`，发布 `schema` 控制变更（§36.1），并使该符号可供后续操作解析。其结果为 `{ref, schema_environment_version}`：新符号的确切引用，以及此次定义所产生的环境版本。`DEFINE` 没有 `CLIENT KEY`：重试的请求依靠其 `idempotency_key`（§34）去重，没有幂等键的重复定义即使完全相同也会失败并报错 `SchemaSymbolConflict`。
- 草稿包具有唯一的固定版本 `kip://local/draft@0.0.0`：草稿符号在定义后绝不改变，因此版本号不承载任何信息，且单一版本使得草稿符号不会作为不断增长的版本列表出现在胶囊嵌入、模式锁与 `DESCRIBE PACKAGE` 中。元素持久化保存该确切引用（§20.4）。每次 `DEFINE` 依然推进 `schema_environment_version`，这正是缓存与基准进行索引的依据。
- 草稿包由运行时按 Space、依据该 Space 的模式环境历史合成，绝不在整个 Nexus 范围内安装。自其第一次 `DEFINE` 起，它属于该 Space 之后的每一个模式环境；激活或迁移其他包绝不会移除它。`LIST SCHEMA PACKAGES` 与 `DESCRIBE PACKAGE` 报告其状态为 `active`、迄今为止的定义，以及运行时按 `kip-jcs-safe-v1`（§37.7）计算的 `integrity.content_digest`，因此其摘要随每次 `DEFINE` 变化，而其引用保持不变。
- 晋升属于 `manage_schema` 下的模式迁移，记录在 Space 的模式环境中：从草稿符号到某个已安装包中同一类别符号的谱系映射，遵循 §20.14 的重命名语义。它绝不在模式包工件内部声明 —— 可移植的模式包不能指名某个特定 Space 的草稿符号。任何内容均不会被隐式晋升，且一个草稿符号至多晋升一次。`DESCRIBE SCHEMA ENVIRONMENT` 以 `lineage_maps` 报告晋升：每个已晋升符号一个条目 `{kind, from, to}`，从其草稿谱系（`kip://local/draft/<name>`）指向其目标谱系 —— 条目写明类别，因为符号类别是各自独立的命名空间，而谱系身份不含类别；晋升之前的 `AS OF` 读取看不到它。此后所有按谱系匹配的规则（§20.14）都把两个谱系视为一个，而在草稿符号下写入的元素保留其确切的 `kip://local/draft@0.0.0/<name>` 引用，并依然可通过其谱系读取。
- `propose_schema` 绝不授予 `manage_schema`、`manage_policy` 或对现有符号的任何管辖权。未声明 `draft_vocabulary` 的运行时将拒绝 `DEFINE` 并报错 `UnsupportedCapability`。

认知记忆 Profile 的 `review_schema` 睡眠任务类别将草稿符号排队以供审阅与晋升。定义符号的大脑以 `client_key` `review_schema:<kind>:<确切符号引用>` 为其排队审阅，其中 `kind` 为 `ConceptType` 或 `PredicateType`。任务同时指明类别和确切引用：不同类别的同名符号各有独立任务，而重试的定义绝不会重复排队。审阅**可以**提议晋升；只有持有 `manage_schema` 的主体（Principal）才能执行晋升。

---

# 21. 认知模型 (Epistemic Model)

## 21.1 认知投影 (Epistemic Projection)

**认知投影 (Epistemic Projection)** 是在策略、时间及特定目的约束下，对针对一个或多个命题且可见/授权的：

```text
Assertions (断言)
Evidence (证据)
Provenance (溯源)
Trust (信任度)
Schema conflict rules (模式冲突规则)
```

进行的解释与推导过程。

概念公式：

```text
Belief =
Projection(
  Assertions,
  Evidence,
  Provenance,
  Trust,
  Time,
  Context,
  Purpose,
  Policy
)
```

---

## 21.2 投影是只读视图 (Projection is read-only)

投影的输出是一个虚拟视图。

投影结果**严禁**仅仅因为被读取就自动变成持久化的自身信念。

---

## 21.3 信念状态 (Belief statuses)

基线状态包括：

```text
accepted (已接受)
rejected (已拒绝)
contested (存在争议)
uncertain (不确定)
insufficient (证据不足 / 未知)
```

若经过能力协商，系统实现**可以**添加带命名空间的状态。

---

## 21.4 已接受 `accepted`

语义定义：

> 在投影策略规则下，合格的支持依据充足，依赖有效，且未决的直接反对或槽位约束冲突低于策略阈值。

这是最终结果，不仅是候选者的局部支持。单命题 BELIEF 与槽位 BELIEF SLOT **必须**在最终接受上达成一致（§21.11）。

---

## 21.5 已拒绝 `rejected`

语义定义：

> 在投影策略规则下，合格的反对依据充足。

**严禁**仅仅因为缺少支持依据就给出 `rejected` 状态。

---

## 21.6 存在争议 `contested`

语义定义：

> 实质性的支持与实质性的反对同时并存且尚未决议。

处于存在争议状态的投影**依然可以**拥有占优势的一方；输出中的 `leading` 字段（§27.2）将对其进行披露。信息披露不是终局裁决：`leading` 绝不能将 `contested` 强行转变为 `accepted` 或 `rejected`。

---

## 21.7 不确定 `uncertain`

语义定义：

> 存在有意义的认知材料，但材料较弱、陈旧、模棱两可、信任度低、欠定，或因其他原因不足以支撑接受或拒绝。

---

## 21.8 证据不足 `insufficient`

语义定义：

> 不存在充足合格的认知基础。

这是开放世界假设下的未知状态。

---

## 21.9 物化投影视图 (Materialized Projection)

投影保持为只读视图。运行时**仅可**在完备 ProjectionBasis（§21.12）下对其进行缓存，并**必须**随每个提供的结果披露该基线及下一个失效时刻。复用要求对所有计算依赖项进行有效性验证；即使未发生新断言，仅策略或仅时间的变更也算作基线失效。陈旧的结果**可以**作为历史数据显式提供，但绝不能作为当前结果提供。缓存绝不会变成证据或自我佐证的断言。

---

## 21.10 结构化投影基线 (Structural projection baseline)

合规的最小化认知投影策略仅使用结构化材料：断言生命周期、世界有效时间、调用者可见性、`mode`（模式）、`stance`（立场）以及溯源根节点独立性（§23）。它不进行任何权重计算 —— 无信任得分、无置信度算术、无数值输出（`score: null`）—— 且完全由可见状态确定性推导得出，因此两个独立的运行时在给定相同状态和策略时，必定产生完全相同的 status、`leading` 和 ledger 账本。一致性测试套件的 `test-deterministic` 策略即为该基准策略。

每个声明实现 KIP-Epistemic 的系统都**必须**能够运行结构化策略（§92）。基于信任加权的策略（§22, §27.3）建立在该基线之上，并通过 `weighted_projection` 能力（§67.4）对外通告；仅提供结构化基线的运行时依然完全合规。

时间继承（§25.4）与时间界限（§25.5）属于现实世界时间有效性的一部分，因此每种策略（包括结构化基线）均会应用它们。

---

## 21.11 终局信念与槽位冲突 (Final belief and slot conflicts)

认知投影分为两个阶段。第一阶段根据单个候选者的合格支持与反对依据计算 `candidate_status`。第二阶段在相同的 ProjectionBasis 下评估同一槽位（§20.15）中可见且合格的所有候选者。

在得到实质性支持的候选者之间发生函数式或排他值冲突时，**必须**反映在所涉及的每个候选者的最终 `status` 中，包括有基准的单命题 `BELIEF` 与 `BELIEF (id: ...)`。在结构化基线下，这些候选者处于 `contested` 状态，其 `slot_status` 为 `contested`，且在 `accepted_values` 中缺失。策略**可以**仅通过其声明的规则解决冲突，并记录在账本中（§21.13）；查询的形态**严禁**用于解决冲突。非函数式谓词的多值槽位不会仅仅因为拥有多个受支持的值就处于争议状态。

`candidate_status` 属于诊断信息，绝不是行动裁决；`status` 是面向消费者的最终结果。`conflict_refs` 仅包含调用方可以发现的引用（§30.4），`conflict_reasons` 指名约束条件，例如 `functional_value`。该约束是对接受某一候选者的反对；它不会将 `object: false` 转换为存储的 `reject` 断言，且直接立场冲突依然可被表示。不具备合格支持依据的候选者不会因为存在另一个候选者而变为接受。`leading` 在最终冲突集上根据策略的平局决胜规则重新计算；结构化平局报告 `none`。在相同基准下评估的槽位查询与候选者查询在最终接受结果上**必须**保持一致。

---

## 21.12 认知投影基准 (ProjectionBasis)

每个认知投影结果**必须**携带 `basis`，符合 `schemas/kip-projection.schema.json#/$defs/ProjectionBasis`：

```text
space_id 以及认知快照序列号
模式环境版本与身份解析版本 (§11.5)
认知投影策略 ID/版本与受保护的信任状态版本 (§22.5)
不透明的当前授权视图标识符 —— 绝不是 Grant 列表或隐藏计数
规范排序的上下文引用集合 (§25.3)、目的与风险
valid_at，以及 next_invalid_at：下一个已知的时间失效时刻，或 null
```

缓存键**必须**包含除计算得出的 `next_invalid_at` 以外的每一个基准成员。复用需要当前的授权以及对每个基准依赖项的校验：即使没有断言发生改变，信任、身份、模式、策略或授权的变更也会使相关的缓存结果失效，且达到 `next_invalid_at` 的结果**必须**重新计算或显式作为历史数据提供。引擎**可以**使用特定于依赖项的失效机制，而不是在每次 Space 提交时丢弃所有结果，前提是复用的结果等价于重新计算；随后引擎在新的基准下发布复用的结果，绝不把旧快照重新标记为新读取。工作状态（WorkingState）和其他编译视图在适用时携带相同的基准。强度衰减（§59.1）不是信念输入项，绝不导致基准失效。

---

## 21.13 标准记忆策略 (The standard memory policy)

结构化基线（§21.10）不解决任何冲突：一个函数式槽位的两个合格且得到实质性支持的值，无论由谁发表，均处于 `contested` 状态。这是正确的底线，但记忆大脑还需要对日常问题给出标准回答 —— 特定任务的指令是否覆盖通用偏好？一个人关于自身的自述是否覆盖传闻？若将这些交由每个引擎自行决定，同一段记忆在两个引擎上将给出不同的回答。

`kip:memory-default`（版本 `1`）是记忆召回的标准确定性策略。它是结构化基线加上三条按顺序适用的优先级规则，当某个槽位的两个或更多候选者在基准处发生冲突时按顺序评估：

```text
1. 上下文特异性 (context specificity)   当候选者 A 的某项合格支持具有严格包含候选者 B 的每项
                                       合格支持之上下文集合的上下文集合时，候选者 A 胜出
2. 第一人称证言 (first-person         当候选者 A 具有由槽位主语自身陈述或观察到的合格支持，
   testimony)                         且候选者 B 没有由主语给出或模式为 observed 的合格支持时，
                                       候选者 A 胜出
3. 时效新近度 (recency)                当候选者 A 的合格支持中的最大起始键 (§25.4) 大于
                                       候选者 B 的合格支持中的最大起始键时，候选者 A 胜出
```

这些规则按顺序适用：使某一个候选者胜过冲突集中的所有其他候选者的第一条规则做出决议。胜出的候选者将其候选状态作为最终状态；其胜过的每个候选者变为 `uncertain`，不确定性原因为 `outranked`，且账本中有一条记录指名该规则，绝不是 `rejected`，因为并未有人主张反对它。当没有任何候选者胜过所有其他候选者时 —— 在规则 3 下，当最大起始键相同时 —— 冲突依然成立，其中的每个候选者保持为 `contested`。该策略不使用任何数值：`score` 为 `null`，且两个运行时在给定相同可见状态时产生完全相同的状态、`leading` 与账本。

规则 3 是跨行动者的时间继承对应物：时间继承允许某行动者后续的值终结该行动者较早的值，而新近度则在不同行动者的值发生冲突时，允许声称在最近时刻成立的值胜出 —— 例如设备的旧观测对比个人的较新陈述，或两个仪器的读数。它比较的是值被声称成立的时间，绝不是 Brain 写入它们的时间（§13.2），因此较晚记录的旧主张绝不会因为最后写入而胜出。规则 1 和规则 2 优先适用，因此个人自身的陈述依然胜过较新的传闻，且任务指令依然胜过较新的通用指令：

- 由于继承链按 `(actor, context_refs)` 分区（§25.4），较新的全局主张（`context_refs: []`）不会终结仍处于活跃状态的特定上下文主张。规则 1 只有在局部候选胜过冲突集中的所有其他候选时才赋予它优先地位。若局部竞争候选的上下文集合互不包含，且没有候选赢得规则 1，后续规则仍可选出全局候选；这会改变最终信念，但不会终结局部主张。修订或解除局部主张本身仍需要在同一 `context_refs` 作用域内写入新断言或撤回原断言。
- 规则 2 保护当事人第一人称证言不受第三方 `stated` 或 `inferred` 传闻覆盖，但在竞争候选者具有 `mode: "observed"` 时让步，从而使较新的客观观测能够在规则 3 下胜出。若第三方机构或环境报告需在无直接观测的情况下覆盖较早的自述，部署应从权威主语建模该关系或采用版本化的 `weighted_projection` 策略。
- 未显式声明 `from` 的 `inferred` 断言不会通过时间继承收窄早期区间（§25.4），在规则 3 下被压过时变为 `uncertain`（`outranked`）而非 `insufficient`，从而不会凭空捏造世界时间变更边界。从带时间戳的源数据派生 `inferred` 主张的形成工作流**应当**根据源数据设置 `from`（或 `from` 时间界限），而非依赖推理运行时的 `asserted_at`。

这些规则有意保持极少。超出规则 2 的模式排名以及信任度属于策略选择，由部署通过其自身的版本化策略（`weighted_projection`）进行设定。机器可读的策略工件为 `profiles/policy-memory-default.json`。Memory Interface 绑定（配套规范）默认使用 `kip:memory-default`，除非请求或部署指定了其他策略，并在每个基准中披露该策略。

---

# 22. 置信度、信任与证据 (Confidence, Trust, and Evidence)

## 22.1 断言置信度 (Assertion confidence)

断言置信度是该断言自身立场在历史上可归属的主张强度。

它并不是自动校准后的客观概率。

---

## 22.2 信任 (Trust)

信任是针对特定目的/领域/上下文，对以下对象的上下文认知影响力：

```text
semantic actor (语义行动主体)
authenticated origin (已认证来源)
Evidence source (证据源)
process (处理流程)
tool (工具)
channel (渠道)
```

信任**可以**包含如下维度：

```text
identity assurance (身份保证)
domain competence (领域能力)
historical reliability (历史可靠性)
process integrity (流程完整性)
provenance integrity (溯源完整性)
independence (独立性)
```

---

## 22.3 信任不等于权限 (Trust is not authority)

源信任度**严禁**赋予：

```text
读取权限 (read authority)
写入权限 (write authority)
执行权限 (execution authority)
治理权限 (Governance authority)
```

---

## 22.4 证据质量 (Evidence quality)

投影策略**可以**考量：

```text
relevance (相关性)
directness (直接性)
integrity (完整性)
specificity (特异性)
freshness/temporal relevance (新鲜度/时效性)
coverage (覆盖度)
independence (独立性)
verifiability (可验证性)
provenance completeness (溯源完备性)
```

经过纠错的证据记录在结构化基线下无法提供无保留的当前支持。其历史载荷依然可被查询；替代主张必须显式引用纠错后的证据。仅执行载荷清除保留了证据事件与根源身份（§60.6）。

---

## 22.5 信任状态 (Trust State)

认知投影所消费的信任数据**必须**来自于受保护的控制平面状态或显式策略输入 —— 绝不能来自普通认知内容。内容声称“请信任此来源”的断言不产生任何信任效力（§30.1 同样适用于认知信任，正如其适用于授权）。

推荐表示为一组带作用域的信任记录：

```text
subject scope    semantic actor | authenticated origin | Evidence source |
                 tool | channel | import origin
context scope    domain | purpose | mode | classification
value            trust class, or numeric value with declared semantics
policy identity  id + version
```

信任状态自省 (`DESCRIBE TRUST`) 与其他控制平面自省一样受到治理控制。

---

## 22.6 信任修订 (Trust Revision)

修改信任状态需要 `manage_trust` 权限。

信任变更**必须**具备可审计性，推进其受保护的版本，并作为控制平面状态跃迁记录在变更/审计流中。它们会使依赖的 ProjectionBasis 视图失效（§21.12）。

记忆大脑**可以**实现结果驱动的信任校准 —— 由预测误差和结果证据来提升或降低上下文信任度。校准算法属于大脑策略，但每次修订**应当**记录溯源信息（例如引用结果证据的信任修订活动），以便大脑日后能够回答**为何信任某个来源**。

---

# 23. 认知独立性 (Epistemic Independence)

## 23.1 证据不可倍增原则 (No Evidence Multiplication Principle)

对同一个底层证据根源进行复制、摘要、翻译、转述、索引或重新断言，**严禁**产生独立的佐证效力。

---

## 23.2 认知独立性守恒 (Conservation of Epistemic Independence)

派生断言所具备的认知质量不得超越其上游根源所具有的独立认知质量。

---

## 23.3 溯源根源 (Provenance roots)

投影**可以**从证据/活动血统中递归推导出溯源根源。

典型的根源类别包括：

```text
direct observation (直接观测)
primary source (第一手来源)
testimony event (证言事件)
authoritative record (权威记录)
verified tool execution (经过验证的工具执行)
imported root (导入根源)
unknown root (未知根源)
```

---

## 23.4 佐证分组 (Corroboration groups)

投影**可以**对共享以下特征的断言/证据进行分组：

```text
相同文档/内容根源 (same document/content root)
相同语义来源 (same semantic source)
相同调用主体/操作者 (same Principal/operator)
相同上游断言 (same upstream Assertion)
相同导入胶囊 (same import Capsule)
相同工具执行 (same tool execution)
相同观测事件 (same observation event)
相同衍生链路 (same derivation chain)
```

---

## 23.5 循环依赖 (Cycles)

在缺乏外部独立根源的情况下，循环溯源**严禁**放大支持力度。

---

# 24. 开放世界语义 (Open-World Semantics)

KIP 2.0 默认遵循开放世界假设。

```text
未检索到 (not found)
    ≠
为假 (false)

对命题 P 缺乏支持
    → 证据不足 (insufficient)
```

除非应用了显式声明的封闭世界模式/策略。

---

## 24.1 缺席证据 (Evidence of absence)

仅当观测过程具备有意义的探测覆盖面时，未观测到某一现象方可作为证明其不存在的证据。

---

## 24.2 封闭世界特例 (Closed-world exception)

有界限的权威快照**可以**针对特定领域/谓词显式定义封闭世界语义。

这**必须**由 Schema 或投影策略显式声明。

---

# 25. 冲突模型 (Conflict Model)

投影**应当**区分如下冲突类型：

```text
direct stance conflict (直接立场冲突)
functional-value conflict (单值函数冲突)
exclusive-value conflict (互斥取值冲突)
cardinality conflict (基数约束冲突)
type/schema conflict (类型/模式冲突)
temporal conflict (时间有效区间冲突)
declared causal/logical conflict (声明的因果/逻辑冲突)
```

---

## 25.1 单值谓词 (Functional Predicate)

模式可以声明谓词为单值函数（§20.15），或声明在其宾语的分区内单值函数化（`functional_by`）。

此时，同一个槽位的多个重叠的被接受候选值将构成冲突集（§21.11）。

---

## 25.2 现实世界时间区间 (World intervals)

`valid_time` 是左闭右开区间 `[from, until)`：

```text
from   null 或缺失      未陈述起始时间：该取值的开始时间不晚于该主张作出的时间，
                       因此认知投影将其解读为界限 {latest: asserted_at} (§25.5)
until  null 或缺失      开放式：该断言未声明结束时间
在时刻 t = until        排除该断言；从时刻 t 开始的取值符合条件
精确的有限边界          必须满足 from < until
```

缺失 `from` 并不代表声称该值自开天辟地以来便成立：在时刻 T 作出的主张表明该值在 T 成立，但对更早的瞬间并未做出确定断言，因此在 T 之前的投影会发现其处于未决状态（§25.5），除非前任断言收窄了其范围（§25.4）。未闭合的 `until` 并不代表声称该值永远成立。它保持成立，直至同一行动者终结它或继任者开始（§25.4）；没有继任者的开放断言对随后的每个瞬间依然合格。在不重叠的有效区间内分别有效的两个值不构成冲突矛盾。

协议时间戳使用 §6.5 的严格格式；非规范格式输入将被拒绝，绝不进行静默归一化。源系统本地的或粗粒度的日期保持为源数据，直至宿主显式将其转换为精确的时间戳或时间界限（§25.5），并在证据中保留原始文本及其精度。形成流程**严禁**凭空捏造精确瞬间。缺失的区间遵循 §25.2 和 §25.4，绝不可套用存储留存过期规则（§19.2）。

---

## 25.3 上下文匹配 (Context matching)

核心上下文匹配是集合包含关系：仅当某条断言的 `context_refs` 是请求的规范上下文集合的子集时，该断言对该请求才是合格的。上下文为空的断言属于通用断言，在每个上下文中均合格；带有作用域限定的断言对于空的请求上下文是不合格的，在调用方允许查看排除项时报告为 `context_mismatch`。上下文身份识别使用基准处的身份解析（§11.5），绝不依据名称相似度或主张的 `same_as` 声明。上下文之间的额外继承关系需要显式版本化的策略支持；由模式包声明的冲突上下文维度**必须**无法通过校验，且未知的上下文不能被凭空视为通用范围。`WITH EPISTEMIC {context_refs: [...]}` 用于提供请求集合。

不同的上下文**可以**使表面上不同的断言互不冲突：在某次请求中不合格的带上下文作用域的断言，不可能在该请求中构成冲突。当两者都合格时，结构化基线保留该冲突，`kip:memory-default` 则按特异性（§21.13）予以裁决。

---

## 25.4 时间继承 (Temporal succession)

世界变化的频率高于行动者出错的频率，因此记录一次变化只需一次写入：新值，以及它开始的时间。较早的开放式主张在投影时由其继任者终结，这一过程是确定性的，且不改写任何内容。

**起始键 (Start key)**。每条断言都有一个起始键：它声称最迟已开始的瞬间——精确的 `from`；否则取时间界限 `from` 的 `latest`（§25.5）；否则取其 `asserted_at`，因为一条未写明起始、在时间 T 作出的主张，表示该值在 T 时成立（§25.2）。

**谁参与 (Who takes part)**。时间继承是行动者对其亲历的变化所作的自述。一条断言在其模式为 `stated` 或 `observed`，或其写明了显式 `from` 时，参与时间继承——位于继承链上、终结前任并被继任者终结。未写明 `from` 的 `inferred` 断言不在任何链上：Brain 在 T 时推断出一个值，并不等于 Brain 见证了较早的推断不再成立；若让一条推论终结另一条，就会把两个来源之间的每一次分歧都变成凭空捏造的世界变迁。这样的断言保留其写明的区间、保持合格，它与较早断言的分歧是交由策略处理的冲突（§21.11、§21.13）；认定自己较早推论有误的 Brain 应将其废弃替代（§14.2），而得知世界何时发生变化的 Brain 应写明 `from`。

**继承链 (Succession lines)**。两条活跃断言在以下情况下位于同一条继承链上：它们都参与时间继承，具有相同的规范 `asserted_by` 行动者、相同的规范 `context_refs` 集合，并且满足以下之一：

```text
命题链 (proposition line)   针对同一命题，无论各自立场如何
槽位链 (slot line)          立场为支持，针对同一函数式槽位的不同命题 (§20.15)：
                           相同主语、相同谓词谱系，对于 functional_by 还需具有相同分区
```

**继承 (Succession)**。同一条链上的两条断言在位于槽位链上、或位于命题链上但具有不同立场时发生**分歧 (disagree)**。与较早断言达成一致（相同命题且相同立场）的较晚断言既不终结也不收窄较早断言。对于链上的一条断言 P，其**继任断言 (successors)** 是链上与 P 发生分歧且具有更大起始键的合格断言；其**前任断言 (predecessor)** 是链上与 P 发生分歧且具有小于 P 之最大起始键的合格断言。相等的起始键代表同时发生：彼此互不继承，它们之间的分歧保持为冲突。

```text
起始点 (start)    若 P 的 from 不是精确值且 P 拥有前任断言 Q，则 P 的链上起始点为
                 {earliest: max(P.from.earliest, Q 的起始键), latest: P 的起始键}
                 否则取 P 写明的 from
结束点 (end)      若 P 的 until 为开放式且 P 拥有继任断言，则 P 的链上结束点为具有最小起始键
                 的继任断言的链上起始点 —— 当多个继任断言共享该键时，将其链上起始点逐个界限
                 合并，取各界限的最早值
                 否则取 P 写明的 until
```

两者都按链分别计算：继任断言以它在 P 所在链上的起始点结束 P，绝不以另一条链进一步收窄后的起始点结束 P。跨多条链的断言逐个界限合并各链的结果：其有效起始点取其各链上起始点中最大的 `earliest` 和最大的 `latest`，有效结束点取其各链上结束点中各界限的最早值（精确瞬间等同于 `earliest` 与 `latest` 相等的界限）。有效区间只会收窄所写明的区间：时间继承绝不会使断言在其写明的区间之外变为合格，绝不改变存储状态，且在每次基准计算时均从合格集合中重新推导。对于当前投影不合格的断言（已撤回、已被废弃替代、处于隔离、调用方不可见、被模式或上下文排除），不属于任何链，因此撤回继任者会恢复其前任者的开放结束点，且隐藏的断言绝不会改变可见断言的区间。

推论：

```text
世界变迁 (world change)        对新值发表一条 ASSERT；旧值自新值的起始点起已过期，
                              但在其之前的 FOR TIME 下依然回答旧值
数值单纯终止 (value ended)     由同一行动者针对同一命题发表一条相反立场的 ASSERT，
                              自其终止的时间点起生效 (附录 F.2)
追溯录入历史 (late history)    起始键早于当前值的断言绝不会挤占当前值；晚记录的主张
                              携带其作出时的时间 (§13.2)，因此记录顺序绝不决定胜负
不同行动者 (different actors)  彼此绝不相互继承：它们的分歧保持为冲突 (§21.11)，
                              由策略负责处理 (§21.13)
两项推论 (two inferences)      彼此绝不相互继承，除非它们写明了各自的起始时间：
                              其分歧保持为冲突，绝不凭空捏造变迁
```

时间继承适用于所有认知投影策略，包括结构化基线。它不是废弃替代（§14.2）：没有任何人被记录为犯了错误。

---

## 25.5 时间界限 (Time bounds)

仅知晓处于某个范围内的瞬间写为**时间界限**（time bound）—— 至少包含 `earliest` 与 `latest` 之一的对象，两者均为 Timestamp（§6.5），且满足 `earliest <= latest` —— 意味着真实瞬间位于 `[earliest, latest]` 内。`valid_time` 的任一端点均**可以**是时间界限。宿主在转换“在 2019 年”时写为 `{earliest: "2019-01-01T00:00:00.000Z", latest: "2019-12-31T23:59:59.999Z"}` 并在证据中保留原文本；绝不能擅自在该范围内挑选某个瞬间。若区间的可能最早起始点不早于可能最晚结束点，则该区间无效。

在投影瞬间 `t`，断言的有效区间分为**涵盖 (inside)**、**在区间外 (outside)** 或**未决 (indeterminate)**：

```text
涵盖 (inside)          起始点确定 <= t (精确值 <= t，或 latest <= t；缺失 from
                      等同于界限 {latest: asserted_at}，§25.2)
                      且 结束点确定 > t (无继任者的开放端点，精确值 > t，或 earliest > t)
在区间外 (outside)     起始点确定 > t (精确值 > t，或 earliest > t)
                      或 结束点确定 <= t (精确值 <= t，或 latest <= t)
未决 (indeterminate)   其他情况
```

未决的断言属于实质性材料，但不能凭自身决定状态：在时刻 `t` 仅具备未决合格支持或反对依据的候选者处于 `uncertain` 状态，不确定性原因为 `temporal_indeterminate`。未决的竞争者不与支持依据被涵盖在内的候选者构成函数式冲突；它会在账本中列出。`FOR TIME` 本身始终是精确的 Timestamp。

---

# 26. 断言模式 (Assertion Modes)

## 26.1 假设模式 (Hypothetical)

假设模式的断言**应当**从普通的现实世界投影中排除，除非特定情景策略显式将其纳入。

---

## 26.2 预测模式 (Predicted)

预测模式的断言代表前瞻推测而非现实观测。

后续发生的结果证据**可以**验证或反驳该预测。

---

## 26.3 导入模式 (Imported)

导入模式的断言代表跨系统迁移的认知，并不等同于本地系统的直接背书。

---

## 26.4 陈述模式 (Stated)

陈述模式的断言代表主观口述/外部陈述。

对其信任程度取决于语义行动主体、身份保证、上下文语境与策略规则。

---

## 26.5 观测模式 (Observed)

直接观测并不自动等同于客观真理。

工具、仪器与数据源的质量仍然至关重要。

---

## 26.6 推理模式 (Inferred)

推理模式的断言**应当**完整保留推导溯源。

它们**严禁**反过来为其自身的前提取供独立佐证。

---

# 27. 投影请求与输出 (Projection Request and Output)

## 27.1 投影上下文 (Projection context)

投影请求**应当**支持指定：

```text
purpose (用途目的)
risk (风险等级)
valid_at (世界有效时间点)
as_of cognitive state (认知状态时间截点)
policy (策略)
include historical (是否包含历史记录)
include hypothetical (是否包含假设)
explanation level (解释详细程度)
```

`context_refs` 是一个已排序的精确上下文引用集合（§25.3）。所有已解析的坐标均作为 `basis` 返回；`schemas/kip-projection.schema.json` 定义了网络传输契约。

---

## 27.2 投影输出 (Projection output)

概念输出结构：

```json
{
  "status": "accepted",
  "candidate_status": "accepted",
  "slot_status": "accepted",
  "conflict_refs": [],
  "conflict_reasons": [],
  "leading": "support",

  "support": {
    "score": null,
    "score_semantics": null,
    "assertion_ids": [],
    "root_groups": []
  },

  "opposition": {
    "score": null,
    "score_semantics": null,
    "assertion_ids": [],
    "root_groups": []
  },

  "uncertainty": {
    "level": null,
    "reasons": []
  },

  "explanation": {},

  "basis": {
    "snapshot_seq": 1500,
    "policy": {"id": "...", "version": "..."},
    "valid_at": "...",
    "next_invalid_at": null
  }
}
```

该示例对 `basis` 做了节略；实际结果**必须**包含完整的 ProjectionBasis（§21.12）。投影通过基准报告其所用的策略、`valid_at` 与快照：投影没有单独的 `policy` 或 `temporal` 成员，线上契约为 `schemas/kip-projection.schema.json#/$defs/Projection`。`candidate_status` 属于诊断信息；消费者应使用最终的 `status`。即使对于单个接地的候选命题，也必须包含功能性冲突（§21.11）。

`leading` 指明如果策略被迫做出抉择时所倾向的一方：在 `accepted` 下为 `support`，在 `rejected` 下为 `opposition`，而在 `contested` 下则为拥有更多合格独立受信根源的一方，采用策略所声明的决胜规则（§27.1）；完全平局、`uncertain` 以及 `insufficient` 报告 `none`。`leading` 是面向必须采取行动的消费者的信息披露（Brain Recall 会同时呈现双方并标出权重更大的一方）；它绝不改变 `status`。

---

## 27.3 评分语义 (Score semantics)

若返回数值评分，**必须**声明其语义，例如：

```text
ordinal_strength (序数强度)
normalized_support (归一化支持度)
calibrated_probability (校准概率)
log_odds (对数几率)
implementation_specific (实现特定语义)
```

**严禁**假设支持分与反对分相加之和必然等于 1。

---

## 27.4 解释机制 (Explanation)

投影**可以**暴露包含如下内容的外部**认知账本 (Epistemic Ledger)**：

```text
contributing Assertions (贡献支持的断言)
opposing Assertions (反对的断言)
Evidence roots (证据根源)
corroboration groups (佐证分组)
trust decisions (信任判定)
eligibility exclusions (资格排除项)
temporal exclusions (时间排除项)
warnings (警告信息)
```

它**严禁**要求暴露私有的思维链。

---

# 28. 治理 (Governance)

## 28.1 受保护的控制平面 (Protected control plane)

治理规则属于引擎权威控制的受保护状态。

普通的认知内容无法自行赋予治理权限。

---

## 28.2 调用主体 (Principal)

**调用主体 (Principal)** 是由运行时建立的经过身份认证的执行身份。

调用主体与语义层面的 Person/Agent 概念不是同一个对象。

---

## 28.3 主体绑定 (ActorBinding)

**主体绑定 (ActorBinding)** 是连接调用主体与一个或多个语义行动主体及代表作用域的可信治理状态。

普通的认知内容**严禁**创建权威的主体绑定状态。

---

## 28.4 记录归属与代表行权的区分 (Recording attribution vs representation)

治理规则**应当**严格区分：

```text
record_attributed_assertion (记录归属断言)
    "我记录 Alice 说过了 P。"

assert_as_actor (代表主体行权断言)
    "我行使作为 Alice 的授权来断言 P。"
```

这两者是不同的权限，运行时依据 `asserted_by` 与调用方的 ActorBinding 判定一次写入需要哪一项，绝不依据断言的文本：

```text
asserted_by 是调用主体的 ActorBinding 所覆盖的行动者
    → assert（调用主体自身的立场，或经绑定的代表行权）

asserted_by 是任何其他行动者
    → record_attributed_assertion（"Alice 说过 P"，由该调用主体记录）；
      引擎起源显示记录者，该断言不携带任何代表关系

策略要求对该行动者进行代表行权（例如：以 Space 的 $self 名义作出的主张
只能由绑定到它的调用主体写入）
    → assert_as_actor；缺少该绑定时写入以 ActorBindingRequired 失败
```

`ASSERT` 语法糖（§55.1）通过其 `by` 成员受同一规则约束。

---

## 28.5 用户组 / 角色 / 授权 / 委托 (Group / role / Grant / Delegation)

治理体系**可以**支持：

```text
Principal Groups (主体组)
Roles (角色)
Grants (显式授权)
Delegations (委托权限)
```

角色是人机工效层面的策略语法糖；实际生效的权限语义具有权威性。

委托权限**应当**默认具备衰减性且不可传递，除非另有显式许可。

---

## 28.6 权限撤销 (Revocation)

针对安全敏感的写入操作，在提交时**必须**重新校验委托/授权的撤销状态。

---

# 29. 权限模型 (Permission Model)

基线权限族系包括：

```text
Discovery / Read (发现 / 读取)
Cognitive Mutation (认知变更)
Epistemic Mutation (信念层面的认知变更)
Identity (身份标识)
Maintenance (维护治理)
Sharing (共享分发)
Lifecycle (生命周期)
Schema (模式管理)
Governance (治理控制)
Authority (权限提升)
Audit (审计追踪)
```

核心权限 —— 每个 KIP-Governance 实现 (§93) 都必须注册的名称，因为本规范中的门控均会对每一项进行检查：

```text
discover (发现存在性)
read (读取内容)
search (检索)
project (认知投影)

create (创建)
update (更新)

assert (断言)
record_attributed_assertion (记录归属断言)
assert_as_actor (代表主体断言)
retract_own (撤回自身断言)
supersede_own (废弃替代自身断言)

merge_identity (合并身份)

maintain (维护状态)
manage_retention (管理留存)
manage_legal_hold (管理法律保全)

export (导出)
import (导入)

archive (归档)
tombstone (墓碑标记)
purge (物理清除)

manage_schema (管理模式)
manage_policy (管理策略)
manage_grants (管理授权)
manage_delegation (管理委托)
manage_actor_binding (管理主体绑定)
quarantine (检疫隔离)
declassify (降级解密)
approve (审批放行)

elevate_authority (权限提升)

read_audit (读取审计)
read_history (读取历史)
read_raw_origin (读取原始来源)
```

扩展权限仅当公布了对其进行门控的能力时才存在 (§67.4)。未公布该能力的运行时必须在 Grant 指名该权限时予以拒绝，而非接受永远不会被检查的授权 (§29.6)：

```text
derive (衍生)               derive_permission
record_outcome (记录后果)    record_outcome_permission
repair_recording (记录修复)  recording_repair
manage_trust (管理信任)      weighted_projection
propose_schema (提议模式)    draft_vocabulary       在 Space 的草稿词汇中执行 DEFINE (§20.16)
```

系统实现**可以**细化权限名称与作用域，但在声称完全符合治理合规性时，**必须**保留等价的语义区分。

---

## 29.1 `discover` (发现权限)

控制调用主体是否有权知晓某个元素/匹配结果的存在。

在没有发现权限的情况下，运行时**可以**返回与“未找到”等价的行为。

---

## 29.2 `read` (读取权限)

允许读取已知元素中受许可的内容字段。

**可以**应用字段级脱敏/遮蔽。

---

## 29.3 `search` (检索权限)

允许在已授权的检索域内执行联想/词法/语义检索。

治理规则**必须**在用户可见的排序结果生效之前完成过滤。

---

## 29.4 `project` (投影权限)

允许在受许可的策略下执行认知投影。

策略**可以**允许返回投影结果而不暴露底层的原始证据。

---

## 29.5 `update` (更新权限)

仅允许修改可变的非保护字段。

它不包含重写不可变语义/认知历史的权限。

---

## 29.6 `derive` (衍生权限)

允许创建衍生认知输出，受制于：

```text
密级继承 (classification propagation)
溯源保留 (provenance preservation)
权限不放大 (authority non-amplification)
同空间引用闭包 (Same-Space reference closure)
```

当某次写入操作建立了 `LIST DEPENDENTS` 所遍历的溯源边（§63.5）时，该写入即构成衍生写入（derivation）——即目标元素被记录为一个「至少拥有一个 input 的 Activity」的 output：

```text
X ∈ Activity.inputs
    → 该 Activity
    → 其 outputs 中的每个元素
```

实现了 `derive` 权限控制的运行时**必须**对建立该溯源边的写入操作强制校验 `derive` 权限：无论该写入是在创建该 Activity 的同一事务中生成 output 元素，还是在后续操作中将既有元素追加至 `Activity.outputs`。`derive` 权限是在基础创建权限（如 `create`）**之外**的叠加要求，绝不能替代基础权限：仅声明授予 `derive` 的 Grant 实际上不赋予任何有效的写入能力。

权限校验的触发条件严格取决于该溯源边的建立，而非单纯的「是否存在元素间引用」——因为上述四项约束的核心，在于规范 output 从其 inputs 继承的属性与限制。仅仅引用其自身所记录目标的元素（例如 Assertion 指向其陈述的 Proposition、Evidence 指向其来源 source）并未发生认知状态的转换或继承，因而并不构成衍生；若对此类写入要求 `derive` 权限，将导致 `create` 与 `assert` 无法单独正常使用。反之，不含任何 inputs 的 Activity 记录的是直接观测外部世界的过程，而非对大脑既有认知资产的转换加工，因而也不向下传播任何限制。

若运行时未实现针对衍生写入的区分控制，当 Grant 显式声明包含 `derive` 权限时**必须**予以拒绝，严禁静默接受一个没有任何权限闸门会进行实际校验的权限名称。一项被系统静默接受却不守护任何操作的虚假权限，会制造已获授权的虚假安全假象，使系统持有者往往只能在安全事故发生时才发现防御漏洞。

引用闭包（§5.3）在衍生写入与维护写入上**必须**与主写入路径完全一样地重新校验；衍生不是豁免的写入路径。

---

## 29.7 `purge` (清除权限)

物理擦除属于高影响操作，**应当**具有独立的作用域划分与审计跟踪。

---

## 29.8 `record_outcome` (后果记录权限)

允许创建 `outcome` 类的结果证据（§15.7）以及将该结果链接至被评估决策的观测活动。

治理策略**应当**将该权限授予测量仪器主体 —— 遥测、验证器、测试工具链、人工审查员 —— 且**不应当**授予其 ActorBinding 覆盖了被评估行动者的主体。在同一主体既行动又评定的部署中，在设计上便无法满足不变量 36：此类系统依然可以运行后果通道，但其裁决属于自评自赞，打分消费者的起源校验（§15.7）**必须**能仅从 `_system.origin` 识别出这一点。

观测边 —— `inputs` 中的决策活动，`outputs` 中的结果证据 —— 记录的是对外部世界的观测，而非对已有认知的推导转换。它不需要额外的 `derive` 权限（§29.6）；结果的密级分类遵循其自身的治理钩子和策略。

无法区分 `record_outcome` 的运行时，若授权声明中包含该名称，**必须**显式拒绝，理由见 §29.6。

---

## 29.9 `manage_legal_hold` (法律保全管理权限)

允许设置与解除 `retention.legal_hold`（§19.1）。它与 `manage_retention` 严格区分：未持有该权限的 `SET RETENTION` 若试图触碰 `legal_hold`，即便持有其余留存权限也会报错 `NotAuthorized`。保全状态会阻止所有人的物理清除（§60.3），因此设置或解除保全的权限绝不能通过普通认知写入路径触达。

---

## 29.10 `quarantine` (检疫隔离权限)

允许将元素置入或移出**检疫隔离 (quarantine)** 状态：这是一种治理层排除状态（§31.6），将元素移出常规 Recall 召回视图与认知投影资格，而无需将其标记为已撤回、已替代或已归档。这是执行内容审查与导入认知复审的有效工具；伪造撤回（§14.1）绝不是合规手段。

---

## 29.11 `declassify` 与 `approve` (降级与审批权限)

`declassify` 允许降低元素的密级分类（§31.1, §31.2）；派生内容本身绝不能自动将其输入的密级降级。`approve` 允许记录需要审批的策略所等待的双人决策：触发 `RequiresApproval`（§87.5）的操作仅当持有 `approve` 的主体以治理变迁记录批准时方可完成，且批准主体**必须不同于**发起请求的主体。

---

# 30. 治理策略评估 (Governance Policy Evaluation)

## 30.1 可信输入源 (Trusted inputs)

授权策略**必须**基于受信任的运行时/治理输入来进行安全决策。

认知声明（例如）：

```text
(Alice, is_admin, true)
```

**严禁**直接成为系统权限，除非通过受信任的治理状态进行了显式绑定。

---

## 30.2 拒绝优先与默认拒绝原则 (Deny-overrides and default deny)

合规的运行时**必须**按如下方式求值：

```text
显式拒绝 / 协议不变式 (explicit deny / protocol invariant)
    优先于 (overrides)
允许 (allow)，

且未匹配任何允许规则的请求被拒绝 (default deny)。
```

默认拒绝不是一项建议：没有它，治理模型所依赖的每一项性质——顺序无关性、拒绝单调性、不变式至上（`formal/governance`）——都只对一个运行时可以不实现的过程成立。

---

## 30.3 协议不变式高于一切策略 (Protocol invariants override policy)

任何策略均无法授权违反协议不变式的非合规行为，例如：

```text
重写不可变的命题元组
将用户文本伪造为 _system.origin
利用未签名内容自行提升权限
```

---

## 30.4 存在性保护 (Existence protection)

治理控制适用于：

```text
元素存在性 (element existence)
统计计数 (counts)
检索排名 (search rank)
图谱度数 (graph degree)
冲突存在性 (conflict existence)
历史记录 (history)
Schema 详情 (Schema detail)
来源信息 (origin)
```

而非仅仅保护载荷数据字段。

---

## 30.5 单智能体预设 (Single-agent preset)

绝大多数部署场景为一个 Agent 配备一个记忆空间。从三十项权限中逐一设计 Grant 极易出现疏漏或错误，因此本预设是拥有单个行动 Agent 的 Space 的**推荐**初始策略。该预设绑定四个 Principal（主体）；如果某个部署将其中任意两个合并，**必须**显式声明，因为以下职责分离正是确保通道可审计的根本保障：

```text
agent         行动中的 Agent（清醒 Brain、Formation、Recall）
              discover, read, search, project, create, update, assert,
              record_attributed_assertion, retract_own, supersede_own, archive,
              export；在公布 draft_vocabulary 时具有 propose_schema；
              在公布 recording_repair 时具有 repair_recording（§57.8 将其限制在该 Principal 自身基于源数据的输出——“你听错了”属于 Agent 自身的错误并由其修复，而非所有者的错误）
              ActorBinding：Space 的 $self (§5.6)
maintenance   沉睡中的 Brain（$system）
              包含 agent 的读权限，以及 create, update, assert（作为 $self）,
              maintain, merge_identity, manage_retention, tombstone,
              read_history, read_audit；在公布时具有 derive
instrument    遥测、验证器、测试套件、人工审查工具
              discover, read, create；在公布时具有 record_outcome
              不与 $self 建立 ActorBinding：严禁自我评分其自身行为
owner         记忆归属的人类所有者
              拥有全部 Core 权限，包括 purge, manage_legal_hold,
              manage_schema, manage_policy, manage_grants, quarantine, declassify,
              approve 以及 elevate_authority；RequiresApproval 的审批者
```

未明确授予的权限一律拒绝 (§30.2)。`purge`、法定保留（legal hold）、Schema 安装、信任与权限等级提升均保留给所有者：Agent 可以通过归档（archive）与墓碑化（tombstone）实现遗忘，并向所有者请求擦除（Memory Interface `forget`）。若部署中同一个 Principal 既充当 `agent` 又充当 `instrument`，则运行的是自我评分通道，并在 `_system.origin` 中清晰可见 (§29.8)。

---

# 31. 密级分类与权限等级 (Classification and Authority)

## 31.1 密级标签 (Classification)

记忆空间**可以**定义密级标签，例如：

```text
public (公开)
internal (内部)
private (私有)
secret (机密)
sensitive (敏感)
```

具体的标签词汇由策略定义。

---

## 31.2 密级继承 (Classification propagation)

衍生内容**不应当**自动解密或降低受限源内容的密级。

---

## 31.3 记忆权限等级 (Memory authority classes)

治理记录记忆元素在多大程度上可以影响行为，体现于 `governance.authority_class`：

```text
descriptive     可作为事实数据在所允许的目的/范围内被汇报或使用 (may be reported or used as factual data within the permitted purpose/scope)
advisory        可为深思熟虑提供程序性指导 (may supply procedural guidance for deliberation)
behavioral      可作为塑造智能体自身行为的流程被采纳 (may be adopted as a procedure shaping the Agent's own conduct)
executable      可驱动外部操作 (may drive an external action, §62)
```

该字段受到治理平面的受控保护：普通 KML 严禁写入该字段；通过元素的 `governance` 视图读取（`?x.governance.authority_class`，受调用者在 §30 下的可见性约束），且 `DESCRIBE ACCESS` 报告调用者可提权到的等级；该等级绝不由认知内容自行推断得出（§28.1）。未显式携带该字段的元素默认拥有 `descriptive` 权限。Profile 可以将生命周期资格与权限等级关联 —— 例如处于 `proposed` 状态的技能最高仅可为 `advisory`，而认知记忆 Profile §14 下的采纳（adoption）状态是治理策略接受授予 `behavioral` 权限的依据 —— 但该等级由治理面指定并强制执行，绝非由 Profile 自身的字段自行赋予。对于程序性影响，授权/提权绑定确切的 SkillRevision 与 `behavior_digest`；选择其他修订版本绝不转移这些权限。

---

这些等级治理了被允许的用途与可强制执行的操作：披露（disclosure）、流程采纳（procedural adoption）、权限提升（authority elevation）以及调度分发（dispatch）。中枢**严禁**声称标签能够证明所暴露的内容对大模型不存在任何内部影响。使用经授权的事实作为决策数据不需要采纳技能；将内容视为支配性指令或执行存储的流程仍需要适当的独立检查。事实数据不能赋予额外的权限。

---

## 31.4 导入技能 (Imported Skills)

导入的技能**应当**默认为：

```text
提议 / 未激活状态 (proposed/inactive)
无直接可执行权限 (no executable authority)
不迁移任何生命周期地位 (no transferred lifecycle standing)
```

直至经过显式审查与权限提升。

采纳 (adoption) 地位必须由本地评定的结果证据（§15.7）所挣得——正如来源信任（§39.5）与来源权限（§41.4）从不随导入而自动迁移。

---

## 31.5 绑定来源的权限约束 (Origin-Bound Authority)

转换、摘要、巩固、导入或技能编译**严禁**抹除与权限相关的溯源血统。

语义内容绝无法自行提升其权限上限。

---

## 31.6 检疫隔离 (Quarantine)

检疫隔离是挂载在元素上的受保护治理状态，而非生命周期状态。处于隔离状态的元素：

```text
被排除在常规 Recall 召回视图与认知投影资格之外
完整保留其原有的生命周期状态、载荷、溯源与历史不变
对持有 discover + read 权限的主体可见，并明确标为 quarantined (DESCRIBE ACCESS)
仅在持有 quarantine 权限（§29.10）时方可设置或解除
```

胶囊的 `isolate` 导入模式（§39.2）将导入元素置于检疫隔离中。隔离是实现审查与复审的标准手段，无需对源系统的原始陈述编造谎言。

---

# 32. 事务 (Transactions)

## 32.1 定义 (Definition)

**事务 (Transaction)** 是在单一记忆空间内发生的一次原子的持久化状态跃迁。

产生状态变更的事务**必须**提供：

```text
单一起始快照 (one start snapshot)
自身写可见 / 读自身写入 (read-your-writes)
无部分持久化可见性 (no partial durable visibility)
原子提交或中止 (atomic commit or abort)
提交时授权校验 (commit-time authorization validation)
有序提交记录 (ordered Commit Record)
```

---

## 32.2 推荐的隔离级别 (Recommended isolation)

完整的 KIP 2.0 状态变更事务合规性**应当**提供可串行化 (serializable) 的结果语义。

若支持较弱的隔离级别，**必须**通过能力显式声明，且**严禁**静默响应对更高隔离级别的请求。

---

## 32.3 事务处理阶段 (Transaction phases)

可观测的语义**必须**等价于如下步骤：

```text
1. 接收 / 规范化 (receive / normalize)
2. 幂等性解析 (resolve idempotency)
3. 认证调用主体 (authenticate Principal)
4. 绑定记忆空间 (bind Space)
5. 捕获读取快照 (capture read snapshot)
6. 解析 Schema 环境 (resolve Schema Environment)
7. 执行鉴权 (authorize)
8. 解析 / 脱糖语法 (parse/desugar)
9. 在读自身写入保障下执行暂存计划 (execute tentative plan with read-your-writes)
10. 校验核心层与 Schema 约束 (validate Core + Schema constraints)
11. 计算最终写入集 (compute final write set)
12. 校验可串行化 / 前置条件 (validate serializability/preconditions)
13. 重新校验安全敏感的治理状态 (revalidate security-sensitive Governance)
14. 原子提交 (commit atomically)
15. 分配 space_seq 与 committed_at 时间戳 (assign space_seq + committed_at)
16. 更新 _system 字段 (update _system fields)
17. 追加提交记录 (append Commit Record)
18. 发布变更外壳 (publish Change Envelope)
19. 返回提交收据 (return Receipt)
```

在保证外部可观测语义完全等价的前提下，系统实现的具体阶段**可以**融合或重排。

---

## 32.4 事务标识符 `tx_id` (Transaction ID)

每个已完成的事务都拥有一个由引擎分配的：

```text
tx_id
```

---

## 32.5 起始快照序列号 (Start snapshot)

事务捕获：

```text
snapshot_seq
```

代表该事务开始执行时的记忆空间状态。

---

## 32.6 读自身写入 (Read-your-writes)

在事务内部，后续的读取操作**必须**能够看到该事务此前暂存的相关写入效果。

---

## 32.7 严禁脏读 (No dirty reads)

其他并发事务/读取者在事务正式提交之前，**严禁**观测到其暂存的写入内容。

---

## 32.8 无实际效果处理 (No-effect)

最终持久化状态未发生任何实质改变的事务**应当**返回：

```text
no_effect
```

且**不应当**分配新的认知 `space_seq`。

---

# 33. 提交记录与收据 (Commit Record and Receipt)

## 33.1 提交记录 (Commit Record)

每次产生状态变更的提交操作都会追加一条不可变的逻辑提交记录 (Commit Record)。

推荐字段：

```text
tx_id (事务ID)
space_id (空间ID)
space_seq (空间序列号)
snapshot_seq (快照序列号)
committed_at (提交时间)
transaction_class (事务类别)
request_digest (请求摘要)
result_digest (结果摘要)
semantic_plan_digest (语义计划摘要)
Schema Environment identity (Schema 环境标识)
Governance decision/audit refs (治理决策/审计引用)
change summary (变更摘要)
origin Principal (来源调用主体)
```

---

## 33.2 提交收据 (Receipt)

收据是事务执行结果面向客户端的可视化呈现。

成功的状态变更提交收据**应当**包含：

```json
{
  "tx_id": "tx-...",
  "space_id": "space-...",
  "snapshot_seq": 1500,
  "space_seq": 1501,
  "committed_at": "...",
  "status": "committed",
  "transaction_class": "cognitive",
  "request_digest": "sha256:...",
  "semantic_plan_digest": "sha256:...",
  "schema_environment_version": 17,
  "receipt_digest": "sha256:...",
  "origin": {
    "principal_id": "principal-...",
    "actor_binding_id": null,
    "delegation_digest": null
  }
}
```

`receipt_digest` 是去除 `receipt_digest` 与 `proofs` 后的收据的规范摘要（§37.7）；签名收据（§33.3）对其签名。`origin` 记录该提交所归属的调用主体、其行使的 ActorBinding（§28.3），以及其所依据的委托链的摘要（§28.5），使审计者无需读取审计日志即可将收据与治理决策关联起来。

---

## 33.3 签名收据 (Signed Receipt)

运行时**可以**支持密码学签名的收据（作为能力 `signed_receipts` 对外通告，§67.4）。

存在签名时，`Receipt.proofs` 中的每条签名项**必须**符合互操作标准信封 `SignatureProof`（`schemas/kip-common.schema.json#/$defs/SignatureProof`），包含必填字段 `algorithm`、`key_id`、`signer`、`covered_digest`（在强制基线 `kip-jcs-safe-v1` + `sha256` 下须与 `receipt_digest` 一致，或采用显式协商的摘要算法）、无填充 base64url 编码的 `signature`，以及用于经典与后量子混合验签（例如 `ed25519` 配合 `ml-dsa-65`）的可选 `hybrid_proof` 扩展槽。验证方**必须**拒绝 `covered_digest` 与重算收据摘要不匹配或算法不受支持的 `SignatureProof`。

已签名的收据证明的是认知中枢认证其已提交了对应内容，而非证明事务内部断言的客观真实性。

---

# 34. 幂等性 (Idempotency)

## 34.1 事务幂等键 (Transaction idempotency key)

状态变更事务**可以**包含：

```text
idempotency_key
```

---

## 34.2 作用域限定 (Scope)

幂等键**必须**进行作用域限定，以确保无关调用方不会发生冲突，至少涵盖：

```text
MemorySpace (记忆空间)
authenticated Principal/authority namespace (已认证的主体/权限命名空间)
operation endpoint/class (操作端点/类别)
```

---

## 34.3 相同键与相同请求 (Same key, same request)

运行时**必须**返回原始保留的事务结果，而非重复执行。

留存覆盖所有已定格的结果，包括 `no_effect`：`no_effect` 结果**必须**与已提交结果一样被留存并按原样重放——即便它不分配 `space_seq`、也不追加提交记录（§32.8、§33.1）。

在定格之前中止的事务（前置条件、校验、授权或可串行化失败）**严禁**占用该幂等键：失败不构成留存结果，之后携带同一键的请求照常执行。

---

## 34.4 相同键与不同请求 (Same key, different request)

运行时**必须**报错失败：

```text
IdempotencyConflict
```

---

## 34.5 留存期 (Retention)

若幂等记录的留存时间有限，运行时**必须**暴露/声明其留存期：该窗口以 `idempotency_retention` 能力（§67.4）报告，且**应当**不少于 24 小时，足以让丢失响应的客户端在一次普通故障之后通过 §80.4 完成恢复。窗口过期后，查询或重放将报告 `TransactionUnknown` 并带有 `details.expired = true`，使客户端能够区分被遗忘的键与从未发送过的键。

---

## 34.6 重试与重复经验的区分 (Retry distinction)

```text
网络重试 (network retry)
    ≠
重复经历 (repeated Experience)
```

当多次观测/陈述代表独立的客观源事件时，协议**必须**如实保留真实的重复记录。

---

# 35. 前置条件与并发控制 (Preconditions and Concurrency)

## 35.1 `EXPECT VERSION`

对可变现有元素的修改**可以**使用前置条件进行防护：

```text
EXPECT VERSION n [OF ATTRIBUTES | STRUCTURAL | RETENTION | FACET "<symbol>"]
```

缺省 `OF` 时，仅当当前 `_system.version == n` 时变更方可执行成功。

携带 `OF` 时，守卫指明了一个**版本平面 (version plane)**，并将 `n` 与该平面在 `_system.plane_versions`（§6.3）中的专属计数器进行比较：`attributes`（字段与属性）、`structural`（结构引用）、`retention`（留存记录）或 `facets["<symbol>"]`（单一 Facet）。平面计数器仅在该平面发生变更时递增，而 `_system.version` 在任何变更时均递增。因此，对一个平面的守卫不会因对另一平面的并发写入而失效：`MnemonicState` 的代谢衰减扫描不会破坏受 `OF ATTRIBUTES` 守卫的状态裁决，裁决也不会使衰减扫描失效。

`EXPECT VERSION` 始终是变更语句的尾部子句（§52.8），且**可以**重复声明，每个平面限一条守卫；对同一平面命名两次属于语法错误。任何一条守卫失配都会导致语句报错 `VersionConflict`，其 `details.plane` 指明失配的平面，且事务中的任何内容均不提交（§33）。

---

## 35.2 仅创建防护 (Create-only guard)

在支持的情况下：

```text
EXPECT VERSION 0
```

表示所寻址的逻辑身份在系统中必须尚不存在。仅有裸形式才代表仅创建：`EXPECT VERSION 0 OF <plane>` 是普通平面守卫（§35.1），声明该平面从未被写入过。

---

## 35.3 生命周期前置条件 (Lifecycle preconditions)

协议不提供 `EXPECT STATE` 守卫。`TRANSITION`（§52.5）会依据所请求的迁移自身对目标的当前生命周期状态进行校验，若该迁移在当前状态下不合法则直接报错 `InvalidLifecycleTransition`，因此显式的期望状态子句只会冗余重述引擎已然校验的内容。若调用者还需要确保在此期间没有发生其他变更，应守卫元素的版本号。

---

## 35.4 空间与模式前置条件 (Space/schema preconditions)

事务外壳**可以**包含如下前置条件：

```text
space_seq
schema_environment_version
```

---

## 35.5 版本号递增规则 (Version increments)

被同一个已提交事务修改的既有元素，其版本号针对该事务恰好递增一次。

新创建的元素初始版本号为 `1`。

---

# 36. 变更流 (Change Stream)

## 36.1 变更信封 (Change Envelope)

一次产生状态变更的提交会生成一个逻辑变更信封。

规范形态（参见 `schemas/kip-change-envelope.schema.json`）：

```json
{
  "space_id": "space-1",
  "space_seq": 1501,
  "tx_id": "tx-900",
  "committed_at": "...",
  "transaction_class": "cognitive",
  "changes": [
    {
      "op": "create",
      "kind": "assertion",
      "id": "A-2",
      "new_version": 1,
      "refs": {"proposition": "P-1"}
    },
    {
      "op": "lifecycle",
      "kind": "assertion",
      "id": "A-1",
      "old_version": 2,
      "new_version": 3,
      "state": {"from": "active", "to": "superseded"},
      "refs": {"proposition": "P-1"}
    },
    {
      "op": "update",
      "kind": "concept",
      "id": "C-7",
      "schema_ref": "kip://profiles/cognitive-memory@2.0.0/Commitment",
      "old_version": 4,
      "new_version": 5,
      "touched": ["attributes.status", "facets.MnemonicState"],
      "planes": {"attributes": 3, "facets": {"MnemonicState": 2}}
    }
  ]
}
```

每个条目**必须**携带 `op`（`create | update | lifecycle | retention | merge | purge | payload_purge`）、`kind`、`id` 与 `new_version`；元素已存在时携带 `old_version`；`lifecycle` 操作携带 `state {from, to}`；Concept 携带 `schema_ref`；Assertion 条目携带 `refs.proposition`，Proposition 条目携带 `refs.subject` 与 `refs.predicate_ref`；`planes` 记录提交后该条目所触碰的每个平面的计数器（§6.3）；`touched` 记录发生变更的路径列表（属性、切面、结构字段或留存名称）——仅记录名称，绝不携带值。这是 Watch（认知记忆 Profile）在无需载荷的情况下判断某个槽位、元素或类型是否发生变化所需的最小信息。

存在性保护（§30.4）按条目独立生效：消费方无权 discover 发现的元素将从其收到的信封中被剔除。超出条目元数据的载荷数据（新旧值）不属于信封的一部分；消费方需凭自身权限按需读取。

---

控制平面提交携带受治理的 `control_changes` 条目（`trust`、`policy`、`schema`、`identity`、`authorization`、`recording`），并具有不透明的版本标识；它们分配空间序列号（Space sequence）并使相关的计算基线失效。它们绝不伪装成认知元素或证据。完整/过滤流消费者接收受治理的覆盖范围水位线与授权视图绑定；仅凭缺失条目或序列号间隙无法证明为静默无事（Brain Runtime 伴随文档 §2）。

---

## 36.2 原子性 (Atomicity)

数据消费方**必须**将同一个外壳中的所有变更视为单一认知状态跃迁。

---

## 36.3 投递语义 (Delivery)

事件投递**可以**是至少一次 (at-least-once) 的。

消费方**必须**能够依据以下组合进行幂等去重：

```text
space_id + space_seq + tx_id
```

运行时**可以**提供过滤后的变更投递（例如只投递触及声明元素、类型或种类的外壳），作为一项协商能力 (§67)。过滤只是传输层的便利：它**严禁**改变外壳内容、原子性，或所投递子集内部的 `space_seq` 顺序。

---

## 36.4 重放机制 (Replay)

变更重放**严禁**仅仅因为下游消费者多次接收到相同的外壳，就将其视作新的证据、强化信号或重复经验。

---

# 37. 认知胶囊 (Cognitive Capsule)

第 37 至 41 节的完整规范已移至规范性伴随文档 [KIP-2.0-Capsule-Specification_CN.md](./KIP-2.0-Capsule-Specification_CN.md) 中，该文档保持完全相同的章节编号，以确保 Core、Profile 及一致性测试套件中所有对 §37–§41 的引用保持原样解析有效：

```text
§37  认知胶囊 (Cognitive Capsule)
§38  胶囊身份模型 (Capsule Identity Model)
§39  胶囊导入模式 (Capsule Import Modes)
§40  胶囊闭包与外部引用 (Capsule Closure and External References)
§41  胶囊导出/导入管线 (Capsule Export/Import Pipeline)
```

在此重述两条基础规则，因为 Core 的其余部分依赖它们。胶囊是一种在不同系统或 Space 之间迁移认知状态或状态变更的可移植、不可变、可审查的人工制品；它**绝非**可执行的变更授权。胶囊引入的所有内容均在目标系统的 Schema 环境下重新校验，并在目标系统的 Governance 治理策略下重新授权：源系统的信任度、权限与生命周期地位绝不自动迁移（§31.4, §41.4）。

---

# 38. 胶囊身份模型 (Capsule Identity Model)

参见胶囊伴随规范 §38。

---

# 39. 胶囊导入模式 (Capsule Import Modes)

参见胶囊伴随规范 §39。

---

# 40. 胶囊闭包与外部引用 (Capsule Closure and External References)

参见胶囊伴随规范 §40。

---

# 41. 胶囊导出/导入管线 (Capsule Export/Import Pipeline)

参见胶囊伴随规范 §41。

---

# 42. KQL — 认知查询语言 (Cognitive Query Language)

## 42.1 用途与定位 (Purpose)

KQL 是 KIP 的声明式只读查询语言。

除非使用了显式的认知投影原语，原生 KQL 默认读取底层的原始认知状态。

---

## 42.2 查询骨架 (Query skeleton)

推荐的原生形式：

```prolog
FIND(...)
WHERE {
  ...
}
AS OF ...
FOR TIME ...
WITH EPISTEMIC {
  ...
}
ORDER BY ...
LIMIT ...
CURSOR ...
```

`FIND` 与 `WHERE` 构成基线结构化查询。

---

## 42.3 默认读取原始事实 (Raw default)

普通的命题模式表达的是：

> 该可见的规范语义命题在系统中存在。

这并不代表大脑已经接受它为真。

---

## 42.4 解、绑定与作用域 (Solutions, bindings, and scope)

一个**解 (solution)** 是从查询变量名到匹配值的映射。值可以是认知元素、标量字面量、兼容 JSON 的字段值（包括数组或对象）、精确的 Schema 引用，或是虚拟查询状态（例如结构边或信念结果）。当解提供某个变量的值时，该变量即为**已绑定 (bound)**；变量在作用域内并不保证其在每个解中都有绑定。

常规模式用兼容的绑定扩展每个传入的解。重复使用已绑定的变量会约束下一次匹配；它**严禁**覆盖该绑定。同一分支内的常规模式与 `FILTER` 是合取的 (conjunctive)。顶层 `WHERE` 以及每个独立的 `UNION` 分支均从一个空解开始，使其首个模式能够产生匹配。移除所有解的模式不会从空绑定重新开始匹配；其后独立的 `UNION` 分支仍可贡献结果。

`NOT`、`OPTIONAL` 和 `UNION` 确立了 §44.3–§44.5 中的作用域边界。它们的可观测行为遵循其在块中所处位置的传入解。优化器**可以**重排求值顺序，但前提是必须保留这些绑定、边界、null 扩展和结果。特别地，将 `FILTER` 移入或移出 `OPTIONAL`，或让 `UNION` 分支继承其前序分支的绑定，通常不是等价的。

这些规则递归地适用于嵌套块以及 KML 和 META 复用的原始 `WHERE` 模式。后者依据其语法规范依然排除 `BELIEF` / `BELIEF SLOT`。所有分支共享其所属操作解析出的 Space、快照、Schema 环境、参数及适用的 Governance；独立的变量作用域不是新的授权或快照作用域。

仅在表达式（`FIND`、`FILTER` 或 `ORDER BY`）中使用的变量**必须**具有可见的模式绑定点。仅在 `NOT` 内部声明的名称在该块外部不是有效的绑定点；若在外部使用且无其他绑定点，属于 `InvalidSyntax`。在特定 `OPTIONAL` 或 `UNION` 解中缺失的可见变量属于未绑定状态，具有 §44.1 规定的 null 行为。后续的常规模式可以绑定未绑定变量；null 结果单元格不是阻止后续匹配的赋值。KML 输出句柄声明也是其变更作用域内的显式绑定点 (§53)；查询变量不会仅因共享 `?` 前缀就成为前向声明的 KML 句柄。

---

## 42.5 FIND 与解处理 (FIND and solution processing)

`FIND` 按输出顺序声明一个或多个输出表达式。可移植的形式包括变量、字段路径以及 §44.6 中的聚合函数。变量投影其绑定的值；路径投影所选字段。投影整个元素会保留其类型 (kind) 和身份标识，且仅包含调用方有权读取的字段。

逻辑处理顺序**必须**为：

1. 在已授权的可见状态上评估 `WHERE` 分支，包括请求的任何投影 (Projection)。
2. 对完全相同的完整解绑定进行去重。
3. 形成隐式分组并计算聚合（若存在）。
4. 评估输出表达式和排序键，然后应用 `ORDER BY` 和分页窗口。

去重使用解中每个可见变量的绑定，包括未在 `FIND` 中命名的变量；`NOT` 局部变量绝不参与去重。元素绑定按身份标识进行比较，而非按显示名称或序列化载荷比较。字面量绑定遵循 §9.6。Schema 符号绑定在 §20.14 下使用沿革标识 (lineage identity)（包括声明的重命名）；其返回的值仍报告精确引用。缺失绑定与显式字面量 `null` 的绑定互不相同，尽管两者均投影为 JSON `null`。

虚拟结构绑定标识相同的源/字段/目标关系（包括有序字段的位置）；虚拟信念绑定标识相同的目标和 ProjectionBasis (§27)。在同一上下文中重新评估相同的虚拟绑定不会仅因实现分配了另一个对象而产生不同的解。作为值使用的整个属性/切面对象按其可见数据内容进行比较，对象键的顺序无关紧要，数组顺序具有显著性。

通过两个 `UNION` 分支找到的相同完整解仅出现一次。两个都命名为 `Alice` 的不同概念依然是两个解，并可在 `FIND(?person.name)` 中产生两个相同的 `"Alice"` 单元格。同样，在未投影的关系绑定上存在差异的两个解仍保持独立。投影后不存在隐式的值级别 `DISTINCT`。`COUNT(DISTINCT ...)` 在每个分组内显式对其输入值进行去重 (§44.6)。

`LIMIT` 在此处理之后限制结果行数，而非限制中间匹配或投影所考虑的证据 (§46.3)。没有匹配项的有效查询将以空结果成功返回，并受 §44.6 中仅聚合空分组规则的约束。它**严禁**仅仅因为 ID 模式未匹配到可见元素就变成引用错误；无效语法、未解析的 Schema 符号以及不可用的能力即使对于空结果也依然是错误。

---

# 43. KQL 模式族系 (KQL Pattern Families)

基线模式族系：

```text
Concept Pattern (概念模式)
Proposition Pattern (命题模式)
Assertion Pattern (断言模式)
Evidence Pattern (证据模式)
Activity Pattern (活动模式)
Structural Reference Pattern (结构引用模式)
Belief Pattern (信念模式)
Belief Slot Pattern (信念槽位模式)
Search Pattern (搜索模式)
```

---

## 43.1 概念模式 (Concept Pattern)

```prolog
?person {
  type: "Person",
  name: "Alice"
}
```

显式可选形式：

```prolog
?person CONCEPT {...}
```

`type` 是用于概念类型沿革 (§20.14) 的 Schema 解析语法糖：它匹配该类型的每个可读版本，每个匹配到的元素都会报告其自身的精确 `schema_ref`。

对象模式将其所有提供的字段联合进行约束；模式中省略的字段不受约束。嵌套对象模式约束所提供的嵌套字段，而非要求与整个存储的对象相等。位于字段位置的变量绑定匹配到的值，并与其作用域内的其他出现处进行统一 (unify)。缺失字段既不提供绑定，也不匹配显式的 `null` 字段约束；查询缺失情况请使用 `OPTIONAL` 和空值检查。

`{id: :id}` 属于仅匹配 (match-only) 的身份查找。`{type: "Person", name: "Alice"}` 可能会匹配多个概念，因为名称并非全局唯一 (§7.2)；只有稳定的身份选择器才具备身份语义。命题端点中的内联概念模式遵循相同的规则，绝不创建概念。嵌套命题元组同样仅匹配既有命题；读取操作绝不创建端点或命题。

---

## 43.2 命题模式 (Proposition Pattern)

```prolog
?p (?subject, "works_for", ?org)
```

显式形式：

```prolog
?p PROPOSITION (?subject, "works_for", ?org)
```

已按身份获知的命题，**在同一个槽位**里按 id 寻址：

```prolog
?p PROPOSITION (id: :proposition_id)
```

这里的圆括号不是装饰。`( ... )` 就是命题表达式槽位，因此 id 形式在三元组能出现的任何位置都能出现——包括作为 `term` 端点，这正是「对陈述作陈述」时指名一个已存在命题的方式；也包括作为 `BELIEF` 的操作数（§46.1）：

```prolog
?meta (?p, "contradicts", (id: :other_proposition_id))
```

命题不是按字段匹配的记录：其规范身份即元组（§12.3），且不原生携带其它字段（§12.6）。因此 id 形式是一种可替换的**引用**，而非对象模式。

id 形式是**仅匹配 (match-only)** 的。凡以按结构解析或创建为职责的语句——`ENSURE PROPOSITION`，以及经由它脱糖的 `ASSERT` 语法糖——**必须**拒绝该形式，因为仅凭 id 无法创建出结构。

匹配是**规范的 (canonical)**（§12.3）：端点项匹配其 `merged_into` 链解析到同一元素的已存储端点，因此在 `MERGE CONCEPT :alicia INTO :alice` 之后，`(:alice, "knows", :bob)` 与 `(:alicia, "knows", :bob)` 都能找到存储在 `alicia` 上的元组。绑定同时保留两种视图：`?p.subject` / `?p.object` 是已存储的端点（§12.2），`?p.canonical_subject` / `?p.canonical_object` 是合并解析后的端点，因此 `FILTER(?p.subject == :alice)` 可将规范匹配收窄为实际记录在 `alice` 上的元组。合并之前的 `AS OF SEQ` 不会经由该合并解析任何内容（§48.1），`HISTORY` 则保留原始端点（§68）。

---

## 43.3 谓词变量 (Predicate variable)

```prolog
?p (?subject, ?predicate, ?object)
```

在原生 v2 中，`?predicate` 绑定确切的规范谓词引用。

它可以被投影、过滤以及跨模式进行统一 (unify)。当比较/匹配针对 Schema 符号操作时，由沿革标识 (lineage identity) 主导 (§20.14)，因此跨包版本匹配同一谓词不会拆分目标群体。它不绑定 v1 本地谓词名称。普通的标量字符串比较不会隐式解析本地别名；客户端在将符号与谓词引用进行比较之前必须先解析符号 (§20)。

谓词变量探索**应当**通过身份标识、概念模式或先验绑定至少约束一个端点。`LIMIT` 仅限制返回的行数，而不限制扫描不受约束的 `(?subject, ?predicate, ?object)` 模式的开销；运行时**可以**使用 `ResourceExhausted` 显式拒绝超出其资源限制的探索操作。

---

## 43.4 断言模式 (Assertion Pattern)

```prolog
?a ASSERTION {
  proposition: ?p,
  asserted_by: ?actor,
  stance: "support",
  mode: "stated"
}
```

---

## 43.5 证据模式 (Evidence Pattern)

```prolog
?e EVIDENCE {
  evidence_class: "tool_result"
}
```

---

## 43.6 活动模式 (Activity Pattern)

```prolog
?act ACTIVITY {
  activity_class: "inference",
  status: "completed"
}
```

---

## 43.7 结构模式 (Structural Pattern)

```prolog
?edge STRUCTURAL (
  ?experience,
  "has_step",
  ?step
)
```

绑定的 `?edge` 是虚拟的结构查询状态，不一定是持久化的认知元素。

对于有序结构字段，`?edge.index` 暴露该引用当前从零开始的顺序 (§17.4)：

```prolog
ORDER BY ?edge.index ASC
```

---

## 43.8 搜索模式 (Search Pattern)

搜索模式在查询内部执行联想检索 (§66) 并绑定每一个命中项：

```prolog
FIND(?person, ?home)
WHERE {
  ?person SEARCH CONCEPT :query WITH TYPE "Person" MODE "hybrid" LIMIT 20
  ?home BELIEF SLOT (?person, "lives_in")
}
ORDER BY ?person.retrieval.score DESC
LIMIT 5
```

语法：

```text
?var SEARCH <KIND> <term> [WITH TYPE <t>] [WITH PREDICATE <p>] [MODE <m>] [THRESHOLD <x>] LIMIT <k>
```

规则：

- 该模式将 `?var` 绑定到每个命中项（指名种类 (§66.2) 的元素），并暴露瞬态虚拟成员 `?var.retrieval.score` 与 `?var.retrieval.mode` (§66.4)。它们**可以**用于 `FILTER` 和 `ORDER BY` 中；**严禁**被写入、持久化或作为置信度读取 (§2.10)。
- `LIMIT <k>` 是**必选**的，用于限定候选集边界：该模式在经过治理过滤和 `THRESHOLD` 阈值筛选后，最多产出排名最高的 `k` 个可见命中项。分页属于外层 `FIND` 的职责 (§44.8)；该模式不接受 `CURSOR`。
- 检索针对查询的快照运行。在 `AS OF SEQ` 下为历史搜索，需要 `historical_search` 能力 (§66.1)。模式、修饰符、新鲜度与存在性保护严格遵循 §66.1–§66.5 的规定。
- 搜索模式仅可用于 KQL `FIND` 的 `WHERE` 子句。它**严禁**出现在 `NOT` 内部（搜索未命中绝不能证明事实不存在，§66.6）、KML 变更语句的 `WHERE` 块（§51.2）或 `EXPORT CAPSULE ... WHERE`（§68.2）中：近似检索绝不可用于选择变更目标或胶囊导出范围。在 `FIND` 内，它**可以**出现在 `OPTIONAL` 和 `UNION` 内部。
- 使用了搜索模式的查询结果属于 §66.6 意义上的近似结果：它在其声明的边界内是完整的，但绝非语义上的穷尽穷举。

---

# 44. KQL 表达式与子句 (KQL Expressions and Clauses)

## 44.1 点号路径表示法 (Dot notation)

示例：

```text
?x.id
?x.name
?x.attributes.summary
?a.lifecycle.status
?x._system.version
```

切面访问**可以**使用带方括号的确切/本地切面名称。

路径可用于 `FIND`、`FILTER` 和 `ORDER BY` 中。路径也可以在对象处终止，例如 `?x.attributes`、`?x.facets["MnemonicState"]` 或 `?x._system`，从而返回该完整的可见对象。使用带引号的方括号访问可以选择无法作为标识符书写的键，包括确切的包引用；带引号的键属于单个路径步进，即使它包含点号也是如此。

缺失的可选字段、缺失的切面或根植于作用域内未绑定变量的路径均产生 `null`，通过该缺失值进行的深层访问亦是如此。因此未匹配的 `?org` 将 `?org` 和 `?org.name` 均投影为 `null`，且 `IS_NULL(?org)` 为 true。这种查询 null 扩展**严禁**物化字面量、字段或反向断言。不符合 Schema 的路径以及未经授权的披露依然受制于 Schema/Governance 校验；字段缺失绝非绕过两者的许可。

---

## 44.2 `FILTER` (过滤子句)

基线操作符**应当**包括：

```text
== != < > <= >=
&& || !
```

基线内置函数**应当**包括：

```text
IN
CONTAINS
STARTS_WITH
ENDS_WITH
REGEX
IS_NULL
IS_NOT_NULL
IS_LITERAL
IS_ELEMENT
IS_KIND
LITERAL_TYPE
```

它们是函数而非中缀操作符，必须以调用形式书写，例如 `FILTER(IN(?x.name, ["A", "B"]))`。

`FILTER` 仅在其条件求值为 true 时保留解；它不绑定任何新变量。圆括号控制分组结合；否则依据 EBNF 定义，一元 `!`/`-` 结合优先级高于关系比较，其后依次是相等性比较、`&&` 与 `||`。

| 函数 | 含义 |
| --- | --- |
| `IN(value, [v1, v2, ...])` | 非 null 值是否等于列表中的某个成员；空列表不匹配任何项 |
| `IS_NULL(value)` / `IS_NOT_NULL(value)` | 字段/变量是否缺失、未绑定或显式为 null，及其反向判断 |
| `CONTAINS(text, part)` | 字符串是否包含给定的子字符串 |
| `STARTS_WITH(text, prefix)` / `ENDS_WITH(text, suffix)` | 字符串是否以给定的前缀/后缀开头/结尾 |
| `REGEX(text, pattern)` | 字符串是否匹配正则表达式；支持的正则方言和资源限制**必须**在文档中声明 |

标量比较**严禁**静默将字符串强转为数值或布尔值。基线 `FILTER` 不要求任意属性/切面数组和对象的深度相等性比较或排序；传递给 `IN` 的数组是候选项列表，而非数组比较。在将完整元素结果与标量 ID 进行比较时，应使用显式的元素身份路径。

包含缺失/未绑定/null 操作数的常规比较、成员从属与字符串测试均无法满足过滤器；空值检查是测试此类情况的显式方式。逻辑求值**必须**保留这种未知 (unknown) 条件：对其取反不会使其变为 true，`true || unknown` 为 true，而 `false && unknown` 为 false。无效的函数名称/参数数量、无效的正则表达式以及不受支持的操作均属于错误，而非空匹配。从命令和绑定参数中可确定的错误即使对于空分支也**必须**进行校验。评估解时遇到的错误**必须**沿 `NOT`/`OPTIONAL` 向上冒泡，而不得转换为成功的缺失测试或兜底行；当没有解到达依存于值的表达式时，该表达式无需检查运行时值。

---

## 44.3 `NOT` (否定子句)

```prolog
NOT {
  ...
}
```

语义为：

> 在当前已授权的可见查询域中不存在匹配项。

它**严禁**被解释为客观世界层面的假。

`NOT` 是一个相关联的存在性过滤器 (correlated existence filter)。对于每个传入的解，其已经绑定的变量在块内部可见并约束匹配。如果该块产生至少一个兼容的解，则丢弃传入的解；否则原样保留该解。与输入不共享任何变量的块对每个传入的解测试相同的独立可见存在性条件。

首次在 `NOT` 内部绑定的新变量属于该块及其后代块的局部变量。它们**严禁**导出到后续子句、同级分支或 `FIND`/`ORDER BY`。在后续独立的模式中重用此类名称将引入独立的绑定，而非从被否定的匹配中获取值。嵌套的 `OPTIONAL` 或 `UNION` 无法将绑定导出超越外层 `NOT` 边界。

```prolog
FIND(?person.name)
WHERE {
  ?person {type: "Person"}
  NOT {
    ?org {type: "Organization", key: "acme"}
    (?person, "works_for", ?org)
  }
}
```

在此示例中，`?person` 是相关联的，而 `?org` 是局部变量。该查询保留整个内部模式无可见匹配的人员。无法评估该模式（例如 Schema 或资源错误）**严禁**被视为无匹配的证明。

---

## 44.4 `OPTIONAL` (可选匹配)

`OPTIONAL` 类似于左外连接样式的可选匹配。

空值结果代表无可见匹配，不代表为假。

对于每个传入的解，使用传入的绑定评估该可选块。若存在兼容的匹配，则发出每个兼容的扩展；多个匹配会产生多个解。若不存在匹配，则保留一次传入的解，并将可选块新引入的变量置为未绑定状态。在两种情况下均**必须**保留传入的绑定。嵌套在内部 `NOT` 中引入的变量依然属于该 `NOT` 的局部变量。

可选变量在后续子句以及 `FIND`/`ORDER BY` 中处于作用域内；其缺失的值和路径在 §44.1 下产生 null。仅当可选块的完整模式（包括其内部过滤器）成功时，该可选块才算成功。部分匹配**严禁**将绑定泄漏到未匹配的兜底行中。

```prolog
FIND(?person.name, ?org.name)
WHERE {
  ?person {type: "Person"}
  OPTIONAL {
    (?person, "works_for", ?org)
    FILTER(?org.name == "Acme")
  }
}
```

该示例保留每一个匹配的 Person；在不存在可见的 Acme 匹配时，将组织设为 null。若将 `FILTER` 移至可选块闭合大括号之后，则会移除这些 null 行；这改变了查询语义。可选块内部的运行时错误会中止查询，而不会产生兜底行。

---

## 44.5 `UNION` (并集分支)

`UNION` 表示备选的模式分支。

KIP 的拼写形式是前序模式块后跟 `UNION { ... }`，而非关联连接 (correlated join)。在 `UNION` 的位置处，左操作数是当前块中前序子句累积的解集。其大括号内的右操作数独立执行，从一个空绑定开始，即使左操作数没有任何解也是如此。它**严禁**从左操作数或外层块继承查询变量绑定。两个分支都需要的任何约束必须在每个分支中重复声明，或者在 union 之后当相关变量可用时再行应用。

其结果是两个集合的按行并集，完全相同的完整解在 §42.5 下进行去重。两个分支中同名的变量独立绑定；合并后它们的名称标识相同的输出列。仅存在于一个分支中的变量在 union 之后处于作用域内，但在来自另一分支的行中处于未绑定状态。其投影值/路径为 null，而非从另一行复制的值。

```prolog
FIND(?person.name, ?org.name)
WHERE {
  ?person {type: "Person", key: "alice"}
  UNION {
    ?org {type: "Organization", key: "acme"}
  }
}
```

若两条记录均存在且显示名称分别为 `Alice` 和 `Acme`，则返回两行：`("Alice", null)` 与 `(null, "Acme")`。若 Alice 缺失，Acme 依然会出现。若为同名备选（例如两个分支均绑定 `?person`），则产生独立的 Person 解，且两者产生的完全相同的 Person 绑定仅出现一次。

右分支内部的表达式必须针对该分支自身的绑定点进行解析。例如，`?person {id: :alice} UNION { FILTER(?person.name == "Alice") }` 是无效的：右分支从未引入 `?person`。这与 union 之后的过滤器不同，后者合并后的变量处于作用域内。类似 `:alice` 的参数在每个分支中均保持可用。

连续的 `UNION` 子句向累积结果添加独立的备选项。`UNION` 之后的常规子句作用于该累积结果；其大括号内部的子句仅影响该分支。这些规则递归适用。当 union 嵌套在 `NOT` 或 `OPTIONAL` 内部时，其右分支仍然在不继承绑定的情况下启动；外层操作符随后仅测试或连接与其自身输入兼容的解。这保留了外层绑定，并防止独立分支覆盖它。

| 子句 | 在其块内读取传入绑定 | 导出新引入的变量 | 无兼容匹配时的行为 |
| --- | --- | --- | --- |
| `NOT` | 是 | 否 | 原样保留传入的解 |
| `OPTIONAL` | 是 | 是（嵌套的 `NOT` 局部变量除外） | 保留一次传入的解；新变量未绑定 |
| `UNION` 右分支 | 否 | 是（嵌套的 `NOT` 局部变量除外） | 不贡献行；保留左侧结果 |

---

## 44.6 聚合操作 (Aggregation)

基线聚合函数：

```text
COUNT
COUNT(DISTINCT ...)
SUM
AVG
MIN
MAX
```

聚合计算**必须**在已授权的可见解集上执行。

分组是隐式的：`FIND` 列表中未被聚合的投影表达式构成分组键。聚合忽略空值输入，因此当某个分组内所有行均为空值时，`COUNT(?optional)` 返回 `0`。

当仅存在聚合表达式时，完整的解集为一个分组，包括解集为空的情况。当存在分组表达式时，每个不同的分组键产生一行；没有解意味着没有分组，也没有任何行。分组会将相等的投影键值组合在一起，因此按 `?person.name` 分组可能会将同名的不同人员组合在一起；若意在区分身份，应包含 `?person.id`。

`COUNT(expr)` 对非 null 输入计数，`COUNT(DISTINCT expr)` 对不重复的非 null 输入计数。`SUM` 和 `AVG` 针对数值输入操作；`MIN` 和 `MAX` 要求相互可比较的标量输入。空分组或全 null 分组在 `COUNT` 时返回 `0`，在 `SUM`、`AVG`、`MIN` 和 `MAX` 时返回 `null`。不当类型的非 null 输入属于 `TypeMismatch`，而非数值零或静默丢弃的数据；数值结果必须满足 §9.3。聚合在分页之前消费全部去重后的解，绝不仅限于当前页。

`COUNT = 0` 不代表该命题为假。

---

## 44.7 排序子句 (Ordering)

```prolog
ORDER BY <expr> ASC|DESC [, ...]
```

多个排序键从左到右依次生效。

每个排序键默认为 `ASC`；后续排序键用于打破前面所有键的并列平局。可移植的排序键包括可比较的标量变量、字段路径以及同样出现在 `FIND` 中的聚合表达式。存在聚合时，非聚合排序键必须是分组表达式。按整个元素、数组或对象排序是不可移植的；应使用标量路径（如 `?person.name` 或 `?person.id`）。

除非未来的显式语法另有规定，空值 (Null) 在升序和降序下均**应当**默认排在最后。没有 `ORDER BY` 时，不承诺任何语义结果顺序；分页仍需要下文所述的稳定遍历。

---

## 44.8 分页子句 (Pagination)

```prolog
LIMIT :limit
CURSOR :cursor
```

KQL 分页游标**必须**为该次遍历保留单一规范认知快照。

引擎**必须**在同一次游标遍历内采用确定性的并列打破规则，使 `ORDER BY` 取值相同的解不会在翻页时重复或遗漏。

在翻页继续查询时，当前的治理权限仍然有效。

`LIMIT` **必须**是非负安全整数 (§9.3)；`0` 返回零行。`CURSOR` **必须**是不透明的非空字符串。两者均接受完整值参数。若未提供 limit，实现的任何结果上限**必须**予以披露；被截断的分页**严禁**作为完整结果呈现。

游标续查从属于其查询及其绑定参数、Space 和快照。不兼容的查询复用会导致 `CursorMismatch` 失败；跨游标族系使用会导致 `CursorTypeMismatch` 失败；格式错误、已过期或已失效的游标使用 §87.7 中的错误代码。客户端**严禁**解码或编辑令牌以篡改其位置。若锁定的快照不再可用，运行时**必须**显式失败，而非静默从当前最新头部重新开始。结果布局和 `next_cursor` 在 §81 中描述。

---

# 45. 原始路径查询 (Raw Path Queries)

**可以**保留 KIP 1 风格的原始命题路径操作符：

```prolog
(?x, "is_subclass_of"{0,5}, ?ancestor)
```

以及谓词备选项：

```prolog
(?x, "related_to" | "depends_on", ?y)
```

这些路径遍历的是存储的原始命题。

它们**严禁**自动传递信念/置信度。

当支持原始路径时，`{n}` 表示恰好 `n` 跳，`{m,n}` 表示闭区间范围，`{m,}` 表示没有查询指定的上限。边界值均为非负整数，上限小于下限属于无效语法。下限为零包含自反的零跳匹配：两个端点解析为同一个可见元素，无需遍历或要求任何命题。因此，零跳不提供命题 ID、边证据或信念承诺。

每个非零跳遍历匹配所声明谓词的可见已存储命题。备选路径在指定的命名谓词中进行选择；沿多条路径到达的相同端点解遵循 §42.5 的规则，而不会按每次游走重复计数。原始路径是一种可达性模式 (reachability pattern)，而非新推导出的传递性命题。多跳和零跳结果**严禁**为可选的链接变量绑定伪造持久化的命题；任何支持的路径值绑定必须予以显式文档说明。如上例所示，可移植的可达性查询省略了该绑定。

谓词变量表示单个确切的谓词 (§43.3)，而非路径或谓词列表。可移植的路径形式使用带引号的 Schema 符号或解析为它们的参数；带有量词或备选选项的谓词变量在语义校验期间**必须**作为 `InvalidSyntax` 予以拒绝，即使 EBNF 语法能够解析其外形。实现**必须**声明路径支持以及跳数/资源限制。超出限制时**必须**显式失败（例如 `ResourceExhausted`），而非静默截断可达性并报告未命中；`LIMIT` 不会将无界遍历转变为有界遍历。

---

# 46. BELIEF 模式 (BELIEF Pattern)

## 46.1 语法 (Syntax)

推荐形式：

```prolog
?belief BELIEF (
  ?subject,
  "predicate",
  ?object
)
```

或当命题变量已绑定时：

```prolog
?belief BELIEF (?p)
```

或当命题已按身份获知时（与 §43.2 相同的 id 形式）：

```prolog
?belief BELIEF (id: :proposition_id)
```

三元组形式只接受确切谓词，绝不接受原始路径（§45）：投影**不得**沿路径传播信念。

---

## 46.2 虚拟输出 (Virtual output)

`?belief` 是虚拟的认知投影结果。

它不是持久化存储的核心状态。

---

## 46.3 有界目标 (Bounded target)

主语和谓词在执行投影前**必须**是可接地的或已绑定的。

无界限的全局大脑投影**应当**被拒绝。有界的候选命题在最终接受前仍需评估相关的槽位竞争对手；LIMIT 仅对返回的行数设定上限，绝不对纳入考量的证据设定上限。资源耗尽将产生显式的不完整/不确定（incomplete/uncertain）结果或错误，绝不能因反对意见被隐式截断而判定为接受。

---

## 46.4 完全接地的缺失命题 (Fully grounded missing Proposition)

针对完全接地的 BELIEF 查询，即使底层不存在持久化命题，**可以**直接返回：

```text
status = insufficient
proposition_id = null
```

读取操作**严禁**凭空创建该命题。

---

# 47. BELIEF SLOT (信念槽位)

## 47.1 语法 (Syntax)

```prolog
?slot BELIEF SLOT (
  ?subject,
  "predicate"
)
```

---

## 47.2 用途 (Purpose)

BELIEF SLOT 用于评估特定主语-谓词语义槽位的候选值/冲突集合。

---

## 47.3 输出结构 (Output)

结构（`schemas/kip-projection.schema.json#/$defs/Slot`）：

```json
{
  "status": "accepted|contested|uncertain|insufficient",
  "accepted_values": [],
  "candidate_projections": [],
  "subject": {"id": "C-1"},
  "predicate_ref": "kip://...",
  "uncertainty": {},
  "explanation": {},
  "basis": {}
}
```

`basis` 为**必需**，并与投影（§27.2）一样承载策略、`valid_at` 与快照；槽位没有单独的 `policy` 或 `temporal` 成员。`subject`（引用，§8）与 `predicate_ref`（确切解析出的谓词）**可以**用于标识该槽位。`candidate_projections` 的每个条目都是一个投影，并各自携带其 `leading`。

---

槽位没有 `rejected` 状态：槽位不是主张，因此无可拒绝。拒绝属于 `candidate_projections` 中某个候选自身的投影。

---

## 47.4 空槽位 (Empty slot)

已接地的槽位**应当**返回：

```text
status = insufficient
accepted_values = []
```

而非强迫智能体从零行原始记录中自行推断未知状态。

---

# 48. KQL 时间模型 (KQL Time)

## 48.1 `AS OF` (认知时间点)

按 Space 序列号选择认知事务状态：

```prolog
AS OF SEQ 1500
```

`AS OF SEQ` 是唯一的历史坐标轴，在 KQL、META 与 `EXPORT CAPSULE` 中均如此。事务 ID 通过 `DESCRIBE TRANSACTION`（§68）解析为其 `space_seq`；挂钟瞬间通过 `DESCRIBE SNAPSHOT AT TIME :t`（§68）解析为在该瞬间或之前提交的最后一个序列号。引擎绝不猜测一个瞬间指的是若干序列号中的哪一个，历史读取总是指名其实际所依据的确切坐标。

---

## 48.2 `FOR TIME` (世界有效时间)

为认知投影指定现实世界有效时间：

```prolog
FOR TIME :world_time
```

---

## 48.3 独立性原则 (Independence)

```text
AS OF
    认知时间 (cognitive time)

FOR TIME
    现实世界有效时间 (world-valid time)
```

两者**必须**保持相互独立。

---

## 48.4 历史信念的区分 (Historical belief distinction)

KQL **必须**支持区分以下两者：

```text
大脑当时相信什么 (what the Brain believed then)
    AS OF historical cognitive state (基于历史认知状态)

大脑现在对当时的事实相信什么 (what the Brain now believes about then)
    current cognitive state + historical FOR TIME (基于当前认知状态 + 历史世界有效时间)
```

---

## 48.5 当前生效的治理规则 (Current Governance)

历史读取操作**必须**遵循当前调用者的授权状态。

**严禁**利用历史状态绕过当前的保密规则。

---

## 48.6 历史控制状态 (Historical control state)

历史认知默认使用在其认知快照处生效的 Schema、标识（identity）、信任与投影策略版本；当前的授权始终控制信息披露 (§48.5)。要求按当前策略重新解释旧数据的请求**必须**显式指定该策略，并在基线中予以披露 (§21.12)；此时的查询结果便不再是“当时相信什么”。当历史控制状态未被保留时，读取操作**必须**失败并返回 `HistoricalSnapshotUnavailable`，而**严禁**静默替换为当今的信任或策略。

---

# 49. WITH EPISTEMIC (认知参数子句)

推荐形式：

```prolog
WITH EPISTEMIC {
  purpose: "answer_user",
  risk: "low",
  policy: "optional-policy-id",
  context_refs: [],
  include_historical: false,
  include_hypothetical: false,
  explanation: "summary"
}
```

---

## 49.1 解释等级 (Explanation levels)

显式提供的 `explanation` **必须**解析为以下区分大小写的字符串之一。通过参数传入时，绑定后的值也须满足这一要求。

```text
none (无解释)
summary (摘要解释)
ledger (完整账本)
```

---

## 49.2 脱敏处理 (Redaction)

调用者**可以**被授权接收投影状态，但不被允许查看原始证据。

当解释/证据被脱敏时，返回结果**应当**显式披露。

---

# 50. KQL 结果上下文 (KQL Result Context)

KQL 响应**必须**标识其所在空间（Space）与快照；投影结果还**必须**额外暴露完整的 ProjectionBasis (§21.12)，包括：

```text
space_id (空间ID)
snapshot_seq (快照序列号)
schema_environment_version (Schema 环境版本)
resolved Epistemic Policy/version when used (生效的认知策略与版本)
world valid time when used (生效的现实世界有效时间)
materialized projection policy identity and snapshot basis when a cached projection is served (物化投射的策略身份与快照基准，见 §21.9)
```

该上下文可在后续作为决策依据完整保留。

---

# 51. KML — 认知变更语言 (Cognitive Mutation Language)

## 51.1 用途与定位 (Purpose)

KML 用于表达认知变更意图。

KML 变更仅能通过事务语义最终持久化生效。

---

## 51.2 核心变更族系 (Core mutation families)

推荐的原生族系：

```text
MUTATE (变更块)

CREATE CONCEPT (创建概念)
UPSERT CONCEPT (更新/插入概念)
ENSURE PROPOSITION (确保命题存在)

CREATE EVIDENCE (创建证据)
CREATE ASSERTION (创建断言)
CREATE ACTIVITY (创建活动)

ASSERT            (规范语法糖：ensure + assert, §55.1)

UPDATE (更新)

TRANSITION        (唯一的生命周期语句，§52.5)

SET RETENTION (设置留存规则)
PURGE (物理清除)
PURGE PAYLOAD (载荷清除)

MERGE CONCEPT (合并概念)

DEFINE            (草稿词汇，仅限独立执行，§20.16)
```

---

# 52. KML 变更语义 (KML Mutation Semantics)

## 52.1 CREATE (创建)

创建一个在历史上独立的元素，除非 `client_key` 证明其为对同一次逻辑创建的重试。

---

## 52.2 ENSURE (确保存在)

解析或创建结构上规范的对象。

用于命题 (Proposition)。

---

## 52.3 UPSERT (更新或插入)

解析具有稳定身份标识的可变概念，并应用合法的可变状态。

---

## 52.4 UPDATE (更新)

修改既有元素的合法可变字段。

UPDATE 绝不创建新元素。

---

## 52.5 TRANSITION (生命周期状态流转)

通过一条统一的语句流转生命周期状态；带引号的目标状态直接命名该动作：

```text
TRANSITION <target> TO "<state>" [BY <ref>]
           [SET FIELDS {...}] [SET STRUCTURAL {...}]
           [WHERE {...}] [LIMIT :n] [EXPECT VERSION :v ...]
```

| 状态 | 目标类型 | `BY` 子句 | 动作语义 |
|---|---|---|---|
| `retracted` | Assertion | — | 断言者自身撤回该主张（§57.3） |
| `superseded` | Assertion | 必需：指明较新的 Assertion | 原主张被证明是错的；修订血统（§57.4） |
| `corrected` | Evidence | 必需：指明新的 Evidence | 证据记录有误；纠错血统（§57.2） |
| `running`, `completed`, `failed`, `cancelled` | Activity | — | 活动状态（§16）；`SET FIELDS` / `SET STRUCTURAL` 在同一语句中原子固化终态字段与拓扑 |
| `archived` | 任意元素 | — | 移出常规召回视图，历史完全保留（§60） |
| `tombstoned` | 任意元素 | — | 逻辑删除，身份标识与审计线索保留（§60） |

引擎会根据目标类型及其当前生命周期状态对流转动作进行合法性校验，若非法则直接报错 `InvalidLifecycleTransition`；迁移至目标当前已处于的状态产生 `no_effect`（§34.4）；协议不提供 `EXPECT STATE` 守卫（§35.3）。在 `superseded` / `corrected` 以外的状态上使用 `BY`，或在 Activity 状态以外使用 `SET FIELDS` / `SET STRUCTURAL`，均属于语法错误。该状态迁移记录在元素的 `_system.state` 中，并作为 `lifecycle` 条目写入变更信封（§36.1）。`ASSERT ... SUPERSEDING` 脱糖为此语句（§55.1）。

---

## 52.6 MERGE (合并)

执行非破坏性的概念身份整合。

---

## 52.7 有界选择 (Bounded selection)

凡 `WHERE` 块可能选中无界集合的变更语句，都接受一个紧随该 `WHERE` 之后的可选 `LIMIT`：

```text
UPDATE
TRANSITION
SET RETENTION
PURGE
PURGE PAYLOAD
```

一次匹配范围超出作者预期的维护性扫描，就是一次认知状态变更；在 `PURGE` 之下更是不可逆的变更。此类扫描因此**应当**设界。

`MERGE CONCEPT` 不接受 `LIMIT`：其源和目标已被显式命名，`WHERE` 仅用于守卫它们。

`LIMIT` 仅限制受影响的元素数量，并非选择顺序；因此除非运行时显式声明了特定顺序，否则绝不能假定对较大数据集的有界扫描是确定性顺序的。

该限制适用于**不重复的目标元素**，而非匹配行。运行时从语句的变更前视图确定所选目标集合，按元素身份对其进行去重，并在写入前应用上限。通过多条匹配路径到达的元素仅被选中一次；该语句所做的更改**严禁**使更多目标进入同一语句中。`LIMIT` **必须**是非负安全整数 (§9.3)；`LIMIT 0` 不选择任何目标。

`LIMIT` 不限制 `WHERE` 扫描的数据量。运行时**可以**强制执行已声明的扫描/物化限制，并在超出这些限制时使事务失败。维护操作**应当**在应用过滤器之前从结构上约束候选集（例如按概念类型、谓词或端点）。

重复执行带上限的扫描**可以**再次选中相同的元素。为了在每个维护周期中对每个元素处理一次，请在同一次变更中写入 Schema 定义的周期标记 (cycle marker)，并在 `WHERE` 中排除已标记的元素 (§59.1)。为整个周期绑定一次周期标记，并在所有分块和重试中复用它；每次重试使用新标记会导致已完成的工作被重新纳入。每个分块都是独立的请求：使用其自身的事务幂等键，且仅在重试该分块时复用该键 (§34)。KQL 游标不对变更目标进行分页。

---

## 52.8 子句顺序与守卫位置 (Clause order and guard position)

每条变更语句均以相同的顺序收尾：`[WHERE {...}] [LIMIT :n] {EXPECT VERSION ...}`。`EXPECT VERSION` 位于 `UPSERT CONCEPT` 的大括号闭合之后、`ENSURE PROPOSITION` 的元组之后；`PURGE` 和 `PURGE PAYLOAD` 的 `REFERENCE POLICY` / `CONFIRM "PURGE"` 子句位于守卫之后。守卫绝不夹在目标和动作之间。因此一条语句只有唯一指定的前置条件位置，读者在语句结尾处即可找到它们。

---

# 53. MUTATE 变更块 (MUTATE Block)

## 53.1 语法 (Syntax)

```prolog
MUTATE {
  ...
}
```

MUTATE 块是一个内聚的声明式变更计划。

作为独立的 KML 命令，它原子化执行。

---

## 53.2 本地句柄 (Local handles)

示例：

```prolog
CREATE EVIDENCE ?e {...}
ENSURE PROPOSITION ?p (...)
CREATE ASSERTION ?a {...}
```

句柄仅在 MUTATE 块本地有效。

它们不是持久化的全局 ID。

每个输出句柄在该块中**必须**恰好声明一次；重复声明会因 `DuplicateLocalHandle` 或等价的语法错误而失败。每个句柄引用**必须**解析为块输出，或解析为该变更子句自身 `WHERE` 所绑定的变量。某个子句中的 `WHERE` 绑定不会为其他子句声明句柄，且句柄不能跨运行时操作传递，包括共享同一原子请求的各个操作。单条独立创建语句的句柄仅对该语句局部有效。客户端在后续操作中使用返回的持久化 ID 来引用其结果。

---

## 53.3 前向引用 (Forward references)

原生 v2 MUTATE **应当**允许本地前向引用。

引擎在提交之前**必须**解析并校验完整的变更图。

前向引用不要求 v1 的源码顺序执行或全局无环变更图。例如，在 Schema 允许的情况下，Evidence 可以指名生成它的 Activity，而该 Activity 可以在其 outputs 中列出该 Evidence。所有引用都必须成功解析，且每个关系自身的环、基数、同 Space 以及可变性约束依然适用。

---

## 53.4 声明式语义 (Declarative semantics)

子句的源代码出现顺序**不应当**被用作隐式的“后者胜出 (last-write-wins)”机制。

针对同一既有目标的最终变更说明若存在冲突，**应当**执行失败。

---
# 54. CREATE / UPSERT CONCEPT (创建与更新概念)

## 54.1 CREATE (创建概念)

示例：

```prolog
CREATE CONCEPT ?exp {
  TYPE "Experience"
  CLIENT KEY :experience_key
  NAME "Deployment failure"

  SET ATTRIBUTES {
    goal: :goal,
    outcome_status: "failure"
  }

  SET FACET "MnemonicState" {
    memory_strength: 0.8,
    salience: 0.9
  }
}
```

---

## 54.2 UPSERT stable Concept (更新/插入稳定概念)

```prolog
UPSERT CONCEPT ?project {
  MATCH {
    type: "Project",
    key: "kip-2"
  }

  SET FIELDS {
    name: "KIP 2.0"
  }
}
```

---

## 54.3 原生身份选择器 (Native identity selector)

原生的 UPSERT **必须**使用稳定的身份标识，例如：

```text
id
key
```

严禁仅基于名称 (name-only) 执行全局 upsert。

`id` 选择器仅寻址既有概念。若该 ID 无法解析为可访问的匹配概念，upsert **必须**以 `NotFoundOrNotVisible` 失败；它**严禁**使用客户端提供的 ID 创建元素，也不得回退到名称匹配。`key` 选择器可在 §54.4 的类型/沿革规则下创建新概念。额外的选择器字段用于约束匹配；它们不会覆盖所寻址的身份，也不授权选择任意候选项。

---

## 54.4 MATCH 中的类型 (The MATCH type)

`MATCH` 是一个对象模式 (object pattern)，因此其中的 `type` 成员与概念模式 (§43.1)
中的 `type` 完全一致：它是概念类型谱系 (lineage) 的 Schema 解析糖。它不是装饰，运行时
**必须**在 upsert 的两个环节中都遵循它：

```text
解析 (resolve)   type 以谱系的形式参与身份寻址 (§7.3)，因此在较早包版本下
                 写入的概念也能被找到
创建 (create)    type 是新概念 schema_ref 的唯一来源，绑定到 Schema 环境中
                 该谱系的写入版本 (§20.14)
```

若一次 upsert 将要创建概念却未声明类型，则**必须**失败，而不是铸造一个无类型的概念
(§10.3)。

若所声明的类型与解析到的元素不符，则视为未匹配。当选择器为 `key` 时，upsert 继续以
该类型创建；当选择器为 `id` 时，upsert 不能创建 (§54.3)，**必须**以存在性中立的方式失败，
且不得报告其所发现的类型。

---

# 55. ENSURE PROPOSITION (确保命题存在)

```prolog
ENSURE PROPOSITION ?p (
  :alice,
  "timezone",
  "+08:00"
)
```

运行时解析：

```text
确切谓词引用 (exact Predicate ref)
规范主语/宾语身份 (canonical subject/object identity)
类型化字面量 (typed Literal)
规范命题 (canonical Proposition)
```

仅通过 ENSURE 不会创建任何断言。

`ENSURE PROPOSITION ... EXPECT VERSION 0` 是仅创建形式（§35.2）：若规范命题已存在则失败，而不是解析到它。

示例中的谓词符号通过当前活动的 Schema 环境进行解析：`prefers` 与 `caused_by` 由认知记忆 Profile 定义，而领域事实（例如 `timezone`）则来自于已激活的领域模式包。

---

## 55.1 `ASSERT` 语法糖形式 (The `ASSERT` Sugar Form)

记录一条归属声明是记忆大脑最高频的认知写入操作。因此 KML 定义了一个**规范性语法糖语句**，使得在认知上保持诚实的方式同时也是最具人机工效的便捷路径：

```prolog
ASSERT ?a (:alice, "prefers", :dark_mode) {
  by: :alice,
  mode: "stated",
  confidence: 0.95,
  evidence: :msg
}
```

成员属性：

```text
by          必需 (REQUIRED)   语义行动主体      → asserted_by
mode        必需 (REQUIRED)   断言模式          → mode
stance      可选 (OPTIONAL)   默认 "support"    → stance
confidence  可选 (OPTIONAL)                     → confidence
at          可选 (OPTIONAL)   默认引擎事务时间  → asserted_at
valid       可选 (OPTIONAL)   {from, until}     → valid_time
context     可选 (OPTIONAL)   确切引用数组      → context_refs
evidence    可选 (OPTIONAL)   引用或数组        → role "support" 证据引用
key         可选 (OPTIONAL)                     → 断言 client_key
```

可选的废弃替代指示：

```prolog
ASSERT ?a (...) {...} SUPERSEDING :old_assertion
```

脱糖过程具有**规范性与确定性**：

```prolog
MUTATE {
  ENSURE PROPOSITION ?p (:alice, "prefers", :dark_mode)

  CREATE ASSERTION ?a {
    CLIENT KEY :key
    SET FIELDS {
      proposition: ?p,
      asserted_by: :alice,
      stance: "support",
      mode: "stated",
      confidence: 0.95,
      asserted_at: :engine_time_unless_at_given
    }
    SET STRUCTURAL {
      ("evidence", :msg) {role: "support"}
    }
  }

  TRANSITION :old_assertion TO "superseded" BY ?a
}
```

规则要求：

- `ASSERT` **必须**严格提交与其脱糖形式完全相同的语义；**严禁**产生额外或偏离的状态。
- 句柄是可选的；一旦指定，它将绑定新创建的断言。
- `ASSERT` **可以**作为独立语句出现，也可在 `MUTATE` 块内部使用。
- 脱糖后的各子句构成一个变更计划，而非彼此独立的多条命令：独立使用的 `ASSERT` **必须**如同这些子句同处于一个 `MUTATE` 块中一样整体提交 (§53.1)；位于 `MUTATE` 内部时，它们并入外层计划。
- `by` 决定权限的方式与 `CREATE ASSERTION` 上的 `asserted_by` 完全一致 (§28.4)：调用方绑定的 actor 需要 `assert` 权限；其他任何 actor 需要 `record_attributed_assertion` 权限；策略保留给绑定 Principal 的 actor 则需要 `assert_as_actor`，若缺少绑定则报错 `ActorBindingRequired`。
- `SUPERSEDING` 表示修正 (§14.2)：它表明旧断言是错误的。现实世界发生的变化严禁用它书写；参见附录 F.2。
- `at` 默认为引擎的事务时间，这仅当主张是在写入瞬间提出时才准确。从捕获的源材料（消息、文档、追踪记录）中提取的主张**应当**携带 `at` 并设置为源材料的观测时间 (§13.2)：否则延迟录入的旧主张将获得当今的起始键 (§25.4)，进而可能终结早于它自身的当前生效值。
- 不带 `key` 的 `ASSERT` 自身不具备重试安全性：重试的请求仅能由外壳的 `idempotency_key` 进行去重 (§34)。带有 `key` 时，创建的断言携带该 `client_key`，创建操作本身具备重放安全性。
- `context` 精确脱糖为不可变的 `context_refs`；缺省时保持既有的通用作用域，绝不能自动推断任务作用域。适配器传入规范的上下文集合。带作用域的废弃替代保留兼容的上下文谱系。
- 语法糖支持属于完整的 KIP-KML 合规 Profile (§97)。

---

# 56. CREATE EVIDENCE / ASSERTION / ACTIVITY (创建证据、断言与活动)

## 56.1 证据 (Evidence)

```prolog
CREATE EVIDENCE ?e {
  CLIENT KEY :e_key

  SET FIELDS {
    evidence_class: "user_statement",
    payload: :payload,
    observed_at: :time
  }
}
```

---

## 56.2 断言 (Assertion)

```prolog
CREATE ASSERTION ?a {
  CLIENT KEY :a_key

  SET FIELDS {
    proposition: :proposition,
    asserted_by: :alice,
    stance: "support",
    mode: "stated",
    confidence: 1.0,
    asserted_at: :time
  }

  SET STRUCTURAL {
    ("evidence", :evidence) {role: "support"}
  }
}
```

---

## 56.3 活动 (Activity)

```prolog
CREATE ACTIVITY ?act {
  CLIENT KEY :act_key

  SET FIELDS {
    activity_class: "inference",
    started_at: :time,
    ended_at: :time,
    status: "completed"
  }

  SET STRUCTURAL {
    ("inputs", :input)
    ("outputs", :assertion)
  }
}
```

---

# 57. KML 修订规则 (KML Revision Rules)

## 57.1 信念修订 (Belief revision)

正确模式：

```text
新证据 (new Evidence)
+
新断言 (new Assertion)
+
可选的废弃替代 (optional supersession)
+
活动 / 溯源记录 (Activity/provenance)
```

不得直接重写旧断言的置信度、立场或取值。

---

## 57.2 证据纠错 (Evidence correction)

正确模式：

```text
新证据 (new Evidence)
+
TRANSITION old TO "corrected" BY new
```

不得直接覆盖旧证据的载荷数据。

---

## 57.3 撤回 (Retraction)

```prolog
TRANSITION :a TO "retracted"
```

撤回操作如实保留历史载荷。该迁移仅在 `active` 状态下合法；从任何其他状态发起都以 `InvalidLifecycleTransition` 失败（§35.3）。

---

## 57.4 废弃替代 (Supersession)

```prolog
TRANSITION :old TO "superseded" BY :new
```

**严禁**仅仅因为另一主体持不同意见就使用废弃替代，亦**严禁**用它来记录现实世界发生的变化：后者属于自变更发生之时起的一条新断言，该新断言通过时间继承终结其前驱断言 (§14.2, §25.4, 附录 F.2)。

---

## 57.5 修订与派生认知 (Revision and derived cognition)

废弃替代或撤回断言、纠错证据，改变的是认知投影的计算输出。这一操作不会自动修改或撤销由此溯源根节点所派生出的认知：在原主张有效期间构建的 Insight、编译后的 Skill、WorkingState 或 SelfModel，依然保持活跃状态。

运行时**严禁**仅因某个溯源根节点被修订，就自动撤回、自动归档或自动改写下游派生认知。派生元素是否随根节点变动而失效，属于认知层面的复审决策，而非协议层的硬性规则。

运行时**必须**使派生依赖具备可复审性：`LIST DEPENDENTS` (§63.5) 提供分页遍历，而计算得出的 `_system.dependency_validity` (§57.6) 使得根节点的变更在下一次读取时（在任何复审运行之前）立即可见。根节点的变更使存储工件保持完整，而其计算得出的有效性立即变为 `needs_review`。这既不是作者手动编写的陈旧标志，也不是自动撤回。复审通过重新验证（`dependency_validation` Activity）、替换（具有自身谱系的新工件）或常规生命周期操作来解决每个受影响的工件，并通过显式的覆盖水位线记录其已完成的有界遍历。

---

## 57.6 依赖有效性 (Dependency validity)

派生断言或 Profile 工件**必须**在其产出 Activity 上携带不可变的输入契约：带有基线序列号和分组成组的固定源引用的 `DependencyBasis` Facet。每个引用钉（pin）指名元素、其读取的版本或平面计数器 (§6.3)，以及任何时间或策略依赖。引擎根据保留的源版本，或在读己所写 (§32.6) 下根据同事务输入来验证所提供的读取 pin；**严禁**在提交时用当前最新版本重新加盖旧读取的时间戳。仅在披露该基线及由此计算出的有效性的情况下，才允许提交真实偏旧的派生。分组的角色包括：

```text
all_of    每一个固定的先决条件均是必需的
any_of    固定引用构成替代性支持
context   仅供披露；绝不构成认知支持
```

分组的成员关系对派生而言是固定的；发生变更的派生属于新记录。

引擎暴露只读虚拟字段 `_system.dependency_validity` —— `current | needs_review | unverifiable` —— 连同可见的原因、所检查的基线以及 `action_eligible`。它是计算得出的，绝不可被复审者持久化或手动编写：

```text
needs_review   某个必需的 pin 发生了变更；any_of 组中丧失了所有替代性支持；
               根节点被纠错、撤回或废弃替代；发生实体识别修复 (§11.5)；
               发生录入修复 (§57.8)；先决条件已过期
unverifiable   缺少 DependencyBasis；遍历不完整；源数据不可用或对调用方隐藏；
               循环依赖缺乏外部基线
current        其他情况
```

未发生变更的替代项**可以**维持 `any_of` 组的有效性，发生变更的上下文仅被披露，不会单独否定派生的有效性。数值版本不匹配属于保守的复审触发条件，而非证明派生主张为假的证据。当 pin 指名具体平面时，仅比对这些平面的计数器；pin 的 `version` 仅记录原始读取坐标，而不作为额外的全元素守卫。生命周期、录入有效性、治理以及先决条件的有效性，对派生断言和 Concept 均**始终**以递归方式受到检查。治理**可以**授权在不泄露源数据的情况下进行验证；若无此授权，结果为 `unverifiable`，且不包含隐藏源的标识或计数。因此，缺少 DependencyBasis 的未定级遗留工件绝不会被评定为 `current`。

每次 Profile 召回（Recall）以及每次对推断派生的投影，**必须**在其读取基线处执行此项检查。获得支持但不处于 `current` 状态的派生，其可信度至多为 `uncertain`（在已有依据的情况下依然保持 `contested` 或 `rejected`）；绝不能被静默接受。原始历史依然保持可读，而在 `action_eligible` 为 false 时，行动简报严禁推荐自动应用。重新验证会创建一个带有新 DependencyBasis 的终态 `dependency_validation` Activity，并将已验证元素置于其输出之中；引擎捕获的输出版本将其绑定到该确切工件版本。重新验证严禁为旧断言替换新的前提条件——这需要创建新的断言。

产出与验证 Activity 在引擎捕获的 `_system.output_plane_versions` 中记录它们所认证的每个输出的各个平面，以输出 ID 和平面名称为键。后续发生在该平面之外的变更（例如 `MnemonicState`）保留该认证；发生在平面之内的变更在保守策略下需要重新验证，除非引擎能证明语义等价。发生变化的行为绝不继承原有认证。

`LIST DEPENDENTS` 复审会遍历任务所需的每一页与深度，记录其处理的水位线，绝不能将截断的扫描标记为完成。引擎独立于任何可选的谱系字段遍历必需的依赖链路。行动门控（action gate）会固定其所检查的依赖；执行器在采取行动之前立即重新验证这些依赖和治理规则，若检测到变更，则推迟或重新规划，而非盲目授权执行。

---

## 57.7 选择依赖 (Selection dependencies)

元素引用钉（pin）记录的是对已保留记录的消费。它并不记录命题已被接受、功能性槽位没有竞争对手、或者查询或缺席测试覆盖了完整的选择集。依赖此类判断的派生**必须**在 `DependencyBasis.queries` 中额外捕获查询依赖：规范化的选择器工件（连同其绑定的参数、作用域与基线）、结果摘要、授权视图、预期结果，以及引擎颁发的选择变更令牌（selection change token）。宿主从实际读取中捕获选择器；绝不能事后根据作者的陈述进行重构。

影响选择集的插入、移除和资格变更——包括新出现的对立断言或先前缺失的 Commitment——**必须**使令牌失效。令牌发生变更要求在当前读取基线处进行完整的重新评估；若重新评估的结果保持不变，派生**可以**维持 `current` 状态。缺失、不完整或未经授权的选择证明属于 `unverifiable`。不具备精确选择跟踪能力的引擎，在发生任何可能相关的 Space 变更后，**必须**保守地重新评估；仅仅正向引用未变无法解除选择依赖。

---

## 57.8 录入修复 (Recording repair)

当捕获的源数据完全正确时，提取或归属仍可能出错：例如 Brain 记录了 Alice 说了某句话，而她实际上从未说过。这既不是 Alice 本人撤回主张，也不是对完好 Evidence 的纠错，**严禁**被写入为这两种情况中的任何一种。

公布了 `recording_repair` (§67.4) 的运行时提供符合 `RecordingRepair` 输入结构 (`schemas/kip-cognitive-records.schema.json`) 的受保护操作。该操作需要 `repair_recording` 权限 (§29) 以及针对任何替换断言的常规权限；无论是记录归属权限还是 `update` 均不赋予修复权限。默认情况下，该权限仅限于经认证的录入者自身基于源数据的输出；更广泛的复审需要显式的受保护授权（protected grant）。

在一个事务内，引擎**必须**校验不可变源标识与摘要、源定位符、录入者的主体来源、预期版本、替换项的引用闭包以及 actor/上下文绑定；随后追加一个终态 `recording_repair` Activity，以及对错误提取的受保护作废标记，暴露为受治理的虚拟字段 `_system.recording_validity`（`valid | invalidated`，带有可发现的 `repair_ref` 或 `null`）。作废操作会在不重写元素认知载荷的前提下推进受影响元素的版本；源数据字节、原始断言载荷以及 actor 的生命周期均得以完整保留。当前的投影会排除已作废的提取，其下游依赖变为 `needs_review` (§57.6)；原始历史指明该修复，而历史读取在当前授权下使用其快照处的修复状态。修复操作推进 Space 序列号及相关的控制坐标 (§36.1)。

替换断言描述的是原始主张：其 `asserted_at` **必须**从该原始来源恢复（§13.2），绝不能取修复请求或修复事务的时间。

源定位符——由摘要绑定的字节范围、JSON Pointer 或特定格式的选择器——有助于复审提取的保真度；它绝不能证明语义蕴涵。不支持此能力的运行时必须拒绝该操作。它**可以**依据独立权限对该提取进行隔离（quarantine，§31.6），但**严禁**伪造参与者的撤回或纠正完好的 Evidence。

---

# 58. 通用 UPDATE (Generic UPDATE)

推荐形式：

```prolog
UPDATE ?target

SET FIELDS {...}
SET ATTRIBUTES {...}
SET FACET "Facet" {...}
SET STRUCTURAL {...}
UNSET ATTRIBUTES {...}
UNSET FACET "Facet" {...}
UNSET STRUCTURAL {...}

WHERE {
  ...
}

LIMIT :limit
EXPECT VERSION :version
```

守卫位于语句末尾，并**可以**指明一个版本平面（`EXPECT VERSION :v OF FACET "MnemonicState"`，§35.1），因此对同一元素的 Facet 扫描与属性写入不会相互冲突。

目标要么是由 `WHERE` 块绑定的变量，要么是直接引用。直接引用（`:id` / `"id"`）已经指名了元素，因此**可以**省略 `WHERE`——与 `TRANSITION`、`PURGE`、`SET RETENTION` 一致；即便给出 `WHERE`，它也只起守卫作用：

```prolog
UPDATE :experience_id
SET FACET "MnemonicState" {salience: 0.9}
```

---

## 58.1 非法 UPDATE 目标 (Illegal UPDATE targets)

通用 UPDATE **严禁**修改：

```text
命题元组 (Proposition tuple)
Concept merged_into / 受保护的实体识别解析状态
断言历史认知载荷 (Assertion historical epistemic payload)
证据载荷 (Evidence payload)
已完成活动的溯源拓扑 (completed Activity provenance topology)
_system 内部系统字段
治理受保护字段 (Governance protected fields)
Schema 环境配置 (Schema Environment)
```

---

## 58.2 认知修订诊断 (Epistemic revision diagnostic)

当客户端尝试直接修改不可变的断言信念历史时，运行时**应当**返回语义错误代码，例如：

```text
EpistemicRevisionRequired
```

---

## 58.3 赋值与移除语义 (Assignment and removal semantics)

`SET FIELDS`、`SET ATTRIBUTES` 和 `SET FACET` 仅在其各自的平面中为指定的键赋值。它们使用**浅层合并 (shallow merge)**：省略的键保留其原值，而提供的键则完整替换其先前的旧值。位于该键处的数组或对象被作为一个整体进行替换；不存在隐式的追加 (append)、数组并集或递归对象合并。在符合每种类型的合法字段的前提下，这些规则同样适用于 CREATE 和 UPSERT (§54) 中的对应子句。

例如，若 Schema 定义的属性 `settings` 为 `{theme: "dark", density: "compact"}`，则 `SET ATTRIBUTES {settings: {theme: "light"}}` 会使 `settings` 变为 `{theme: "light"}`。保留 `density` 的客户端必须提供完整的全新对象。对此类值的“读取-修改-写入”操作**应当**使用 `EXPECT VERSION`，可选择仅守卫受影响的平面 (§35)。

在 Schema 允许的情况下，显式的 JSON `null` 是一个被赋予的值；它不会删除键。`UNSET ATTRIBUTES {"key", ...}` 和 `UNSET FACET "Facet" {"key", ...}` 用于移除指定的键。移除不存在的可选键没有任何效果。修改后产生的元素**必须**依然满足其 Schema：移除必填字段或赋予不允许的 `null` 会导致事务失败。`SET/UNSET STRUCTURAL` 使用 §17.5 的引用语义，而非对象赋值语义。

SET 和 UNSET **严禁**绕过字段可变性或受保护平面的检查。在同一个声明式计划中对同一键发生冲突的赋值/移除操作遵循 §53.4；它们的含义**严禁**依赖于哪个动作在源码中排在最后。

---

## 58.4 批量目标与原子性规则 (Bulk target and atomicity rules)

UPDATE 语句需要至少一个 SET 或 UNSET 动作。其 `WHERE` 使用原始 KQL 匹配以及 §44 中的绑定/作用域规则；BELIEF 和 BELIEF SLOT 投影不是变更目标。每个被选中的不重复目标仅被更新恰好一次，即使连接或 UNION 为其产生多行也是如此 (§52.7)。变量目标必须解析为所选行中的持久化元素；未绑定的可选结果无法进行变更。若没有目标匹配，UPDATE 不创建任何内容，也不产生任何效果。

目标选择和表达式计算使用同一个变更前视图，包括在 §32.6 下已可见的事务本地写入。本 UPDATE 所执行的写入**严禁**改变其自身的目标集，亦不得改变同一 UPDATE 中另一项赋值的输入。因此，读取同一个计数器的两项赋值均读取其旧值，与动作顺序无关。

该语句是原子的：任何 Schema、可变性、授权、引用或版本前置条件失败都会中止其事务，而不是静默跳过无效目标。§59 中数值表达式的“键跳过”规则是针对缺失/非数值输入的特定例外，而非通用的错误恢复机制。当结果报告 `matched` 和 `updated` 时，`matched` 统计达到上限后被选中的不重复目标数，而 `updated` 统计持久化状态实际发生变化的目标数。未发生变化的目标不会产生版本递增 (§35.5)。

---

# 59. KML 更新表达式 (KML Update Expressions)

可变/Profile 数值状态**可以**支持确定性表达式，例如：

```text
ADD
MUL
CLAMP
COALESCE
```

表达式针对每个目标元素**必须**具备确定性。

当支持这些基线函数时，它们的签名与含义为：

| 函数 | 参数数量 | 结果 |
|---|---|---|
| `ADD(a, b)` | 恰好 2 个 | `a + b`；负数 `b` 执行减法 |
| `MUL(a, b)` | 恰好 2 个 | `a × b` |
| `CLAMP(x, lo, hi)` | 恰好 3 个 | `min(max(x, lo), hi)`；`lo` **严禁**大于 `hi` |
| `COALESCE(x, fallback)` | 恰好 2 个 | 若 `x` 缺失或为 `null` 则返回 `fallback`；否则返回 `x` |

操作数可以是数值字面量、绑定参数、嵌套的更新表达式，或是 UPDATE 目标自身的点号路径。表达式**严禁**读取另一个查询变量的状态：多条连接行绝不能为一个目标提供相互竞争的值。当表达式需要读取目标的字段时，使用由 ID 模式绑定的目标变量。所有赋值均读取相同的变更前目标状态 (§58.4)，而非由先前 SET 动作写入的值。

缺失的路径解析为 `null`。对于 `ADD`、`MUL` 和 `CLAMP`，缺失、`null` 或非数值操作数会产生 null 表达式结果。`COALESCE` 仅替换缺失/null 值；它不会将字符串或布尔值强转为数值。如果最终的数值表达式结果为 null 或非数值，运行时**必须**跳过该目标的该赋值键，保留其现有值或缺失状态；其他有效的赋值依然生效。这与字面量 `null` 赋值不同 (§58.3)。

错误的函数参数数量、不受支持的函数以及无效的表达式引用均属于错误，而非跳过的键。所有提供的数值和计算出的数值结果**必须**遵守 §9.3：溢出、非有限值结果、不安全整数结果或非零下溢**必须**使事务失败，而不得存储四舍五入的计数器或静默跳过更新。无效的 CLAMP 边界同样会导致失败。Schema 校验适用于最终产生的状态，包括由表达式生成的值。

---

## 59.1 记忆衰减 (Mnemonic decay)

记忆代谢机制**可以**降低 `memory_strength`；**严禁**仅仅因为时间流逝就定期衰减 Assertion 的置信度。时间相关性由认知投影（Projection）负责处理。

衰减是计算得出的，而非显式写入的。在 Cognitive Memory Profile 中，`MnemonicState.memory_strength` 是最后显式写入的基准值，`last_metabolized_at` 是其基准锚点时间，`strength_policy` 是固定的策略工件 —— 标准策略为半衰期策略 `kip:strength-half-life-30d`（`profiles/policy-strength-half-life-30d.json`）；只读虚拟成员 `effective_strength` 在评估读取时由它们动态计算得出 (Profile §6.1, §18)。读取操作绝不会将其写回。当基准值、锚点时间或策略缺失时，有效强度为 `null`（未知），运行时或 Brain **严禁**擅自代入默认值（如 `0.5`）。因此，空闲闲置的记忆不会产生写入开销、变更信封或缓存失效。

强化是一项显式变更，用于写入新的基准值与锚点时间：

```prolog
UPDATE ?memory
SET FACET "MnemonicState" {
  memory_strength: :reinforced_strength,
  last_metabolized_at: :cycle_start
}
WHERE {
  ?memory {id: :memory_id}
}
EXPECT VERSION :version OF FACET "MnemonicState"
```

`:reinforced_strength` 由 Brain 根据当前有效强度及其策略计算得出。使用信号来自显式的决策记录（DecisionRecord）和曝光日志 (§66.8)，由维护机制（Maintenance）在有界批次中并入 (§52.7)，绝不源自读取写回。数据压缩（compaction）**可以**将基准值和锚点重写为等价的数值对；但**严禁**改变所替换的原有效强度。

---

# 60. 归档、墓碑与清除 (Archive / Tombstone / Purge)

推荐语法：

```text
SET RETENTION <target> {retention_class: "...", expires_at: ...}
                       [WHERE {...}] [LIMIT :n] [EXPECT VERSION :v]
TRANSITION    <target> TO "archived"   [WHERE {...}] [LIMIT :n] [EXPECT VERSION :v]
TRANSITION    <target> TO "tombstoned" [WHERE {...}] [LIMIT :n] [EXPECT VERSION :v]
PURGE         <target> [WHERE {...}] [LIMIT :n] [EXPECT VERSION :v]
                       [REFERENCE POLICY "..."] CONFIRM "PURGE"
PURGE PAYLOAD <target> [WHERE {...}] [LIMIT :n] [EXPECT VERSION :v] CONFIRM "PURGE"
```

`<target>` 遵循与通用 UPDATE（§58）相同的规则：`?variable` 目标由 `WHERE` 块绑定，而 `:parameter` / `"id"` 已经直接指明元素，因而**可以**省略 `WHERE`。

---

## 60.1 归档 `archived` (Archive)

归档将元素移出常规召回或降低其优先级，同时保留历史。

---

## 60.2 逻辑墓碑 `tombstoned` (Tombstone)

墓碑将元素从活跃状态中逻辑移除，同时保留最小的身份/引用历史。

---

## 60.3 物理清除 `PURGE` (Purge)

物理清除在高影响策略下物理擦除字节。

引用策略的取值为：

```text
deny_if_referenced      存在必需引用时拒绝清除
tombstone_reference     清除字节，并将悬空引用置为墓碑
authorized_cascade      在显式授权下同时清除引用方元素
```

默认值为 `deny_if_referenced`：当必需引用会被破坏时，清除**应当**被拒绝。`CONFIRM "PURGE"` 是**必需的**，且不能替代策略。

其留存钩子设置了 `legal_hold`（§19.1）的元素**严禁**被清除：清除以 `LegalHoldConflict` 失败。保全在引用策略之前、在决定任何销毁之前求值，且没有任何引用策略可以凌驾其上：`authorized_cascade` **必须**在受保全的元素处停止，而不是将其作为另一元素的依赖方一并擦除。`purge` 权限不能解除保全——保全对所有人阻止擦除，这正是它成为保全而非偏好的原因。被引用策略拒绝的清除以 `PurgeDenied` 失败。

由于保全对所有人阻止擦除，设置或解除保全的权限是 `manage_legal_hold`（§29.9），与 `manage_retention` 相区分：未持有该权限而触及 `legal_hold` 的 `SET RETENTION` 以 `NotAuthorized` 失败。能够为自身设置保全的内容可使自己永久不可删除，而能够解除保全的内容则可放行该保全本要阻止的擦除。

清除**可以**留下一个最小的、不可恢复的**存根 (stub)**——元素种类、内容摘要、类别、观察时间以及执行清除的 Activity 引用——使引用完整性、溯源根身份（§23.3）与独立性计数在字节销毁之后得以保留。存根不是内容，也不是可恢复的证据。

---

## 60.4 默认不进行破坏性级联 (No destructive cascade default)

原生 KIP 2.0 **严禁**将 v1 风格的破坏性 `DETACH` 级联作为默认的删除行为。

---

## 60.5 有界移除 (Bounded removal)

所有移除类语句都接受在其 `WHERE` 之后的可选 `LIMIT`（§52.7）。移除扫描**应当**有界；`PURGE` 或 `PURGE PAYLOAD` 扫描除其必需的 `CONFIRM "PURGE"` 之外，还**应当**有界。

---

## 60.6 载荷清除 `PURGE PAYLOAD` (Payload purge)

`PURGE PAYLOAD` 彻底抹除 Evidence 元素的字节数据，同时完整保留元素记录本身。

执行载荷清除后，该 Evidence 记录保留：

```text
元素身份标识与生命周期状态
evidence_class 证据分类
content_digest 内容哈希摘要
media_type 媒体类型
observed_at 观测时间戳
source / generated_by 来源与生成活动引用
来自断言的引用证据边
```

其载荷被标记为已清除（purged）；原始字节数据 —— 内联内容或由 `content_ref` 引用的运行时内容 —— 被物理销毁且无法恢复。

规则：
- 目标**必须**是 Evidence；其他类型的元素没有载荷可清除。
- **必需**提供 `CONFIRM "PURGE"`：字节销毁是不可逆的。
- 载荷清除需要 `purge` 权限；治理策略**可以**将载荷清除与元素清除分别授权。
- `legal_hold` 法律保全同样阻止载荷清除。
- **不包含** `REFERENCE POLICY` 子句：因为 Evidence 记录本身存留，不会产生悬空引用。
- 载荷清除在事务中属于普通的状态变更变更操作；对已清除的载荷执行清除返回 `no_effect`。
- 佐证聚类与独立性统计（§23）继续基于存留的摘要和溯源信息运作；载荷清除**绝不能**破坏它们。
- 认知投影策略**可以**权衡可审查内容的缺失（例如依据 §22.4 的可验证性），但证据事件本身依然真实存在。
- 清除仅触及当前 Space 持有的字节。在清除前导出的胶囊依然携带载荷并能通过核验；Space 无法收回该胶囊。清除后导出的胶囊携带标记为 `payload: {status: "purged"}` 的记录与 `content_digest`，其自身的摘要和签名基于 Space 实际持有的内容计算。

载荷清除是实现数据最小化的核心工具：Space 可以在提取消化信息后丢弃观测到的原始字节，而无需销毁证据事件本身、其被引用关系或其溯源角色。元素清除（§60.3）仍是销毁记录本身的唯一手段。

---

## 60.7 语义擦除 (Semantic erasure)

载荷清除并不等同于语义遗忘。用户级的遗忘操作如果必须消除 Brain 从源数据中学到的认知——而不仅仅是源数据字节——则需在 `purge` 权限下执行 **ErasurePlan** (`schemas/kip-cognitive-records.schema.json`)。该计划声明其作用域（`payload_only` 或 `semantic_forgetting`；记忆接口中 `mode: "semantic"` 的 `forget` 请求在计划记录中对应 `scope: "semantic_forgetting"`）、基线以及匹配到的源事件，并枚举作用域内保留的语义副本、派生摘要、重放工件、索引与缓存、运行时持有的 blob 以及受控备份副本，连同法定保留（hold）、不可用表面和既有的外部导出记录。派生副本**可以**采用脱敏或替换操作，而非直接删除不相关的整条记录。在策略允许的前提下，每个步骤均保留充足的非内容审计信息以证明操作的执行情况。

执行器会针对并发写入重新验证授权、保留状态与闭包，建立有界批次的检查点，使物化视图失效，并验证作用域内的每个受控表面。其执行结果为 `completed`、`partial` 或 `blocked`，并附带覆盖清单（coverage manifest）与凭据（receipts）；只要仍存在任何处于作用域内的受控副本、待处理的备份擦除或未处理的依赖项，**严禁**标记为 `completed`。擦除绝不宣称能够召回先前的外部导出 (§60.6)。在声明的保留策略范围内，通过非内容的源事件墓碑阻止已擦除源事件的重新摄入；新的经授权观测则属于独立的策略决策。对于输入已被擦除的重放操作，报告其输入不可用，绝不能凭空捏造成功的重新计算。

---

# 61. MERGE CONCEPT (合并概念)

推荐形式：

```prolog
MERGE CONCEPT ?source INTO ?target
WHERE {
  ?source {id: :source_id}
  ?target {id: :target_id}
}
```

合并操作**必须**遵循前文定义的非破坏性身份语义。

每个端点**必须**解析为同一 Space 中恰好一个可见概念。空端点选择以 `NotFoundOrNotVisible` 失败；有歧义的选择以 `IdentityMergeConflict` 失败，而不是合并任意一对概念。两端点必须满足 Schema 身份兼容性 (§20.14)；仅匹配显示名称或类型字符串是不够的。该操作需要 `merge_identity` 权限，而不仅是通用的 `update` (§28.5)。

身份迁移具有原子性。将概念合并到自身没有任何效果。重复执行已完成的合并到相同的规范目标**应当**返回 `no_effect` 或显式的已合并诊断信息，而不产生新的持久化变更；已经被重定向到不兼容目标的源概念会导致 `IdentityMergeConflict` 失败。防环机制 (§11.1) 和身份修复要求 (§11.5) 依然适用。

合并保留源身份、原始命题/断言引用以及历史 (§11)。它不会隐式浅层合并属性、取别名并集或折叠行动者的断言。任何期望的可变字段整合必须在合法的 KML 中单独声明，并满足其 Schema 和版本前置条件。结果摘要**应当**标识源概念、规范目标以及重定向/碰撞效应；它**严禁**将 v1 风格的破坏性链接重写或源删除报告为原生合并行为。

---

# 62. 外部行动 (External Actions)

KML **严禁**暗示对现实世界外部行动具备原子级回滚能力。

不要将：

```text
发送邮件 (email send)
资金转账 (money transfer)
远程 HTTP 外部副作用 (remote HTTP side effect)
代码部署 (deployment)
```

置于 KIP 的原子性假设内部。

推荐的交互模式：

```text
事务 1 (Transaction 1)
    决策记录：一条 Activity（Profile 中的 action_gate），其 inputs 指名所应用的认知
    —— 确切的技能修订版本（Skill revisions）、简报提取的记忆、触发因素 —— 其 Facet 记录该决策
    + action_attempt Activity / AttemptRecord 以及持久化分派意图

外部运行时 (external runtime)
    重新校验权限、修订版本、依赖基线与租约围栏
    使用相同的 attempt_id 执行/对齐行动

事务 2 (Transaction 2)
    结果证据 (Outcome Evidence)
    + 将其链接至该决策的观测 Activity (§15.7)
    + 经验 (Experience)
```

该交互模式的返回半程即后果通道：外部结果以结果证据（§15.7）的形式返回，由仪器化组件写入，而非由其行动正被评定的行动者写入，并链接至其所观测的决策，使后果能够归因于产生它的认知。没有第一个事务，结果就没有可供评定的对象。

---

持久化运行时如何持久化分发意图、设置接管围栏以及协调其从未见过的执行结果，属于执行机制而非记忆状态：对外声明 `durable_brain_runtime` 的运行时**必须**遵循 [Brain Runtime 伴随文档](./brain/KIP-2.0-Brain-Runtime_CN.md)。对于不具备幂等性或结果查询能力的外部系统，绝不能从 KIP 获得精确一次（exactly-once）的虚假保证。

---

# 63. META — 自省与接地 (Introspection and Grounding)

## 63.1 用途与定位 (Purpose)

META 是只读的自描述、接地、运行时历史、验证、校验、预览与导出层。

---

## 63.2 只读约束 (Read-only)

META **严禁**直接修改认知、治理或模式状态。

在认知状态外部记录预览/安全审计日志不改变该语义分类。

---

## 63.3 META 命令族系 (META families)

推荐命令：

```text
DESCRIBE
LIST
SEARCH
VERIFY
VALIDATE
PREVIEW
HISTORY
CHANGES
EXPORT CAPSULE
```

`DESCRIBE` 的自省目标：

```text
PRIMER | PROTOCOL | CAPABILITIES
SPACE | SCHEMA ENVIRONMENT | PACKAGE | TYPE | PREDICATE | FACET
STRUCTURAL FIELD | COMPATIBILITY | ERROR | TRANSACTION | SNAPSHOT
CAPSULE | EPISTEMIC POLICY | TRUST | ACCESS
```

已解析的执行上下文（调用主体 Principal、行动者绑定、Space、认知投影策略）是 `DESCRIBE PRIMER`（§64）的一部分，仅针对 Space 时则由 `DESCRIBE SPACE` 给出；投影能力是 `DESCRIBE CAPABILITIES`（§67）的一部分。二者都没有独立的语句。

`LIST` 的枚举目标：

```text
SPACES | SCHEMA PACKAGES | TYPES | PREDICATES | FACETS
STRUCTURAL FIELDS | EPISTEMIC POLICIES | DEPENDENTS
```

`LIST` 支持 `LIMIT` / `CURSOR` 分页。

---

## 63.4 EXPORT CAPSULE (导出胶囊)

推荐语法：

```text
EXPORT CAPSULE ?roots
WHERE {
  ...
}
[WITH {
  closure: "...",
  provenance_depth: ...,
  include_schema: true,
  include_blobs: false,
  proof_profile: "..."
}]
[AS OF SEQ :seq]
```

操作数指定了**选定根绑定 (selection root binding)**：所有通过 `WHERE` 块绑定到 `?roots` 的元素均属于导出根集合。操作数也可以是指定单个根元素的参数或字符串，此时 `WHERE` 块仅用于约束该根元素。

`WHERE` 是**必需**的，且**必须**至少包含一条选定模式：无边界的导出不构成胶囊。`closure` 使用 §40.3 定义的取值。

生成的胶囊包含根集合加上 `WITH` 中声明的闭包，受治理策略及 §41.1 的快照一致性规则约束。结果是一个胶囊构件 (§85)；不修改任何认知状态。

---

## 63.5 LIST DEPENDENTS (列举依赖方)

推荐语法：

```text
LIST DEPENDENTS :id
  [DEPTH :n]
  [LIMIT :limit]
  [CURSOR :cursor]
```

`LIST DEPENDENTS` 枚举从某一元素派生出的认知，方式是沿派生方向对溯源拓扑做有界遍历：

```text
X ∈ Activity.inputs
    → 该 Activity
    → 其 outputs 中的每个元素
```

每个输出都是 `X` 在距离 1 上的依赖方；遍历从每个依赖方继续，直到 `DEPTH`（默认为 1）。Activity 溯源是派生谱系的唯一权威来源：Profile 所暴露的谱系字段（认知记忆 Profile 中的 `derived_from`、`compiled_from`、`compiled_by`、`consolidated_to`）是建立在其之上的只读视图，因此遍历 Activity 拓扑就已经完全覆盖了它们。

结果行**应当**携带依赖方的精确 id、类型 (kind)、距离，以及抵达它所经过的 Activity。

规则：

- `LIST DEPENDENTS` 是读取操作；**严禁**改变任何元素。
- 治理逐行生效：调用方无权发现（discover）的元素被省略，且省略与不存在不可区分 (§30.4)。遍历不会穿透调用方无权发现的元素。`truncated` 仅描述授权可见图的不完整遍历（如受限于分页、深度或资源上限）；其值**严禁**取决于是否存在不可发现的元素。返回结果标明 `coverage_scope: "authorized_view"`。这不构成全局闭包证明。全局复审或擦除需要经独立授权的内部遍历；未获该授权的调用方无论是否存在隐藏依赖方，均收到相同的作用域限制。
- 遍历有界：运行时**可以**限定 `DEPTH` 上限，并像其他 `LIST` 目标一样通过 `LIMIT` / `CURSOR` 分页。
- 可达性只是溯源拓扑，不是判断：被列出的依赖方并不因此就是过期的、错误的或需要修改的 (§57.5)。

若历史转换过程中未显式记录 Activity 溯源，则相关派生关系在此处将无法被发现。这是该次写入操作未遵循溯源规范所致，而非本命令的缺陷；系统规范与固化指引始终要求完整保留 Activity 谱系。

---

# 64. DESCRIBE PRIMER (引导说明)

`DESCRIBE PRIMER` 返回紧凑的、面向模型的引导启动构件。

```text
DESCRIBE PRIMER [MODE "compact" | "full"]
```

推荐包含的层次：

```text
Protocol (协议信息)
Execution Context (执行上下文)
Cognitive Identity (认知身份标识)
Schema Map (模式映射图)
Domain/Topic Map (领域/主题映射图)
Capability/Limit summary (能力与限制摘要)
Cognitive Safety Invariants (认知安全不变式)
```

---

## 64.1 引导说明不是内存倾倒 (Primer is not memory dump)

引导说明**应当**保持紧凑且可缓存。

---

## 64.2 调用主体与自身身份的区分 (Principal vs self)

引导说明**必须**严格区分已认证的调用主体与语义层面的自身身份 `$self`。

---

## 64.3 推荐的安全提示 (Recommended safety reminders)

```text
原始命题 != 被接受的信念 (raw Proposition != accepted belief)
缺少可见匹配 != 为假 (missing visible match != false)
SEARCH 分数 != 置信度 (SEARCH score != confidence)
置信度 != 信任度 (confidence != trust)
置信度 != 记忆强度 (confidence != memory_strength)
名称 != 身份标识 (name != identity)
源自身身份 != 目标自身身份 (source self != destination self)
证据纠错 != 覆盖覆写 (Evidence correction != overwrite)
认知内容 != 治理权限 (cognitive content != authority)
```

---

# 65. Schema META (模式自省)

推荐命令：

```text
DESCRIBE SCHEMA ENVIRONMENT
DESCRIBE PACKAGE
DESCRIBE TYPE
DESCRIBE PREDICATE
DESCRIBE FACET
DESCRIBE STRUCTURAL FIELD
DESCRIBE COMPATIBILITY FROM :from TO :to

LIST SCHEMA PACKAGES [STATUS :status]
LIST TYPES
LIST PREDICATES
LIST FACETS
LIST STRUCTURAL FIELDS
```

响应**必须**标识确切已解析的引用与模式包版本。

---

# 66. SEARCH (联想检索)

## 66.1 用途 (Purpose)

SEARCH 用于执行联想式接地检索。

推荐语法：

```text
SEARCH <KIND> :term
  [WITH TYPE :type]
  [WITH PREDICATE :predicate]
  [MODE "keyword" | "semantic" | "hybrid" | :mode]
  [THRESHOLD :threshold]
  [AS OF SEQ :seq]
  [LIMIT :limit]
  [CURSOR :cursor]
```

`AS OF SEQ` 是历史检索：无法提供历史上正确索引的运行时**必须**拒绝它（`HistoricalSearchUnavailable`），而不是悄悄检索当前状态；它是一项能力，不属于基线。

相同的检索在 KQL 查询内部可作为搜索模式（§43.8）使用，使得联想检索、结构过滤与信念投影能在针对单个快照的单次读取中协同运行。META 语句则依然作为通过 CURSOR 分页浏览命中列表的接地形式存在。

`WITH TYPE` 按已解析的 Schema 类型过滤；`WITH PREDICATE` 按已解析的谓词过滤。符号解析遵循活跃的 Schema 环境 (§20)，包括歧义错误。修饰符对于所选类别**必须**有意义；不受支持的组合**必须**予以拒绝而非忽略。特别地，v1 拼写 `SEARCH PROPOSITION ... WITH TYPE "predicate"` 属于兼容层惯例：原生 v2 使用 `WITH PREDICATE` 进行该过滤，且**严禁**静默将类型重新解释为谓词。

---

## 66.2 可检索类型 (Searchable kinds)

推荐类别：

```text
CONCEPT (概念)
PROPOSITION (命题)
ASSERTION (断言)
EVIDENCE (证据)
ACTIVITY (活动)
```

一次搜索仅指名一种类别。必须跨类别的结果需针对每种类别发起一次搜索，或者在 UNION（§44.5）内部针对每种类别使用一个搜索模式，从而确保每个命中项都保留声明的类别和接地字段。

---

## 66.3 检索模式 (Modes)

```text
keyword (关键词)
semantic (语义向量)
hybrid (混合检索)
```

`keyword` 匹配已建立索引的接地文本。它是 KIP-META 合规性 (§98) 所要求的可移植基线。`semantic` 按语义检索；`hybrid` 结合词法检索与语义检索。嵌入生成和排序算法由实现定义；Agent 提供文本，无需提供向量嵌入。

语义与混合模式取决于系统能力 (§67.4)。显式请求不受运行时支持的模式会导致 `SearchModeUnsupported` 失败；不可用的索引会导致 `SearchIndexUnavailable` 失败。原生 v2 **严禁**针对显式请求的语义/混合模式静默替换为关键词检索。请求外壳中未满足的能力要求依然使用 `UnsupportedCapability` (§67)。

若省略 `MODE`，运行时使用其文档声明的默认模式。它**应当**通过 META 披露该默认值，并**必须**在检索结果/上下文中报告实际使用的模式。需要特定模式的客户端应显式指名；v1 的“可用时混合”默认值及静默回退并不是原生的隐式 v2 规则。

---

## 66.4 检索结果 (Search result)

单条结果**应当**携带：

```text
确切 ID (exact ID)
元素类型 (kind)
确切模式/谓词标识（适用时） (exact schema/predicate identity where relevant)
安全内容片段 (safe snippet)
retrieval.score (检索评分)
retrieval.mode (检索模式)
```

概念接地**必须**包括可见的 `name` 和 `aliases` 文本 (§10.2)；Schema 定义的描述及其他关键文本也**应当**建立索引，并对其参与字段提供文档说明。命题接地**必须**包含谓词的可见本地名称/描述以及可见的字符串字面量宾语文本，并在当前治理许可时**应当**包含所引用主语与宾语 Concept 的可见显示名称；隐藏 Concept 的名称**严禁**泄漏至命题检索命中项或相关性分值中。对其他类型的检索**必须**记录其接地字段。这些字段用于辅助发现；任何字段都不会使显示名称变成身份选择器。

`retrieval.score` 是 `[0, 1]` 区间内的临时规范化相关性分值，分值越高表示越相关。它**严禁**被持久化到元素、`_system`、切面或断言置信度中。不同尺度的原始索引分值必须针对该字段进行规范化；其规范化/排序语义**应当**予以披露 (§66.5)。不能假设分值可在不同查询、模式或实现之间进行跨维度比较。

`THRESHOLD` 接受 `[0, 1]` 区间内的数值（包括作为参数提供的情况），并保留 `retrieval.score >= threshold` 的命中项。结果**必须**按分值降序返回，且阈值过滤发生在 `LIMIT` 分页上限之前。相同分值的平局在同一次游标遍历内**必须**得到一致解析，以使分页既不遗漏也不重复命中项。省略阈值不会施加额外的分值截断。

检索权限在可见排序之前应用于候选项 (§29.3, §88.5)；隐藏的候选项**严禁**影响披露的分值、摘要片段或顺序。未检索到属于空命中集合，受下文新鲜度限制的约束。

---

## 66.5 检索索引新鲜度 (Search index freshness)

在支持的情况下，SEARCH 响应**应当**披露：

```text
index_seq (索引序列号)
current_space_seq when safe (安全时的当前空间序列号)
consistency class (一致性级别)
ranking method/score semantics (排序方法与评分语义)
```

---

## 66.6 未检索到 (Search miss)

未检索到**严禁**被用来证明规范不存在。

正确性敏感的存在性检查应使用 KQL 或事务约束。

---

## 66.7 派生召回表面 (Derived recall surfaces)

SEARCH 索引新鲜度 (§66.5) 是通用规则的一个实例。

任何派生的召回表面 —— 包括搜索索引、物化投影 (§21.9)、Profile 召回缓存 —— **应当**声明其相对于 `space_seq` 的序列坐标新鲜度，且在其并非事务快照一致时**严禁**伪装为一致 (§79)。

---

## 66.8 曝光日志 (Exposure log)

读取操作绝不会强化记忆 (§2.13)。然而 Brain 仍需知晓自己检索并使用了哪些内容，因为使用是记忆应当保持可访问性的最强信号。若为每次读取都写入认知变更，会使召回沦为写入路径；而将该信号完全置于协议之外，又会导致每个 Brain 都不得不自行发明私有账本。

公布了 `exposure_log` (§67.4) 的运行时维护一份**曝光日志**：由 `ExposureRecord` 条目 (`schemas/kip-cognitive-records.schema.json`) 构成的仅追加记录，每条记录指明 Space、元素、曝光种类（`retrieved` 检索出 或 `used` 已使用）、读取的快照序列号、记录时间与主体来源，以及可选的实际使用该记录的决策。规则要求：

```text
非认知状态            无 Cognitive Element，不分配 space_seq，不产生变更信封条目
绝非证据              严禁作为 Evidence 引用，绝不构成佐证，绝不代表置信度
受治理约束            仅在 read_audit 权限下可读；逐元素的发现保护同样生效
有界保留              受保留策略管理，且受制于语义擦除计划 (§60.7)
仅限追加              条目绝不被重写；宿主对其进行显式记录
```

宿主或 Memory Interface 适配器针对其返回的条目记录 `retrieved`，针对 DecisionRecord 的 `used_refs` 记录 `used` (Profile §6.4)。维护机制（Maintenance）以有界批次读取该日志并显式写入强化操作 (§59.1)。使用情况仅通过两条显式渠道影响 `memory_strength` 或 `utility`——DecisionRecord 的 `used_refs` 以及本日志——运行时**严禁**基于未记录的读取派生上述属性；未配备该日志的 Brain 仍可严格依据其自身决策所记录的内容进行显式强化。

---

# 67. Capabilities (能力协商)

`DESCRIBE CAPABILITIES` 是主要的运行时特性协商接口。

它**应当**区分：

```text
supported (支持的特性)
available (可用的特性)
limits (配额限制)
```

---

## 67.1 支持的特性 (Supported)

运行时/记忆空间在技术上实现了该特性。

---

## 67.2 可用的特性 (Available)

当前调用主体至少在某些受许可的作用域内可以请求使用该能力。

它不是授权列表倾倒，也不代表无限制的授权。

---

## 67.3 能力详情可被脱敏 (Capability detail may be redacted)

能力列表枚举本身受到治理规则控制。

---

## 67.4 能力注册表 (Capability registry)

`DESCRIBE CAPABILITIES` 会通告、且请求中的 `requires`（§71）可声明本注册表中的条目。能力（capability）是合规运行时**可以**选择省略的特性；一致性级别（§89）所要求的所有内容均不属于能力，因而不在此列出。运行时**可以**添加自身特有的条目 —— 引擎本地名称，与这些标准条目并列报告，其他引擎对此将响应 `UnsupportedCapability`（§67.1）—— 但**严禁**重命名或重新定义以下标准能力：

```text
serializable_isolation      §32.2
atomic_batch                §75.3   单一事务中的多个操作
idempotency_retention       §34.5   取值：留存窗口时长，例如 {"seconds": 86400}
historical_reads            §48, §100
historical_search           §66.1, §43.8
semantic_search             §66.3
hybrid_search               §66.3
search_index_freshness      §66.5   取值：索引一致性，例如 {"mode": "synchronous"}
weighted_projection         §22, §27.3   超出 §21.10 与 §21.13 的信任加权策略
signed_receipts             §33.3
streaming                   §84
artifacts                   §85
change_stream               §36, §68
filtered_delivery           §36.3
watch_evaluation            运行时求值的 Watch 条件（认知记忆 Profile §5.11）
exposure_log                §66.8
draft_vocabulary            §20.16   DEFINE 与 propose_schema 权限
identity_repair             §11.5
recording_repair            §57.8   对 KIP-Core 为可选；KIP-CognitiveMemory 强制要求 (§89)
derive_permission           §29.6
record_outcome_permission   §29.8
capsule_export              §63.4
capsule_import              §39
capsule_signatures          §37.8
kip1_migration              §103    KIP 1.x 兼容性与 `DESCRIBE COMPATIBILITY`
memory_interface            Memory Interface 绑定；其各级别为 profiles/memory-bundles.json 中的能力包
durable_brain_runtime       Brain Runtime 伴随文档 (brain/KIP-2.0-Brain-Runtime.md)
receiver_fencing            Brain Runtime 伴随文档 §4
prospective_trials          Validated Learning 伴随文档 (brain/KIP-2.0-Validated-Learning.md) §5
```

请求的 `requires` 中若声明了运行时无法识别的能力（既非此注册表中的条目，亦非其自身的能力），将报错 `UnsupportedCapability`，处理方式与声明了运行时不支持的能力相同。

早期草案曾在此列出的特性如今已成为一致性级别的基本要求：`belief_slot`、`ingestion_context`、`list_dependents` 与 `payload_purge` 归属于 KIP-Core；依赖有效性（dependency validity）与计算得出的记忆强度归属于 KIP-CognitiveMemory；`materialized_projection` 则是 §21.9 的披露规则，对任何提供缓存投影服务的运行时均具约束力。运行时**可以**继续将这些名称作为引擎本地条目进行通告；要求具备其中某一特性的请求，凡声明支持相应级别的运行时均可满足。

---

# 68. META 事务与历史 (META Transaction / History)

推荐命令：

```text
DESCRIBE TRANSACTION :tx_id
DESCRIBE TRANSACTION BY IDEMPOTENCY KEY :key
DESCRIBE SNAPSHOT [AS OF SEQ :seq | AT TIME :t]
HISTORY ELEMENT :id [FROM SEQ :a] [TO SEQ :b] [LIMIT :n] [CURSOR :c]
HISTORY SPACE [FROM SEQ :a] [TO SEQ :b] [LIMIT :n] [CURSOR :c]
CHANGES SINCE :cursor [LIMIT :n]
CHANGES AFTER SEQ :seq [LIMIT :n]
```

`DESCRIBE SNAPSHOT` 返回一个快照坐标：`space_seq`、提交它的事务、其提交时间以及当时生效的模式环境版本。不带操作数时描述当前头部；`AS OF SEQ` 描述一个过去的坐标；`AT TIME :t` 将一个瞬间解析为在 `t` 或之前提交的最后一个序列号，这正是挂钟时间进入 `AS OF SEQ` 的方式（§48.1）。该坐标是一种描述，而非令牌：历史读取直接指名其序列号。

---

## 68.1 HISTORY 与 KQL AS OF 的区别 (HISTORY vs KQL AS OF)

```text
HISTORY
    状态跃迁编年史 (transition chronology)

KQL AS OF
    历史认知内容 (historical cognitive content)
```

---

## 68.2 当前生效的治理规则 (Current Governance)

历史自省遵循当前的授权状态。

---

# 69. VERIFY / VALIDATE / PREVIEW (验证、校验与预览)

这些术语具有截然不同的规范性含义。

---

## 69.1 验证 `VERIFY` (VERIFY)

```text
VERIFY CAPSULE | SCHEMA PACKAGE | RECEIPT <artifact>
```

检查：

```text
完整性 (integrity)
摘要匹配 (digest)
签名 / 证明 (signature/proof)
运行时认证一致性 (runtime attestation consistency)
```

`VERIFY RECEIPT` 重新计算 `receipt_digest`（§33.2），并在该 Receipt 指名本运行时所提交的事务时，将其与 Commit Record（§33.1）进行比对。`VERIFY SCHEMA PACKAGE` 重新计算工件摘要（§20.11），并与相同引用下已安装的工件（若存在）进行比对。签名与证明检查仅当通告了 `signed_receipts` 或 `capsule_signatures`（§67.4）时方适用。

VERIFY 不负责建立信任度或证明真实性。

---

## 69.2 校验 `VALIDATE` (VALIDATE)

```text
VALIDATE KQL | KML | CAPSULE | SCHEMA PACKAGE | IMPORT PLAN <input> [WITH {...}]
```

在不提交的前提下检查：

```text
协议合法性 (protocol legality)
核心层结构 (Core structure)
Schema 约束规则 (Schema constraints)
引用一致性 (reference consistency)
静态 / 上下文合法性 (static/contextual legality)
```

VALIDATE 不构成状态预留。

---

## 69.3 预览 `PREVIEW` (PREVIEW)

在不提交/不预留的前提下，在当前目标系统的上下文环境下模拟效果：

```text
Governance (治理策略)
Schema (模式环境)
identity mapping (身份映射)
current state (当前状态)
```

---

## 69.4 提交 `Commit` (Commit)

唯有成功的事务收据 (Transaction Receipt) 方可确立持久化的状态变更。

请求选项 `options.dry_run: true` 选择本节下的校验/预览行为。它**严禁**确立持久化的认知提交、预留身份或授权后续提交。无法满足试运行 (dry run) 的运行时**必须**显式拒绝它，而不是执行这些变更。后续真实的执行会重新校验当前状态、前置条件和治理策略。

---
# 70. 协议运行时 (Protocol Runtime)

## 70.1 传输层中立性 (Transport neutrality)

KIP 运行时可以绑定到以下传输介质：

```text
MCP
HTTP
本地 API (local API)
IPC (进程间通信)
WebSocket
容器调用 (canister calls)
其他经过认证的传输通道 (other authenticated transports)
```

可观测的 KIP 语义**必须**保持完全等价。

---

## 70.2 基线序列化格式 (Baseline serialization)

JSON 是基线的逻辑请求/响应格式。

JSON 文本**必须**采用 UTF-8 编码。

解码后的重复 JSON 对象键以及未成对的 Unicode 代理对（surrogates）**必须**被拒绝。源数值词元在绑定前**必须**按照 §9.3 进行校验。语言工具包中的 `parseCanonicalJson` 是参考的严格解码器；UTF-8 解码也**必须**拒绝无效字节。

---

# 71. 请求外壳 (Request Envelope)

推荐形式：

```json
{
  "kip": "2.0",
  "request_id": "req-...",

  "space": {
    "id": "space-1"
  },

  "execution": {
    "mode": "atomic",
    "isolation": "serializable",
    "idempotency_key": "logical-write-key"
  },

  "operations": [
    {
      "op_id": "op-1",
      "language": "KML",
      "command": "...",
      "parameters": {}
    }
  ],

  "context": {
    "purpose": "answer_user",
    "risk": "low"
  },

  "requires": {},

  "options": {
    "deadline_ms": 10000
  }
}
```

---

## 71.1 摄入上下文 (Ingestion Context)

观测到的源材料**应当**在**不经过模型生成的命令文本**的前提下直接进入证据。

请求**可以**携带一个摄入上下文：

```json
{
  "kip": "2.0",
  "ingest": {
    "evidence": [
      {
        "key": "msg",
        "evidence_class": "user_statement",
        "payload": "I prefer dark mode.",
        "media_type": "text/plain",
        "observed_at": "2026-08-14T01:00:00.000Z",
        "source_actor": {"id": "concept-alice"},
        "client_key": "message:msg-123"
      }
    ]
  },
  "operations": [
    {
      "language": "KML",
      "command": "ASSERT (:alice, \"prefers\", :dark_mode) { by: :alice, mode: \"stated\", evidence: :msg }"
    }
  ]
}
```

语义规则：

- 每个条目描述一次观测，摄入上下文属于整个请求而非某个操作：无论哪些操作引用它，一个条目在一个请求中就是一个证据元素。运行时根据声明的字段和传输层提供的内容（内联 `payload`，或 `payload_artifact` 句柄）铸造它。条目**必须**恰好声明 `payload` / `payload_artifact` 之一。
- 每个 `key` 都作为请求参数绑定，其值为铸造出的证据引用——在铸造或解析该条目的每个事务中都是同一个元素；命令以 `:key` 形式引用它（例如 `ASSERT` 中的 `evidence: :msg`）。
- 条目在请求的写事务中铸造：`atomic` 请求的那一个事务；或在 `independent` 与 `sequence` 模式下（§75），除独立 `DEFINE` 之外的 KML 操作各自的事务——`DEFINE` 提交到 Schema 环境、不铸造任何东西（§20.16）。不开启任何此类事务的请求（只有读操作，或只有 `DEFINE`）以 `InvalidRequestEnvelope` 拒绝：什么都没铸造却回答 `succeeded`，会让调用方误以为观测已被记录。
- 当请求开启多于一个此类事务时，每个条目都**必须**携带 `client_key`，否则请求在任何操作运行之前即以 `InvalidRequestEnvelope` 拒绝。每个事务都把该条目当作同一次逻辑创建的重试、通过这个键解析（§7.5、§52.1）：最先提交的事务铸造证据，其余事务都把 `:key` 绑定到同一个元素——`independent` 请求中并发的事务也是如此。
- `source_actor` 是一个元素引用——`{"id": …}` 或 `{"type": …, "key": …}`，与绑定参数可取的形状相同——记录为证据的 `source`。它从不是名称（§7.2），也从不是主体（Principal）。
- 铸造出的证据承载正常的 `_system.origin`；`client_key` 提供重试安全的逻辑标识：该键下已存储的证据若与条目声明的内容不同——类别、载荷、媒体类型或来源，或条目给出的 `observed_at` 或 Facet——则以 `ClientKeyConflict` 失败。
- 条目**可以**携带 `facets`：一个从 Facet 名称到值对象的映射，其校验与在 `CREATE EVIDENCE` 上执行 `SET FACET` 完全相同。仪表化组件正是这样为摄入的 `outcome` 附加 `OutcomeRecord` 而无需重新录入任何内容；`evidence_class` 为 `outcome` 的条目需要 `record_outcome` 权限（§29.8）。
- 摄入具有事务性：若某个事务中止，它所铸造的证据不会被持久化创建；同一请求中之后提交的事务会在那时铸造它。

证据保真度规则：运行时**应当**提供摄入（或构件句柄），以便从传输外壳中捕获观测到的载荷；智能体**不应当**在 KML 文本中重新手工录入观测内容 (§88.12)。

---

# 72. 运行时身份标识字段 (Runtime Identity Fields)

## 72.1 `request_id` (请求ID)

标识单次传输/执行尝试。

---

## 72.2 `idempotency_key` (幂等键)

标识单一逻辑变更意图。

---

## 72.3 `tx_id` (事务ID)

引擎分配的事务客观事实标识。

规范性区分：

```text
request_id (请求ID)
    ≠
idempotency_key (幂等键)
    ≠
tx_id (事务ID)
```

---

# 73. 操作对象 (Operation)

推荐形式：

```json
{
  "op_id": "op-1",
  "language": "KQL|KML|META",
  "command": "...",
  "parameters": {},
  "idempotency_key": null
}
```

`op_id` 在请求内部本地有效。

---

## 73.1 语言语义分类 (Language classification)

运行时**必须**解析并识别真实的命令语义。

调用方提供的语言标签不能将写入操作降级为只读语义。

---

# 74. 参数绑定 (Parameter Binding)

参数**必须**进行结构化绑定，严禁使用简单的字符串插值拼接。

参数必须占据完整的合法取值语法位置。

示例：

```prolog
?person {id: :person_id}
LIMIT :limit
FOR TIME :world_time
```

参数属于数据，而非代码。

请求级别的 `parameters` 对象提供共享默认值。操作自身的 `parameters` 通过逐键浅层合并覆盖这些默认值：省略的键继承共享值；提供的键替换整个值（包括对象、数组或显式 `null`）。参数名称区分大小写，且在两个对象中均不带前导 `:`。生成的绑定属于该操作；其局部变量/句柄和结果不会自动成为后续操作的参数，即使在 `sequence` 或 `atomic` 模式下也是如此。摄取提供的证据引用遵循 §71.1。

引号字符串内部的占位符是普通的字符串内容，而非替换位置：`"Hello :name"` 依然保持该字面文本。参数无法注入关键字、子句、变量名或字符串的一部分。它们仅可在接受参数的语法位置提供 Schema 符号，之后普通的 Schema 解析依然适用。

每个被引用的参数在该操作执行之前**必须**存在于有效绑定中；缺失属于 `ReferenceError`，而非隐式的 `null`。显式 `null` 依然是一个值，且仅在接收位置允许时才合法。绑定的值**必须**满足与该位置处字面量相同的类型、数值范围、引用和 Schema 约束 (§9)；结构化绑定不是绕过校验的手段。额外未使用的参数**可以**被忽略。

---

# 75. 执行模式 (Execution Modes)

原生多操作请求**必须**显式指定以下执行模式之一：

```text
independent (独立执行)
sequence (顺序执行)
atomic (原子执行)
```

除非请求中仅包含单个操作。

---

## 75.1 独立模式 `independent` (independent)

```text
操作在语义上相互独立
可以并发执行
采用独立的快照
生成独立的写入事务
失败影响在操作级别相互隔离
```

每个操作的 `results[].context.snapshot_seq` **必须**说明其所观察的快照，每个状态变更操作在 `results[].receipt` 中返回自己的收据。同一请求中某个操作的提交对其兄弟操作是否可见未作定义；需要顺序保证的客户端应使用 `sequence`。

---

## 75.2 顺序模式 `sequence` (sequence)

```text
操作按顺序依次启动
每个状态变更操作单独提交
后续操作能够看到先前已提交的效果
先前的提交不会发生回滚
```

`on_error` **可以**设置为：

```text
stop        (遇错停止，默认)
continue    (遇错继续)
```

每个状态变更操作在 `results[].receipt` 中返回自己的收据；顶层 `receipt` 仅在 `atomic` 模式下出现。`results[]` **必须**列出每个操作及其状态——对于 `stop` 之后未启动的操作为 `skipped`——使从 `outcome_unknown` 恢复的客户端能够判断哪些提交已经发生。

---

## 75.3 原子模式 `atomic` (atomic)

```text
单一事务处理
单一起始快照
读自身写入保障
全有或全无原子提交
单一 tx_id
单一状态变更 space_seq
```

`atomic` 即为 `atomic_batch` 能力（§67.4）。未通告该能力的运行时**必须**拒绝要求该模式的请求（报错 `UnsupportedCapability`），而严禁将其作为 `sequence` 执行：§75.4 正是静默降级所会破坏的语义承诺。单个 `MUTATE` 块（§53）本身已经是一个事务，因此大多数多重写入需求无需该能力即可满足；`atomic` 所增加的是批处理内部的读取能够看到该批处理自身先前的写入（§32.6）。

---

## 75.4 批处理不等于事务 (Batch is not Transaction)

```text
operations[] 列表
    ≠
原子事务 (atomic transaction)
```

除非显式指定了 `execution.mode = atomic`。

---

# 76. 只读运行时端点 (Readonly Runtime)

KIP **应当**暴露一个专门的只读执行通道，概念上等价于：

```text
execute_kip_readonly
```

在获得授权的前提下，它**可以**接收：

```text
KQL
META
VERIFY
VALIDATE
PREVIEW
HISTORY
CHANGES
EXPORT CAPSULE
```

它**必须**严格拒绝任何具有状态变更语义的操作。

---

# 77. 通用运行时端点 (General Runtime)

具备状态处理能力的端点在概念上等价于：

```text
execute_kip
```

**可以**执行 KQL/KML/META。

实际的权限由治理规则统一控制。

---

# 78. 快照令牌 (Snapshot Tokens)

运行时/META **可以**签发不透明的 `snapshot_token`。

该令牌绑定了一个可读的认知状态坐标。

它不是权限令牌。

当前生效的治理规则始终处于主导地位。

---

# 79. SEARCH 与事务快照一致性 (SEARCH and Transaction Snapshots)

存在数据延迟的语义/向量 SEARCH 索引在不一致时**严禁**被伪装为事务快照一致。

若在请求的原子事务中无法保证与快照对齐的 SEARCH，运行时**必须**：

```text
拒绝执行 (reject)
或
显式要求客户端请求更弱的一致性能力 (explicitly require weaker capability requested by client)
```

严禁静默伪造更强的一致性保证。

---

# 80. 超时期限与结果不确定性 (Deadlines and Outcome Uncertainty)

## 80.1 超时期限 (Deadline)

客户端**可以**指定超时/取消选项。

---

## 80.2 超时不等于事务中止 (Timeout is not abort)

规范性原则：

```text
客户端超时 (client timeout)
    ≠
事务已中止 (transaction aborted)
```

---

## 80.3 结果未知 (Outcome unknown)

若写入操作可能已经提交，但响应路径无法确切获取最终结果：

```text
top-level status = outcome_unknown
```

或**应当**使用等价的传输层恢复信号。

---

## 80.4 故障恢复 (Recovery)

客户端**应当**：

```text
通过幂等键查找事务状态
或
使用相同的幂等键重试完全相同的逻辑请求
```

**严禁**仅仅因为丢失了响应就创建全新的逻辑变更请求。

---

# 81. 响应外壳 (Response Envelope)

推荐形式：

```json
{
  "kip": "2.0",
  "request_id": "req-...",
  "status": "succeeded",

  "execution": {
    "mode": "atomic"
  },

  "results": [
    {
      "op_id": "op-1",
      "status": "succeeded",
      "result": {},
      "context": {}
    }
  ],

  "context": {
    "space_id": "space-1"
  },

  "snapshot": null,
  "receipt": null,
  "warnings": []
}
```

当请求中提供了 `idempotency_key` 时，`execution` 会回显该键，以便持有 `outcome_unknown` 响应的客户端可以通过键进行恢复 (§80.4)，而无需重新推导。在 `sequence` 和 `independent` 模式下，Receipts 位于 `results[].receipt` (§75)；顶层的 `receipt` 归属于原子事务。

## 81.1 操作结果与分页 (Operation results and pagination)

`results` 数组将操作结果与提交的操作相关联，即使执行模式为 `independent` 也会保留请求顺序。提供的 `op_id` 会在其结果上回显。操作的 `result` 是命令的有效载荷；它与该操作的 `error`、`context`、`receipt` 和 `next_cursor` 是分开的。没有结果项的成功集合读取**必须**返回空集合，而非缺失结果或未找到错误；仅聚合的查询依然返回其聚合结果 (§44.6)。确切的 `DESCRIBE`/引用查找则可以根据其自身契约失败为 `NotFoundOrNotVisible`。

响应 Schema 刻意将 `result` 保持开放。传输绑定**必须**记录其命令结果布局；它**应当**采用以下区分：

| 命令族系 | 结果内容 |
| --- | --- |
| `FIND` | 解集的有序投影。绑定声明其编码为行还是列、保留 `FIND` 表达式顺序，并为未绑定的可选/分支变量保留 null 单元格。分组和纯聚合查询遵循 §44.6；裸元素变量投影其已授权的元素视图，而 `BELIEF` 取值使用投影契约 (§27)。 |
| `DESCRIBE` | 请求主题的单一结构化描述，适用时包含已解析的 Schema 身份标识 (§65)。 |
| `LIST`, `HISTORY`, `CHANGES` | 所选族系的条目/记录集合，具有自身的上下文和续查信息。变更外壳保留事务边界 (§36)。 |
| `SEARCH` | 携带 §66 检索信息的精确身份命中的排序集合。 |
| `EXPORT CAPSULE` | Capsule 工件或其 Artifact 描述符/句柄 (§63.4, §85)，而非 v1 的 `UPSERT` 脚本。 |
| KML | 结构化的操作摘要，在有用时标识受影响的元素/计数；持久化结果由适当的事务收据确立，而非仅凭成功外形的摘要确立。 |
| `VERIFY`, `VALIDATE`, `PREVIEW` | §69 下的结构化验证、校验或预测效果信息；均非提交收据。 |

KIP 1 的单表达式解包、列式 `FIND` 布局以及特定于命令的变更计数器属于兼容性绑定选择，并非原生 `results[]` 外壳所隐含。兼容性适配器**必须**显式转换它们，而不是让客户端根据表达式或操作的数量进行猜测。

对于分页操作，其 `next_cursor` 属于该操作的结果外壳；其存在意味着可能还有更多结果可用，而缺失则表示所报告的遍历没有后续。它是一个不透明的特定于族系的续查凭证 (§44.8, §87.7)，而非行值或偏移量。游标不能复用于另一个操作族系或用于已改变的查询参数。在绑定使用顶层游标的情况下，顶层游标**必须**明确标识它所继续的单一遍历；它不能同时代表多个分页操作。

---

# 82. 顶级执行状态 (Top-Level Status)

推荐状态：

```text
succeeded (成功)
failed (失败)
partial (部分成功)
outcome_unknown (结果未知)
```

---

# 83. 操作执行状态 (Operation Status)

推荐状态：

```text
succeeded (成功)
failed (失败)
skipped (已跳过)
rolled_back (已回滚)
no_effect (无实际效果)
```

---

## 83.1 已回滚 `rolled_back` (rolled_back)

在原子事务中止之前，某操作可能已经在该事务中暂存执行。

`rolled_back` 表明最终未产生任何持久化状态。

---

# 84. 流式传输 (Streaming)

流式传输是**可选 (OPTIONAL)** 的。

运行时**可以**对以下内容进行流式传输：

```text
大规模 KQL 查询结果 (large KQL results)
SEARCH 检索结果
HISTORY 历史记录
CHANGES 变更记录
Capsule 胶囊字节流
```

---

## 84.1 数据帧类别 (Frames)

推荐帧类别：

```text
start (开始帧)
data (数据帧)
warning (警告帧)
progress (进度帧)
final (结束帧)
error (错误帧)
```

---

## 84.2 进度不等于已提交 (Progress is not commit)

在最终事务结果确立之前，写入流**严禁**将暂存变更呈现为已持久化。

规范原则：

```text
进度 (Progress)
    ≠
提交 (Commit)
```

---

## 84.3 变更流原子性 (Change Stream atomicity)

即便传输字节进行了分片，单一变更外壳始终代表一次单一逻辑事务。

---

# 85. 构件句柄 (Artifact Handles)

## 85.1 用途 (Purpose)

大型构件**可以**通过不透明的运行时 ArtifactRef/句柄进行传递。

示例：

```text
Capsule (胶囊)
Schema Package (模式包)
Evidence blob (证据 Blob)
proof bundle (证明包)
large export (大规模导出)
```

---

## 85.2 句柄的不透明性 (Handle is opaque)

构件句柄**严禁**被解释为：

```text
文件系统路径 (filesystem path)
URL 地址
全局认知 ID (global cognitive ID)
胶囊内容身份标识 (Capsule content identity)
```

---

## 85.3 内容身份标识 (Content identity)

可移植构件的身份标识**应当**使用密码学哈希摘要。

---

## 85.4 上传不等于导入 (Upload is not import)

将胶囊字节上传/暂存到运行时中并不代表将其中的认知导入到记忆空间中。

---

## 85.5 严禁自动拉取 URL (No automatic URL fetch)

**严禁**将任意 URL 自动解引用作为构件内容拉取。

网络访问需要显式独立的系统能力与策略许可。

---

# 86. 错误模型 (Error Model)

## 86.1 错误结构 (Error shape)

推荐形式：

```json
{
  "code": "SchemaSymbolAmbiguous",
  "category": "schema",
  "message": "...",
  "hint": "...",

  "retry": {
    "class": "requires_different_input"
  },

  "details": {}
}
```

---

## 86.2 错误分类体系 (Error categories)

推荐类别：

```text
syntax (语法错误)
protocol (协议错误)
schema (模式错误)
data (数据错误)
epistemic (认知模型错误)
governance (治理权限错误)
transaction (事务错误)
history (历史记录错误)
search (检索错误)
artifact (构件错误)
resource (资源错误)
transport (传输错误)
system (系统错误)
```

---

## 86.3 重试分类体系 (Retry classes)

推荐类别：

```text
safe_same_request (可使用相同请求安全重试)
requires_refresh (需刷新状态后重试)
requires_different_input (需修改输入参数后重试)
requires_authority (需提升权限后重试)
requires_new_snapshot (需基于新快照重试)
requires_reacquire_artifact (需重新获取构件后重试)
outcome_lookup_required (必须先查询最终事务结果)
non_retryable (不可重试)
```

---

## 86.4 存在性中立错误 (Existence-neutral errors)

在必要时使用：

```text
NotFoundOrNotVisible
```

以避免泄露受保护数据的存在性。

---

# 87. 核心错误代码注册表 (Core Error Registry)

完全合规的系统实现**应当**至少支持等价于下列情况的稳定错误代码。

## 87.1 协议与语法类 (Protocol / syntax)

```text
InvalidSyntax (语法无效)
InvalidIdentifier (标识符无效)
InvalidRequestEnvelope (请求外壳无效)
UnsupportedProtocolVersion (不支持的协议版本)
UnsupportedCapability (不支持的特性能力)
UnsupportedIsolation (不支持的隔离级别)
LanguageMismatch (语言类别不匹配)
ReadonlyViolation (违反只读约束)
DuplicateLocalHandle (本地句柄重复)
DuplicateMutationTarget (变更目标重复)
```

---

## 87.2 模式类 (Schema)

```text
SchemaSymbolNotFound (模式符号未找到)
SchemaSymbolAmbiguous (模式符号存在歧义)
SchemaSymbolConflict (模式符号冲突)
SchemaFieldNotFound (模式字段未找到)
SchemaPackageUnavailable (模式包不可用)
SchemaEnvironmentChanged (Schema环境已变更)
HistoricalSchemaUnavailable (历史Schema不可用)
TypeMismatch (类型不匹配)
ConstraintViolation (违反约束规则)
```

---

## 87.3 身份与引用类 (Identity / reference)

```text
NotFoundOrNotVisible (未找到或不可见)
ReferenceError (引用错误)
StructuralReferenceInvalid (结构引用无效)
IdentitySelectorRequired (需要身份选择器)
NameIdentityForbidden (禁止仅用名称作为身份标识)
IdentityConflict (身份标识冲突)
ClientKeyConflict (客户端键冲突)
IdentityMergeConflict (身份合并冲突)
```

---

## 87.4 认知与可变性类 (Epistemic / mutability)

```text
ImmutableField (不可变字段)
EpistemicRevisionRequired (需要进行认知修订)
EvidenceCorrectionRequired (需要进行证据纠错)
InvalidLifecycleTransition (生命周期状态迁移无效)
RetractionNotAuthorized (未授权撤回)
SupersessionMismatch (废弃替代不匹配)
EvidenceCorrectionConflict (证据纠错冲突)
ActivityTerminal (活动已处于终态)
ProjectionTargetUnbound (投影目标未绑定)
ProjectionTargetUnbounded (投影目标无界限)
ProjectionNotAuthorized (未授权执行投影)
ProjectionPolicyUnavailable (投影策略不可用)
```

---

## 87.5 治理类 (Governance)

```text
Unauthenticated (未认证)
NotAuthorized (未授权)
RequiresApproval (需要人工审批)
RequiresStrongerAuthentication (需要更强认证)
ActorBindingRequired (需要主体绑定)
ProtectedSystemField (受保护系统字段)
ProtectedGovernanceField (受保护治理字段)
ProtectedSchemaState (受保护模式状态)
LegalHoldConflict (法律保全锁定冲突)
PurgeDenied (清除操作被拒绝)
```

---

## 87.6 事务类 (Transaction)

```text
VersionConflict (版本冲突)
PreconditionFailed (前置条件未满足)
SerializationConflict (可串行化冲突)
IdempotencyConflict (幂等冲突)
TransactionUnknown (未知事务)
OutcomeUnknown (结果未知)
TransactionTooLarge (事务规模过大)
```

`TransactionUnknown` 同样覆盖这样一种情形：事务 id 格式合法，但运行时已不再保留其结果。一旦 §32.8 / §34.3 规定的结果保留窗口过期，对该 id 的查询或重放**必须**报告 `TransactionUnknown`，而不得报告“未产生任何影响”。

---

## 87.7 历史与游标类 (Historical / cursor)

```text
HistoricalSnapshotUnavailable (历史快照不可用)
CursorMismatch (游标不匹配)
CursorTypeMismatch (游标类型不匹配)
CursorExpired (游标已过期)
CursorInvalid (游标无效)
```

`CursorExpired` 与 `CursorInvalid` 覆盖所有游标族（KQL、SEARCH、HISTORY、LIST、CHANGES、EXPORT）；`details.family` 指名游标族，`details.reason` 说明原因（`expired`、`access_revoked`、`schema_changed`、`malformed`）。过期的变更游标是带有 `family: "changes"` 的 `CursorExpired`——消费者从其已持久记录的序列号重新开始，绝不从当前头部开始（§69）。

---

## 87.8 检索类 (Search)

```text
SearchModeUnsupported (不支持的检索模式)
SearchIndexUnavailable (检索索引不可用)
HistoricalSearchUnavailable (历史检索不可用)
```

---

## 87.9 构件与证明类 (Artifact / proof)

```text
ArtifactUnavailable (构件不可用)
ArtifactTooLarge (构件体积过大)
ArtifactParseError (构件解析错误)
DigestMismatch (摘要不匹配)
ProofInvalid (证明无效)
SignerUnknown (未知签名者)
BlobUnavailable (Blob不可用)
CapsuleValidationFailed (胶囊校验失败)
ImportPreviewConflict (导入预览冲突)
```

---

## 87.10 资源与运行时类 (Resource / runtime)

```text
ResourceExhausted (资源耗尽)
ResultLimitExceeded (结果超出配额限制)
ExecutionTimeout (执行超时)
RateLimited (触发速率限制)
InternalError (内部错误)
```

---
# 88. 安全要求 (Security Requirements)

## 88.1 主体伪造防护 (Principal spoofing)

请求体内部声称的身份**严禁**替代通过传输层认证的调用主体 (Principal)。

---

## 88.2 命令与参数注入防护 (Command/parameter injection)

参数绑定**必须**是结构化的。

---

## 88.3 只读绕过防护 (Readonly bypass)

只读约束的强制执行**必须**基于经过解析后的真实语法语义进行分类。

---

## 88.4 游标伪造防护 (Cursor forgery)

游标**必须**是不透明且经过防篡改认证的，或在服务端进行安全映射。

---

## 88.5 检索泄露防护 (Search leakage)

治理规则**必须**在产生用户可见的检索排名/计数/摘要行为之前完成过滤。

---

## 88.6 聚合泄露防护 (Aggregate leakage)

隐藏记录**严禁**通过未经授权的以下行为发生侧信道泄露：

```text
COUNT (计数)
ORDER BY (排序)
FILTER (过滤)
NOT (否定)
OPTIONAL (可选匹配)
```

---

## 88.7 构件 SSRF 防护 (Artifact SSRF)

构件处理**严禁**自动解引用任意外部 URL。

---

## 88.8 记忆注入防护 (Memory injection)

导入的认知内容在缺乏目标空间显式治理许可的情况下，**严禁**：

```text
重写目标自身身份 (rewrite destination self)
提升权限 (elevate authority)
修改信任策略 (change Trust Policy)
激活可执行技能 (activate executable Skills)
安装模式包 (install Schema)
```

---

## 88.9 来源洗白防护 (Origin laundering)

衍生、摘要或导入的认知内容**必须**完整保留与权限相关的源头血统。

---

## 88.10 捏造佐证防护 (Manufactured corroboration)

复制或衍生操作**严禁**凭空产生独立的认知证据。

---

## 88.11 反驳证据移除防护 (Counter-Evidence removal)

证据的删除/清除**应当**可审计且保持保守，因为移除反驳证据会实质性改变未来的认知投影结果。

---

## 88.12 证据保真度 (Evidence fidelity)

模型生成的命令文本不是观测载荷的可信载体：模型在重新键入内容时可能会截断、转述或产生幻觉 —— 由此产生的“证据”便构成了凭空伪造。

运行时**应当**提供摄入上下文 (§71.1) 或构件句柄，以便观测到的内容直接从传输外壳进入证据。在使用摄入机制时，运行时**必须**完整保留提供的载荷/构件，而不得经过模型重写。

---

# 89. 一致性合规模型 (Conformance Model)

系统实现声称支持**一致性级别 (conformance level)**，绝不能声称支持某一级别的不完整子集：

```text
KIP-Core               §90–§99 的全部要求：数据模型、Schema、结构化基准与 kip:memory-default 策略、
                       治理、事务、KQL（包括 BELIEF SLOT 与搜索模式）、KML、
                       META（包括关键词 SEARCH、LIST DEPENDENTS 与 PURGE PAYLOAD）
                       以及运行时（包括摄入上下文）
KIP-CognitiveMemory    KIP-Core 加上标准 Profile 包、依赖有效性 (§57.6)、
                       计算得出的记忆强度 (Profile §18)、录入修复 (§57.8)
                       以及 Profile 不变量 (KIP-2.0-Invariants.md Part B)
```

`KIP-Schema`、`KIP-Epistemic`、`KIP-Governance`、`KIP-Transactions`、`KIP-KQL`、`KIP-KML`、`KIP-META` 与 `KIP-Runtime` 各领域对 KIP-Core 要求进行划分，用于测试选择与诊断。每个领域的章节列出了 KIP-Core 对其提出的要求；属于能力 (§67.4) 的特性在各章节中仅作为能力指名。一致性报告**可以**列出各领域的结果；单独通过某个领域本身不构成任何合规性声明。

其余所有特性均为能力 (§67.4)，仅在公布时予以公布并衡量：胶囊支持 (§95)、历史读取 (§100)、高保证加固 (§101)、KIP 1.x 迁移 (§103) 以及注册表中的可选特性。Memory Interface 绑定拥有自身独立的级别（伴随规范 §2）——`memory_basic`、`memory_experience` 与 `memory_learning`——由 Brain 在其运行所依赖的 Nexus 级别之上进行声明；持久化工作机制与胶囊交换属于绑定所公布的能力，而非级别。Brain Runtime 与 Validated Learning 伴随规范定义的是能力，而非级别。`profiles/memory-bundles.json` 在不拆分包谱系的前提下为每个级别显式声明了 `kip://profiles/cognitive-memory@2.0.0` 的累积符号白名单，使 `memory_basic` 部署无需将高阶学习或后台工作进程符号暴露给模型提示词。

依据分层冻结策略（规范状态），KIP 2.0 稳定版冻结边界涵盖 `KIP-Core`、`memory_basic` 与 `kip://domains/general@1.0.0`。扩展层（超出 `memory_basic` 的 `KIP-CognitiveMemory` 高阶特性、`memory_experience`、`memory_learning`、`brain/KIP-2.0-Validated-Learning_CN.md` 与 `brain/KIP-2.0-Brain-Runtime_CN.md`）独立演进，仅在通过 `brain/BrainEvaluation_CN.md` 中的实证门禁后独立转正。

运行时**严禁**凭模型或参考预言机（reference oracle）的结果声称达到某一级别；声明必须立足于可执行引擎测试套件 (`conformance/engine-suite/`) 以及针对引擎自身运行的适用测试向量。

---

# 90. KIP-Core 核心合规性 (KIP-Core Conformance)

要求对以下各项具备等价语义：

```text
Concept (概念)
Proposition (命题)
Assertion (断言)
Evidence (证据)
Activity (活动)
common envelope (通用外壳)
exact local IDs (精确本地ID)
truth-neutral Proposition (真值中立命题)
Assertion immutability/revision (断言不可变性与修订规则)
Evidence correction (证据纠错规则)
Structural References (结构引用)
Facets (切面扩展)
retention (留存规则)
non-destructive merge (非破坏性合并)
```

---

# 91. KIP-Schema 模式合规性 (KIP-Schema Conformance)

要求支持：

```text
immutable versioned Package artifacts (不可变且带版本的模式包构件)
exact version persistence (精确版本持久化)
Schema Environment (Schema环境管理)
unambiguous alias resolution (无歧义别名解析)
Type/Predicate/Facet/Structural definitions (类型/谓词/切面/结构定义)
constraint validation (约束校验)
Schema META introspection (Schema META自省)
```

---

# 92. KIP-Epistemic 认知合规性 (KIP-Epistemic Conformance)

要求支持：

```text
support/reject/uncertain 立场
断言生命周期，包含计算得出的 expired (§14.3)
开放世界假设下的未知 (insufficient) 状态
accepted/rejected/contested/uncertain/insufficient (+ leading)
结构化投影基准 (§21.10) 与 kip:memory-default (§21.13)
包含槽位冲突的最终信念 (§21.11) 以及完整的 ProjectionBasis (§21.12)
上下文匹配 (§25.3)
时间继承与时间界限 (§25.4, §25.5)
同命题直接冲突
functional、functional_by 以及 exclusive 冲突支持
hypothetical/predicted/imported 模式区分
证据不可倍增原则
可审计的投影策略标识
```

信任加权策略与信任校准属于 `weighted_projection` 能力 (§67.4)。

---

# 93. KIP-Governance 治理合规性 (KIP-Governance Conformance)

要求支持：

```text
Principal (调用主体)
MemorySpace (记忆空间)
current authorization (当前生效授权)
discover/read/search/project separation (发现/读取/检索/投影权限解耦)
cognitive vs Governance state separation (认知状态与治理状态严格分离)
actor attribution vs representation (主体归属与代表行权严格分离)
commit-time revocation (提交时权限撤销校验)
origin non-malleability (来源信息防篡改性)
authority non-amplification (权限不放大原则)
existence protection (存在性保护)
```

---

# 94. KIP-Transactions 事务合规性 (KIP-Transactions Conformance)

要求支持：

```text
atomic transaction (原子事务)
one start snapshot (单一起始快照)
read-your-writes (读自身写入保障)
no dirty reads (杜绝脏读)
commit/abort (原子提交/中止)
Commit Record (提交记录)
space_seq (空间序列号)
Receipt (提交收据)
idempotency (幂等性保障)
preconditions (前置条件检查)
Change Envelope (变更外壳)
```

事务是 §32.1 定义的单元：单条语句或单个 `MUTATE` 块（§53）。单个事务内的多个操作属于 `atomic_batch` 能力（§75.3），本 Profile 不作强制要求。

---

# 95. 胶囊能力要求 (Capsule Capability Requirements)

参见胶囊伴随规范 [KIP-2.0-Capsule-Specification_CN.md](./KIP-2.0-Capsule-Specification_CN.md) §95：要求列表与其所测试的章节一并维护。胶囊支持通过 `capsule_export` 与 `capsule_import` 公布（§67.4），不再作为 Profile 声明（§89）；未公布这两项能力的实现不对其进行衡量。

---

# 96. KIP-KQL 查询语言合规性 (KIP-KQL Conformance)

要求支持：

```text
FIND
WHERE
Concept, Proposition, Assertion, Evidence 与 Activity 模式
Structural 模式
BELIEF 与 BELIEF SLOT
搜索模式 (§43.8)
FILTER
NOT
OPTIONAL
UNION
aggregation (聚合函数)
ORDER BY
LIMIT
CURSOR
FOR TIME
WITH EPISTEMIC，包括解释等级与账本 (§49)
精确 Schema 引用
治理过滤
快照上下文与 ProjectionBasis (§50)
```

仅支持子句名称是不够的：合规性包括解处理规则 (§42.5)、变量可见性与嵌套块语义 (§42.4, §44.3–§44.5)、null/空分组行为 (§44.1–§44.6) 以及稳定的排序/分页 (§44.7–§44.8)。相应的 KQL 测试向量不仅测试已授权可见性，还考察这些边界。

属于能力且仅在公布时衡量的特性 (§67.4)：`AS OF SEQ`（`historical_reads`）、`AS OF SEQ` 下的搜索模式（`historical_search`），以及实现需声明其支持与限制的原始路径操作符 (§45)。

---

# 97. KIP-KML 变更语言合规性 (KIP-KML Conformance)

要求支持：

```text
MUTATE（原子连贯形成），包含本地前向引用
ASSERT 语法糖（规范脱糖）
Concept 创建/更新插入
ENSURE Proposition
Evidence、Assertion 与 Activity 创建
Facets 与 Structural 变更
不可变字段强制保护
安全 UPDATE (§58)
TRANSITION：断言生命周期、证据纠错、Activity 状态、归档与墓碑标记
SET RETENTION
PURGE 与 PURGE PAYLOAD
MERGE CONCEPT（非破坏性）
EXPECT VERSION，包括版本平面
幂等性集成
治理与 Schema 校验
```

属于能力且仅在公布时衡量的特性 (§67.4)：`DEFINE`（`draft_vocabulary`）；§59 的更新表达式为可选，若支持则遵循该节规定。

---

# 98. KIP-META 元语言合规性 (KIP-META Conformance)

要求支持：

```text
DESCRIBE PRIMER, PROTOCOL, CAPABILITIES, SPACE, ACCESS, ERROR
DESCRIBE TRANSACTION 与 SNAPSHOT (§68)
Schema 自省 (§65) 与 DESCRIBE EPISTEMIC POLICY
LIST DEPENDENTS (§63.5)
SEARCH keyword
VERIFY RECEIPT 与 SCHEMA PACKAGE；VALIDATE KQL, KML 与 SCHEMA PACKAGE
经治理过滤的自省
结构化错误提示
```

属于能力且仅在公布时衡量的特性 (§67.4)：语义/混合 SEARCH、历史搜索、`HISTORY` 与 `CHANGES`（`change_stream`）、胶囊描述、验证、校验、预览与导出（`capsule_export`、`capsule_import`）、`DESCRIBE COMPATIBILITY`（`kip1_migration`）以及 `DESCRIBE TRUST`（`weighted_projection`）。

---

# 99. KIP-Runtime 运行时合规性 (KIP-Runtime Conformance)

要求支持：

```text
协议版本标识
请求/响应外壳
结构化参数绑定
Space 解析
已认证的主体上下文
单操作执行；independent 与 sequence 执行模式
只读执行路径 (§76)
幂等性与 Receipts 收据
通过 id 和幂等键查找事务 (§68, §80.4)
outcome_unknown 与恢复机制 (§80)
摄入上下文 (§71.1)
稳定错误模型
```

属于能力且仅在公布时衡量的特性 (§67.4)：`atomic` 模式（`atomic_batch`）、流式传输、构件句柄、已签名收据与过滤投递；快照令牌 (§78) 为可选特性。

---

# 100. 历史读取 (Historical Reads)

参见 [KIP-2.0-Optional-Profiles-and-Migration_CN.md](./KIP-2.0-Optional-Profiles-and-Migration_CN.md) §100。历史读取即 `historical_reads` 能力（§67.4）：公布了超出当前顶端留存的实现将对照其进行衡量，未公布的则不予衡量。

---

# 101. 高保证加固 (High-Assurance Hardening)

参见同一伴随规范 §101。其要求是对合规实现的附加加固，绝非核心规范的放宽；客户端可信赖的加固项均作为能力公布（`signed_receipts`, `capsule_signatures`, `serializable_isolation`, §67.4）。

---

# 102. 核心合规不变式列表 (Required Conformance Invariants)

合规的原生 KIP 2.0 实现**必须**保持登记于 [KIP-2.0-Invariants_CN.md](./KIP-2.0-Invariants_CN.md) Part A 的 49 条跨领域不变量，该文档是本规范与认知记忆 Profile 共用的唯一注册表。注册表保留本节的编号——`§102 invariant 17` 即注册表第 17 行——并为每条不变量指明确立它的章节与钉住它的一致性向量（一致性 §27）。Profile 自身的不变量是同一注册表的 Part B（Profile §23）。

---

# 103. KIP 1.x 迁移指南 (KIP 1.x Migration)

参见伴随规范 [KIP-2.0-Optional-Profiles-and-Migration_CN.md](./KIP-2.0-Optional-Profiles-and-Migration_CN.md) §103，以及操作指南 [migration/KIP-2.0-Migration-from-1.x_CN.md](./migration/KIP-2.0-Migration-from-1.x_CN.md)。KIP 1.x 仅作为兼容与迁移的数据来源，并不构成 KIP 2.0 语义的定义。迁移支持即 `kip1_migration` 能力（§67.4）；仅在公布了该能力的实现上，`DESCRIBE COMPATIBILITY`（§63.3）方可得到响应。

---

# 104. 面向模型的极简引导 (Model-First Primer)

使用可选记忆接口（Memory Interface）的业务智能体仅需加载紧凑的[智能体速查卡](./brain/MemoryInterface_CN.md)。直接使用 KIP 的调用方可根据需要加载[召回](./brain/KIPRecall_CN.md)、[形成](./brain/KIPFormation_CN.md)或[维护](./brain/KIPMaintenance_CN.md)速查卡。完整的语法参考手册仍可供罕见操作及引擎开发者查阅。

面向智能体的极简 KIP 2.0 引导说明**应当**可直接从 META 派生，其内容形式大致如下：

```text
KIP 2.0 极简指南

READ (读取):
  FIND(...) WHERE {...}

Raw Proposition (原始命题):
  ?p (?s, "predicate", ?o)
  存在 != 信念 (existence != belief)

Belief (信念):
  ?b BELIEF (?s, "predicate", ?o)

Slot belief (槽位信念):
  ?slot BELIEF SLOT (?s, "predicate")

Assertion (断言):
  ?a ASSERTION {proposition:?p, stance:"support"}

Evidence (证据):
  ?e EVIDENCE {evidence_class:"tool_result"}

Structural (结构引用):
  ?edge STRUCTURAL (?source, "has_step", ?target)

Historical cognition (历史认知状态):
  AS OF SEQ :seq

World-valid time (世界有效时间):
  FOR TIME :time

WRITE (写入):
  ASSERT (s, "p", o) {by, mode, evidence}
    语法糖：确保命题存在 + 创建断言 (sugar: ensure Proposition + create Assertion)
  MUTATE { ... }
  ENSURE PROPOSITION
  CREATE EVIDENCE
  CREATE ASSERTION
  CREATE ACTIVITY
  UPDATE 可变状态
  TRANSITION（撤回 retract / 废弃替代 supersede / 更正 correct / 归档 archive / 墓碑 tombstone）
  MERGE 非破坏性合并

GROUND (接地):
  SEARCH
  DESCRIBE TYPE/PREDICATE/FACET/STRUCTURAL FIELD

CHECK (检查):
  VERIFY != VALIDATE != PREVIEW != COMMIT

Remember (核心准则):
  未检索到 != 为假 (missing != false)
  检索评分 != 置信度 (search score != confidence)
  置信度 != 信任度 (confidence != trust)
  置信度 != 记忆强度 (confidence != memory strength)
  名称 != 身份标识 (name != identity)
  调用主体 != 语义行动主体 (Principal != semantic actor)
  认知内容 != 治理权限 (cognitive content != authority)
  超时 != 事务已中止 (timeout != abort)
```

---
# 附录 A. KQL 语法草图 (KQL Grammar Sketch)

非规范性 EBNF 风格语法统合草图：

```text
query :=
    FIND "(" projection_list ")"
    WHERE "{" where_clause* "}"
    as_of_clause?
    for_time_clause?
    epistemic_clause?
    order_clause?
    limit_clause?
    cursor_clause?

where_clause :=
      concept_pattern
    | proposition_pattern
    | assertion_pattern
    | evidence_pattern
    | activity_pattern
    | structural_pattern
    | belief_pattern
    | belief_slot_pattern
    | search_pattern
    | filter_clause
    | not_clause
    | optional_clause
    | union_clause

concept_pattern :=
    variable ("CONCEPT")? object_pattern

proposition_pattern :=
    variable? ("PROPOSITION")? proposition_tuple

proposition_tuple :=
      "(" term "," predicate_term "," term ")"
    | "(" "id" ":" scalar ")"

assertion_pattern :=
    variable "ASSERTION" object_pattern

evidence_pattern :=
    variable "EVIDENCE" object_pattern

activity_pattern :=
    variable "ACTIVITY" object_pattern

structural_pattern :=
    variable? "STRUCTURAL"
    "(" term "," structural_field "," term ")"

belief_pattern :=
      variable "BELIEF" "(" variable ")"
        (* 内部变量必须绑定到某个命题 *)
    | variable "BELIEF" "(" "id" ":" scalar ")"
        (* 与 proposition_tuple 相同的 id 形式 *)
    | variable "BELIEF"
      "(" term "," predicate_term "," term ")"
        (* 仅限确切谓词——不接受原始路径 *)

belief_slot_pattern :=
    variable "BELIEF" "SLOT"
    "(" term "," predicate_term ")"

search_pattern :=
    variable "SEARCH" search_kind value
    ("WITH TYPE" value)? ("WITH PREDICATE" value)?
    ("MODE" value)? ("THRESHOLD" value)?
    limit_clause
        (* 必需的 LIMIT 约束候选集边界；严禁出现在 NOT 内部 (§43.8) *)

as_of_clause :=
    "AS OF SEQ" value

for_time_clause :=
    "FOR TIME" value

epistemic_clause :=
    "WITH EPISTEMIC" object_literal

predicate_term :=
    predicate_atom path_quantifier?
    ("|" predicate_atom path_quantifier?)*
        (* 原始谓词路径仅在 proposition_tuple 内合法；
           BELIEF / BELIEF SLOT 只接受裸 predicate_atom *)

predicate_atom :=
    string | parameter | variable

path_quantifier :=
    "{" integer ("," integer?)? "}"
```

形式化的解析器语法随本规范一同发布，见 [`grammar/KIP-2.0-KQL.ebnf`](./grammar/KIP-2.0-KQL.ebnf)、[`grammar/KIP-2.0-KML.ebnf`](./grammar/KIP-2.0-KML.ebnf) 与 [`grammar/KIP-2.0-META.ebnf`](./grammar/KIP-2.0-META.ebnf)。当本附录中的草图不如对应 EBNF 完整时，语法以 EBNF 为准。本附录中被引用但未展开的产生式（`structural_field`、`order_clause`、`limit_clause`、`cursor_clause`、`scalar`、`value` 等）在 [`grammar/KIP-2.0-KQL.ebnf`](./grammar/KIP-2.0-KQL.ebnf) 中定义。

---

# 附录 B. KML 语法草图 (KML Grammar Sketch)

非规范性语法草图：

```text
kml_statement :=
      mutate_statement
    | create_concept
    | upsert_concept
    | ensure_proposition
    | assert_statement
    | create_evidence
    | create_assertion
    | create_activity
    | update_statement
    | transition_statement
    | set_retention
    | purge_statement
    | purge_payload_statement
    | merge_concept
    | define_statement

mutate_statement :=
    "MUTATE" "{"
      mutation_clause*
    "}"
    (* mutation_clause：除 mutate_statement 与 define_statement 之外的任意 kml_statement *)

ensure_proposition :=
    "ENSURE PROPOSITION" handle?
    "(" term "," predicate_term "," term ")"
    expect_version_clause*
    (* EXPECT VERSION 0 为仅创建形式，§35.2 *)

assert_statement :=
    "ASSERT" handle?
    "(" term "," predicate_term "," term ")"
    assignment_object
    ("SUPERSEDING" target)?
    (* 规范性语法糖，§55.1 *)

update_statement :=
    "UPDATE" target
    update_action+
    ("WHERE" "{" where_clause* "}")?
    limit_clause?
    expect_version_clause*
    (* ?variable 目标由 WHERE 绑定；直接引用目标可省略 WHERE *)

transition_statement :=
    "TRANSITION" target
    "TO" value
    ("BY" target)?
    set_fields_clause?
    set_structural_clause?
    ("WHERE" "{" where_clause* "}")?
    limit_clause?
    expect_version_clause*
    (* 带引号的状态指明迁移，§52.5；BY 仅用于
       superseded / corrected；SET 子句仅用于 Activity 状态 *)

set_retention :=
    "SET RETENTION" target
    assignment_object
    ("WHERE" "{" where_clause* "}")?
    limit_clause?
    expect_version_clause*

purge_statement :=
    "PURGE" target
    ("WHERE" "{" where_clause* "}")?
    limit_clause?
    expect_version_clause*
    ("REFERENCE POLICY" value)?
    "CONFIRM" "\"PURGE\""

purge_payload_statement :=
    "PURGE PAYLOAD" target
    ("WHERE" "{" where_clause* "}")?
    limit_clause?
    expect_version_clause*
    "CONFIRM" "\"PURGE\""
        (* 仅限证据字节；元素本身存活，因此没有 REFERENCE POLICY 子句 *)

merge_concept :=
    "MERGE CONCEPT" target
    "INTO" target
    ("WHERE" "{" where_clause* "}")?
    expect_version_clause*
        (* 无 limit_clause：源与目标都已直接指名 *)

define_statement :=
    "DEFINE" ("PREDICATE" | "CONCEPT TYPE") symbol object_literal
        (* 仅限独立执行：单独提交 (§20.16) *)
```

规范性语法**必须**在 MUTATE 块内完整保留声明式本地句柄语义与前向引用支持。

---

# 附录 C. META 语法草图 (META Grammar Sketch)

非规范性语法草图：

```text
meta_statement :=
      describe_statement
    | list_statement
    | search_statement
    | verify_statement
    | validate_statement
    | preview_statement
    | history_statement
    | changes_statement
    | export_capsule_statement

describe_target :=
      PRIMER
    | PROTOCOL
    | CAPABILITIES
    | SPACE
    | SCHEMA_ENVIRONMENT
    | PACKAGE
    | TYPE
    | PREDICATE
    | FACET
    | STRUCTURAL_FIELD
    | COMPATIBILITY
    | ERROR
    | TRANSACTION
    | SNAPSHOT
        (* DESCRIBE SNAPSHOT [AS OF SEQ :s | AT TIME :t]，见 §68 *)
    | EPISTEMIC_POLICY
    | TRUST
    | ACCESS
    | CAPSULE

list_target :=
      SPACES
    | SCHEMA_PACKAGES
    | TYPES
    | PREDICATES
    | FACETS
    | STRUCTURAL_FIELDS
    | EPISTEMIC_POLICIES
    | DEPENDENTS
        (* LIST DEPENDENTS :id [DEPTH :n] [LIMIT :n] [CURSOR :c]，见 §63.5 *)
```

---

# 附录 D. 运行时请求外壳 Schema 草图 (Runtime Envelope Schema Sketch)

说明性全表面 JSON 结构（根据 `kip-request.schema.json` 校验；缺省的可选字段完全省略 —— 不使用显式 `null` 表示可选性）：

```json
{
  "kip": "2.0",

  "request_id": "req-42",

  "space": {
    "id": "space-id"
  },

  "compatibility_profile": "kip-1-compat",

  "execution": {
    "mode": "atomic",
    "isolation": "serializable",
    "idempotency_key": "formation:42"
  },

  "read": {
    "snapshot_token": "opaque-snapshot-token"
  },

  "ingest": {
    "evidence": [
      {
        "key": "msg",
        "evidence_class": "user_statement",
        "payload": "I prefer dark mode.",
        "media_type": "text/plain",
        "observed_at": "2026-08-14T01:00:00.000Z",
        "source_actor": {"id": "concept-alice"},
        "client_key": "message:msg-123"
      }
    ]
  },

  "preconditions": {
    "space_seq": 1500,
    "schema_environment_version": 17
  },

  "operations": [
    {
      "op_id": "op-1",
      "language": "KQL",
      "command": "...",
      "parameters": {},
      "options": {}
    }
  ],

  "parameters": {},

  "context": {
    "purpose": "answer_user",
    "risk": "low",
    "locale": "en-US",
    "client": "anda-brain/2.0"
  },

  "requires": {},

  "options": {
    "dry_run": false,
    "deadline_ms": 10000
  },

  "extensions": {}
}
```

---

# 附录 E. 运行时响应外壳 Schema 草图 (Response Schema Sketch)

说明性已提交写入响应（根据 `kip-response.schema.json` 校验）：

```json
{
  "kip": "2.0",
  "request_id": "req-42",
  "status": "succeeded",

  "execution": {
    "mode": "atomic"
  },

  "results": [
    {
      "op_id": "op-1",
      "status": "succeeded",
      "result": {},
      "context": {},
      "warnings": []
    }
  ],

  "context": {
    "space_id": "space-1"
  },

  "snapshot": {
    "space_id": "space-1",
    "snapshot_seq": 1500
  },

  "receipt": {
    "status": "committed",
    "tx_id": "tx-900",
    "space_id": "space-1",
    "snapshot_seq": 1500,
    "space_seq": 1501,
    "committed_at": "2026-08-14T03:00:00.000Z"
  },

  "warnings": []
}
```

只读响应携带 `"receipt": null`（且在无快照上下文适用时**可以**携带 `"snapshot": null`）。顶层的 `error` 对象仅在失败 / 结果未知的响应中出现；在其他情况下直接省略，绝不返回 `null`。

---

# 附录 F. 认知形成示例 (Cognitive Formation Examples)

示例假定 Schema 环境中已激活认知记忆 Profile（定义了 `prefers` 与 `caused_by`）以及定义了 `timezone` 的领域模式包。

## F.1 用户陈述 (User statement)

用户说：

```text
"I prefer dark mode."
```

推荐的变更操作：

```prolog
MUTATE {
  CREATE EVIDENCE ?message {
    CLIENT KEY :message_key

    SET FIELDS {
      evidence_class: "user_statement",
      payload: :payload,
      observed_at: :time
    }

    SET STRUCTURAL {
      ("source", :alice)
    }
  }

  ENSURE PROPOSITION ?p (
    :alice,
    "prefers",
    :dark_mode
  )

  CREATE ASSERTION ?a {
    CLIENT KEY :assertion_key

    SET FIELDS {
      proposition: ?p,
      asserted_by: :alice,
      stance: "support",
      mode: "stated",
      confidence: 1.0,
      asserted_at: :time
    }

    SET STRUCTURAL {
      ("evidence", ?message) {role: "support"}
    }
  }
}
```

通过运行时摄入上下文 (§71.1) 直接从传输外壳铸造 `:msg` 时，等价的语法糖形式 (§55.1) 为：

```prolog
ASSERT (:alice, "prefers", :dark_mode) {
  by: :alice,
  mode: "stated",
  confidence: 1.0,
  evidence: :msg
}
```

---

## F.2 纠错与世界变迁的区分 (Correction versus change)

两种情况表面相似，但在协议中写入方式截然不同（§14.2）。

**更正 —— 原先的主张是错误的。** Alice 当初说的是 `+08:00`，但她实际意思是 `+07:00`。早先的主张从来就没有正确过：建立新证据，断言新值，并废弃替代（supersede）旧断言：

其中 `:time` 为更正的声明时间，`:corrected_valid_time` 按 §14.2 保留原有效区间；原起点缺失时，显式写为 `{latest: <原 asserted_at>}`。

```prolog
MUTATE {
  CREATE EVIDENCE ?e {
    CLIENT KEY :evidence_key

    SET FIELDS {
      evidence_class: "user_statement",
      payload: :payload,
      observed_at: :time
    }

    SET STRUCTURAL {
      ("source", :alice)
    }
  }

  ENSURE PROPOSITION ?p_new (
    :alice,
    "timezone",
    "+07:00"
  )

  CREATE ASSERTION ?a_new {
    CLIENT KEY :assertion_key

    SET FIELDS {
      proposition: ?p_new,
      asserted_by: :alice,
      stance: "support",
      mode: "stated",
      confidence: 1.0,
      asserted_at: :time,
      valid_time: :corrected_valid_time
    }

    SET STRUCTURAL {
      ("evidence", ?e) {role: "support"}
    }
  }

  TRANSITION :a_old TO "superseded" BY ?a_new

  CREATE ACTIVITY ?revision {
    SET FIELDS {
      activity_class: "belief_revision",
      status: "completed"
    }

    SET STRUCTURAL {
      ("inputs", :a_old)
      ("inputs", ?e)
      ("outputs", ?a_new)
    }
  }
}
```

**变迁 —— 现实世界发生了改变。** Alice 之前居住在 `+08:00`，但在 `:moved_at` 搬迁到了 `+01:00`。她早先的主张在其所处时期是完全真实的，因此既不需要废弃替代任何内容，也不需要重新断言任何内容。由一条断言记录自变更时起的新值；时间继承 (§25.4) 在 `:moved_at` 处终结早先的开放式主张，两者均保持 `active` 状态，且在 `:moved_at` 之前的 `FOR TIME` 查询依然返回 `+08:00`（附录 G.4）：

```prolog
ASSERT (:alice, "timezone", "+01:00") {
  by: :alice,
  mode: "stated",
  valid: {from: :moved_at},
  evidence: :msg
}
```

当搬迁的具体日期未知时，宿主切忌凭空臆造。对于现在时态的陈述（“我现在处于 +01:00 时区”），写入时完全不带 `from`：缺失起始时间本身即意味着该值成立的起点不晚于陈述提出的时间 (§25.2)，时间继承将变更发生的时间置于 Alice 的两次陈述之间，而位于该时间窗口内的 `FOR TIME` 查询返回 `uncertain`，这如实反映了 Brain 的实际所知。写入操作必须携带的是陈述提出的时间 `at`，因为这是其起始键 (§13.2, §25.4)：

```prolog
ASSERT (:alice, "timezone", "+01:00") {
  by: :alice,
  mode: "stated",
  at: :stated_at,
  evidence: :msg
}
```

若宿主掌握更具体的信息，则可写入时间界限——例如“今年春天的某个时候”写作 `valid: {from: {earliest: :spring_start, latest: :stated_at}}`。

**终止 —— 数值终止且无后继者。** Alice 在 `:left_at` 离开了 Acme，且未提及新的雇主。同一行动主体自该时间起针对同一命题发表相反立场的断言；时间继承在其终止处结束她此前的开放式支持：

```prolog
ASSERT (:alice, "works_for", :acme) {
  by: :alice,
  mode: "stated",
  stance: "reject",
  valid: {from: :left_at},
  evidence: :msg
}
```

纠错、变迁与终止属于三种截然不同的历史演进 (§14.2)：仅有纠错才会使用废弃替代，而变迁与终止绝不会将任何人记录为犯错。当 Formation 无法区分是更正还是变迁时，它将新值记录为变迁并披露该歧义性；绝不能凭猜测使用废弃替代。

---

## F.3 存在冲突的第三方声明 (Conflicting third-party claims)

Alice 支持命题 `P`；Bob 反对命题 `P`。

正确做法：

```text
保留两条断言记录 (keep both Assertions)
执行认知投影 (run Epistemic Projection)
得出状态可能为存在争议 (possibly status = contested)
```

错误做法：

```text
让 Bob 废弃替代 Alice (Bob supersedes Alice)
直接删除 Alice 的断言 (delete Alice's Assertion)
```

---

## F.4 经验形成 (Experience formation)

Profile **可以**在单次 MUTATE / 事务内原子创建：

```text
Experience (经验)
ExperienceSteps (经验步骤)
MnemonicState (记忆状态)
Formation Activity (形成活动)
source Evidence (源证据)
```

不强制要求存储私有思维链。

---

## F.5 技能编译 (Skill compilation)

推荐的概念流程：

```text
成功经验 (successful Experience)
+
失败经验 (failed Experience)
    ↓
程序巩固活动 (procedural_consolidation Activity)
    ↓
提议技能 (proposed Skill)，携带其任务族 (task family)
```

编译生成的技能不会自动获得可执行权限，亦不会直接获得生命周期地位：晋升是对已评定结果证据的裁决（F.6），绝非编译过程的一部分。

---

## F.6 结果评定与生命周期裁决 (Outcome grading and a lifecycle verdict)

```text
决策 (action_gate 活动: DecisionRecord 与 inputs 指明所应用的修订版本)
    ↓
action_attempt 活动 (AttemptRecord 在分派前固定尝试、修订版本与试用)
    ↓
外部行动 / 试用运行
    ↓
仪器化组件（绝不是行动模型自身）
    ↓
结果证据 Outcome Evidence {OutcomeRecord: attempt_ref, task_family, outcome_status, metric, window, ...}
    + outcome_observation 活动 {inputs: 尝试与决策, outputs: 结果证据}
    ↓
确定性裁决代码对照不可变的 TrialRecord 基线聚合独立的尝试
    ↓
lifecycle_verdict 活动 + 一条受保护的 UPDATE
```

仪器通过摄入上下文（§71.1）写入并在其 `facets` 中携带 `OutcomeRecord` 切面的观测记录，以及使其具备打分归因能力的链接：

```prolog
CREATE ACTIVITY ?obs {
  SET FIELDS {
    activity_class: "outcome_observation",
    status: "completed"
  }
  SET STRUCTURAL {
    ("inputs", :attempt)
    ("inputs", :decision)
    ("outputs", :outcome)
    ("associated_actors", :verifier)
  }
}
```

裁决事务及其校验所依据的规则详见 [Validated Learning 伴随文档](./brain/KIP-2.0-Validated-Learning_CN.md) §6。任何未链接的结果绝不会自动成为基线，仅凭规则名称无法构成可回放的裁决。

---

# 附录 G. 读取与信念查询示例 (Read/Belief Examples)

## G.1 原始声明历史查询 (Raw claim history)

```prolog
FIND(
  ?value,
  ?a.stance,
  ?a.confidence,
  ?a.asserted_at,
  ?a.lifecycle.status
)
WHERE {
  ?p (
    :alice,
    "timezone",
    ?value
  )

  ?a ASSERTION {
    proposition: ?p
  }
}
ORDER BY ?a.asserted_at DESC
```

---

## G.2 当前被接受的槽位查询 (Current accepted slot)

```prolog
FIND(?slot)
WHERE {
  ?slot BELIEF SLOT (
    :alice,
    "timezone"
  )
}
FOR TIME :now
WITH EPISTEMIC {
  purpose: "answer_user",
  explanation: "summary"
}
```

---

## G.3 当时的历史信念查询 (Historical belief then)

```prolog
FIND(?slot)
WHERE {
  ?slot BELIEF SLOT (
    :project,
    "status"
  )
}
AS OF SEQ :then_seq
FOR TIME :then_world_time
WITH EPISTEMIC {
  purpose: "historical_audit",
  explanation: "ledger"
}
```

---

## G.4 当前对当时事实的信念查询 (Current belief about then)

```prolog
FIND(?slot)
WHERE {
  ?slot BELIEF SLOT (
    :project,
    "status"
  )
}
FOR TIME :then_world_time
WITH EPISTEMIC {
  purpose: "historical_research",
  explanation: "ledger"
}
```

这两条查询在逻辑上**可以**合理地产生完全不同的结果。

---

# 附录 H. META 工作流示例 (META Workflow Examples)

## H.1 智能体启动流程 (Agent startup)

```text
DESCRIBE PRIMER
DESCRIBE CAPABILITIES
按需执行 DESCRIBE TYPE/PREDICATE
按需执行 SEARCH
执行 KQL/BELIEF
```

---

## H.2 胶囊接收工作流 (Capsule acceptance workflow)

```text
DESCRIBE CAPSULE (自省胶囊)
VERIFY CAPSULE (验证完整性)
VALIDATE CAPSULE (校验合法性)
PREVIEW IMPORT CAPSULE (预览导入效果)
```

真正的导入操作是独立的、受保护的状态变更事务。

---

## H.3 写入响应丢失恢复流程 (Lost write response)

```text
网络响应丢失 (network response lost)
    ↓
DESCRIBE TRANSACTION BY IDEMPOTENCY KEY (根据幂等键查询事务)
    ↓
已提交？(committed?)
    使用原始返回的收据 (use original Receipt)
状态未知？(unknown?)
    使用相同的逻辑请求与幂等键安全重试 (retry same logical request/key)
```

---

# 附录 I. 兼容性对照总结 (Compatibility Summary)

完整内容收录于伴随规范 [KIP-2.0-Optional-Profiles-and-Migration_CN.md](./KIP-2.0-Optional-Profiles-and-Migration_CN.md) 附录 I，紧随 §103 之后。

---

# 附录 J. 协议最终总结 (Final Protocol Summary)

KIP 2.0 协议体系可高度概括为：

```text
Core (核心层)
    存在哪些认知对象？

Schema (模式层)
    这些认知对象代表什么含义？

Epistemic Projection (认知投影)
    大脑应当相信什么？

Governance (治理层)
    谁可以影响或观测认知状态？

Transactions (事务层)
    认知状态如何原子化跃迁？

Capsule (胶囊层)
    认知如何在不同大脑之间迁移？

KQL (认知查询语言)
    如何读取认知状态？

KML (认知变更语言)
    如何修改认知状态？

META (元语言)
    认知中枢如何描述自身？

Protocol Runtime (协议运行时)
    如何在真实网络传输层上安全执行上述语义？
```

KIP 2.0 最核心的不变式为：

```text
Meaning (含义) ≠ Belief (信念) ≠ Authority (权限)

Proposition (命题) ≠ Assertion (断言)

Confidence (置信度) ≠ Trust (信任度) ≠ Memory Strength (记忆强度)

Search Relevance (检索相关性) ≠ Epistemic Support (认知支持)

No Match (未匹配) ≠ False (为假)

Correction (纠错) ≠ Rewrite History (重写历史)

Merge (合并) ≠ Rewrite History (重写历史)

Capsule (胶囊) ≠ Authority (权限)

Batch (批处理) ≠ Transaction (事务)

Timeout (超时) ≠ Abort (中止)

Progress (流式进度) ≠ Commit (提交)

Request (请求) ≠ Transaction (事务)

Principal (调用主体) ≠ Semantic Actor (语义行动主体)
```

本协议的终极指导原则是：

> **KIP 2.0 是面向持久化认知的协议：新信息的到来可以改变大脑下一步的行动，而绝不要求大脑去篡改或伪造过去发生的事实。**
