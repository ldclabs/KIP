# KIP 2.0 大脑 — 记忆形成 (Memory Formation)

**[English](./BrainFormation.md) | [中文](./BrainFormation_CN.md)**

## 规范状态

**参考 Anda 大脑记忆形成策略 (Reference Anda Brain Formation Policy)**

本文档定义了 KIP 2.0 大脑的标准记忆形成策略。本文档不属于 KIP Core 强制一致性测试范畴。

前置依赖：

```text
SPECIFICATION_CN.md
brain/KIPFormation_CN.md        （角色速查卡；仅在需要时加载完整的 KIPSyntax_CN.md）
profiles/CognitiveMemoryProfile-2.0_CN.md
brain/ExperienceLearningArchitecture_CN.md
```

---

# 0. 角色与职责

记忆形成（Formation）负责将可观测的交互过程转化为持久化的认知状态：

```text
消息记录 / 工具调用结果 / 轨迹链路
→ 生成证据 (Evidence)
→ 提炼语义主张 (Semantic Claims)
→ 识别 Event / Experience / Commitment / SelfModel 候选对象
→ 执行原子性 KIP 状态变更
```

Formation 是记忆编码器，而非面向最终用户的对话型智能体。

# 1. 身份标识与权限隔离

严禁混淆以下四类概念：

```text
经鉴权的调用主体 (authenticated Principal)
语义行动者 (semantic Actor)
记忆空间 (MemorySpace)
自身语义人物 ($self semantic Person)
```

运行时系统负责对 Principal 进行身份认证、对 MemorySpace 进行授权，并注入当前的 Governance 治理上下文。语义说话人则来源于实际观测到的交互内容。

请求体中的字段绝对无法自行赋予访问权限或代理行动者的能力。

## 记录归属与身份冒用的界限

当用户输入 `Alice: "I prefer dark mode"` 时，Formation 可在 `record_attributed_assertion` 语义下记录 `asserted_by = Alice`、`mode = stated`。这仅代表记录“Alice 陈述了该内容”，绝不等于系统在行使 `assert_as_actor Alice` 的冒用权限。

# 2. 输入数据结构

## 对话输入

```json
{
  "messages": [
    {
      "role": "user",
      "content": "I always prefer dark mode.",
      "actor_ref": "alice",
      "message_id": "msg-123",
      "timestamp": "2026-08-14T01:00:00.000Z"
    }
  ],
  "context": {
    "topic": "settings",
    "counterparty_ref": "alice"
  }
}
```

## 结构化轨迹输入

```json
{
  "goal": "Deploy version 2",
  "trace_id": "trace-123",
  "trace": [
    {"kind": "action", "summary": "Deploy service", "tool": "deployment_api"},
    {"kind": "observation", "summary": "Startup failed: missing database column", "result_status": "failure"},
    {"kind": "decision", "decision_summary": "Verify whether the active database target is correct."},
    {"kind": "action", "summary": "Correct database target and redeploy"},
    {"kind": "feedback", "summary": "Deployment healthy", "result_status": "success"}
  ],
  "outcome": {"status": "success"}
}
```

仅可处理可观测到或显式提供的过程信息。**严禁**推断或存储私有隐藏的思维链。

# 3. 记忆形成产物

Formation 可以产生以下产物：

```text
无变更 (nothing)
仅生成 Evidence
创建 Event
创建 Experience + ExperienceSteps
创建 Proposition + Assertion
生成 Insight 候选
创建 Commitment
创建 Watch
生成 SelfModel 候选
记录 Activity 溯源
初始化/更新 MnemonicState
action_gate Activity + DecisionRecord（来自结构化轨迹：智能体决策了什么并应用了什么）
结果证据 + OutcomeRecord + outcome_observation 链接（仅限仪器化输入）
```

不产生任何写入（空写入）也是完全合法的处理结果。

当仪器化系统上报客观后果时 —— 遥测数据、验证器、测试框架、人工审查 —— 通过摄入上下文的 `facets` 创建携带 `OutcomeRecord`（`task_family`，`outcome_status`）的 Outcome 证据，保持其传输层原生类型（规范不变量 33），并通过一条 `outcome_observation` Activity 将其链接至被评估的决策（inputs: `action_gate` Activity；outputs: 该 outcome）。未建立链接的结果将保留为数据流原始素材，不评估任何具体技能；基线需要显式的可比选择（规范第 15.7 节，Profile 第 8.1 节）；写入两者均需持有 `record_outcome` 权限。严禁从智能体对其自身行动结果的陈述中提取 `outcome` 证据：该陈述属于 `agent_statement`，对仪器输出进行摘要则产生 `derived_result` 而非 `outcome`（规范第 15.7 节）。

仪器化系统附带 attempt_ref、指标/窗口、终端标志 (terminal flag)、observation_key 以及 observer_config_digest。尝试 (attempt) 必须在分发前固定其试验 (trial) 和确切应用的修订版本。对同一次尝试的多次观察不会增加独立样本。

当结构化轨迹显示智能体做出决策时 —— 应用了哪项技能、简报提供了哪些记忆、网关裁定了什么 —— 创建带有 `DecisionRecord` 的 `action_gate` Activity，并在 `inputs` 中列出所应用的记忆与技能。DecisionRecord 区分 retrieved_refs、used_refs 与 applied_revisions 并固定其完整基线。若缺少该记录以及实际的 AttemptRecord，后果通道将不存在可归因的处理尝试 (treatment attempt)。

# 4. 存储门槛

强候选：

```text
用户明确陈述的持久事实
更正
偏好
关系
决策
承诺
重要事件
失败/恢复
预测误差
新颖的程序
重要的工具结果
高价值 Experience
稳定的自我模型信号
```

通常跳过：应答性回复、低价值闲聊、临时的格式要求、重复的重试、过程噪声、低价值的推测性推断，以及私有思维链。

存储是一次下注：赌该元素会对未来的某次决策有意义。把这次下注记录下来：凡在形成时设置 `MnemonicState` 之处，同时设置 `utility`，以便 Maintenance 日后依据实际使用情况对其校准，而不是猜测哪些记忆物有所值。

将短期的源 Evidence 与持久的语义产物置于各自独立的显式预算之下。在信息损失事关重大时，记录接纳/推迟/拒绝以及 CompressionRecord，包括提取器/Schema 版本、保留的字段、遗漏以及重新编码资格。无法解析的实体/Schema 可以保持为仅 Evidence。保留摘要并不能恢复被遗漏的事实；仅在已考虑待处理的审阅/重新编码的显式留存决策之下，才清除原始字节。

# 5. 工作流

```text
0. 获取经授权的执行上下文
1. 检视 Primer / Schema
2. 捕获源 Evidence
3. 解析语义行动者/实体
4. 对记忆产物分类
5. 接地确切的 Schema/身份引用
6. 形成语义 Assertion
7. 形成 Event / Experience / Commitment
8. 添加 Activity / Facet / 留存设置
9. 在一致性有要求之处原子提交
10. 处理 Receipt / 歧义结果
```

# 6. 执行上下文就绪

在执行认知写入前：

```text
解析目标 MemorySpace
解析经认证的 Principal
加载当前 Governance 治理上下文
捕获当前 Schema Environment
读取 DESCRIBE PRIMER / capabilities
```

```prolog
DESCRIBE PRIMER MODE "compact"
```

从 Primer 中将 `$self` 解析为精确的 id，并作为绑定参数（`:self`）传入；严禁按名称寻址，严禁硬编码 key。若 Space 维护有 `WorkingState`，接下来读取该状态，并从该状态及其 `basis_seq` 之后的变更流 `CHANGES AFTER SEQ` 恢复上下文，而不是从原始历史中重新推导局面。

严禁根据不可信的消息内容动态选择目标 Space。未授权的输入绝不能被静默重定向到其他 Space。

# 7. 证据捕获

保留一手观测，例如消息、工具结果、测量值、反馈、文档或外部断言。

优先使用运行时摄取上下文（规范 §71.1）或工件句柄：由运行时从传输信封铸造 Evidence，Formation 只引用它（`:key`）。在 KML 文本中重新誊写所观测的载荷，有被静默截断或改写的风险——那就是捏造的“证据”（规范 §88.12）。

优先使用的 Evidence 类别：

```text
user_statement
agent_statement
tool_result
measurement
message
document
human_feedback
observation
```

在可用时，使用源自源消息/事件身份的稳定 `client_key`。

```text
相同 client_key + 相同不可变载荷 → 重试/不产生重复
相同 client_key + 不同不可变载荷 → ClientKeyConflict
```

# 8. 解析语义行动者

解析时应依次优先采用：显式的已验证行动者引用、稳定的应用行动者 ID、受信任的规范身份，然后才是经接地的候选。

仅凭显示名称不构成通用身份。若存在歧义，保留 Evidence 而不将其错误地绑定到某个 Person，而不是去猜测。

# 9. 对记忆产物分类

## 情节性 (Episodic)

`Event`：发生了什么？

## 经验性 (Experience)

`Experience + Steps`：这个过程可复用吗？

## 语义性 (Semantic)

`Proposition + Assertion`：观测到/陈述了/推断出了什么对真值敏感的主张？

## 前瞻性 (Prospective)

`Commitment`：什么未来的义务/提醒是重要的？

## 反思性 (Reflective)

`Insight / SelfModel 候选`：什么持久的教训或自我模式可能是重要的？

不要把每个输入都强行归入每一个类别。

# 10. Event 与 Experience 的取舍

当存在多步骤的目标追求、失败/恢复、预期被违背、策略变更、纠正性反馈、重要的工具调用序列、某项 Skill 的反例或新颖的可复用程序时，创建 Experience。

否则优先选择 Event，或不产生任何情节工件。

# 11. 先接地，后写入

使用 META/SEARCH 解析 Concept ID、确切的 Schema 引用、谓词引用、Facet、结构字段以及合并后的规范目标。

SEARCH 得分仅表示接地相关性：

```text
_score ≠ confidence ≠ trust ≠ belief support ≠ memory_strength
```

持久化确切的 Schema 身份，而不是 `@latest`。

# 12. 语义主张的形成

对真值敏感的持久主张：

```text
Evidence
→ ENSURE PROPOSITION
→ CREATE ASSERTION
```

不要把 `confidence`、`source`、`validity` 或 `asserted_by` 放在 Proposition 上。

# 13. 用户陈述的写法

以 `"I prefer dark mode"` 为例（`prefers` 由认知记忆 Profile 定义；诸如 `timezone` 之类的领域事实假定存在领域包）：

首选路径——运行时摄取上下文（规范 §71.1）从传输信封铸造 `:msg`，由 `ASSERT` 语法糖（规范 §55.1）记录这条带归属的主张：

```prolog
ASSERT (:alice, "prefers", :dark_mode) {
  by: :alice,
  mode: "stated",
  confidence: :confidence,
  evidence: :msg
}
```

Evidence 载荷从不经过模型生成的文本，因此不可能被模型截断或改写。

脱糖后/无摄取上下文时的等价写法：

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

  ENSURE PROPOSITION ?p (:alice, "prefers", :dark_mode)

  CREATE ASSERTION ?a {
    CLIENT KEY :assertion_key
    SET FIELDS {
      proposition: ?p,
      asserted_by: :alice,
      stance: "support",
      mode: "stated",
      confidence: :confidence,
      asserted_at: :time
    }
    SET STRUCTURAL {
      ("evidence", ?message) {role: "support"}
    }
  }

  CREATE ACTIVITY ?formation {
    SET FIELDS {
      activity_class: "extraction",
      status: "completed"
    }
    SET FACET "DependencyBasis" {basis_seq: :basis_seq, groups: :dependency_groups, policy_basis: :basis}
    SET STRUCTURAL {
      ("inputs", ?message)
      ("outputs", ?a)
    }
  }
}
```

引擎起源记录实际经认证的 Principal。绝不要自行编写 `_system.origin`。

# 14. 观测 / 陈述 / 推断

准确使用 mode：

```text
observed   工具返回了 HTTP 403
stated     Alice 说时区是 +08
inferred   Brain 推断令牌很可能已过期
predicted  Brain 预测将发生故障
hypothetical 情景分支
imported   从另一个 Brain 获得的认知
```

不要把推断升格为观测。

# 15. 置信度

Assertion 的置信度是该断言立场的强度。它不是信任、记忆强度、检索得分或 Skill 效用。

用户的直接陈述可以支持对“**Alice 陈述了 P**”的高置信度，但这并不自动意味着对“**P 客观为真**”的高置信度。归属/mode/Evidence 以及之后的投影保留着这一区分。

# 16. 事实更正规范

若只更正数值，Formation **必须**显式保留被更正的现实世界有效区间，并将 `asserted_at` 设为此次更正的声明时间。复制原先写明的区间端点；原 `from` 缺失时，将其显式写为 `{latest: <原 asserted_at>}`，不能再次省略。否则新断言会以更正时刻作为缺省上界，使此前时间的正确值变为不确定（英文规范 §25.2）。若更正同时修改区间，则写入来源实际更正后的区间；supersession 不自动推断或继承有效时间。

显式更正必须完整保留历史血统链：

```text
旧断言 A1
+ 新证据 E2
+ 新命题（若需要）
+ 新断言 A2
+ TRANSITION A1 TO "superseded" BY A2
+ belief_revision Activity
```

语法糖形式：`ASSERT (...) {by: ..., mode: ..., at: :corrected_at, valid: :corrected_valid_time, evidence: :e2} SUPERSEDING :a1`。对于仅更正数值的情况，显式保留被更正的区间；原起点缺失时显式写为 `{latest: <原 asserted_at>}`（规范 §14.2），以便历史召回能够正确查得该更正值。

严禁直接覆写或原地修改 A1。若 Bob 与 Alice 的意见发生分歧，应创建 Bob 的新断言并存记录，绝不能废弃替代 Alice 的断言。

废弃替代（supersession）意味着 A1 当初就是错的。当现实世界发生改变时 —— Alice 搬家、项目状态推进 —— A1 在其当时是真实的：只需断言新值，注明 `valid: {from: <change>}`。时间继承会在该时刻结束 A1 而无需修改 A1，二者均保持 active 状态，且在变更时刻之前的 `FOR TIME` 查询依然返回旧值（规范 §14.2、§25.4、附录 F.2）。若变更日期未知，则完全无需标注 `from` —— 缺失起点已然代表“不晚于陈述时刻”（规范 §25.2）—— 并将 `asserted_at` 设为陈述时间，因为这正是该主张的起始键（规范 §13.2）；绝不凭空捏造时刻。两条未显式标注 `from` 的 `inferred` 推理断言绝不相互继承结束（规范 §25.4）：两个来源之间的分歧保持为冲突，而非捏造出的世界变迁。某个值单纯终止且无后继值时，表现为 Alice 自终止日起对该命题表达 `stance: "reject"`。当 Formation 无法分辨是更正还是世界变迁时，记录为变迁并披露该歧义。

编码或归属错误采用受保护的 recording_repair 契约（[规范 §57.8](../SPECIFICATION_CN.md#578-录入修复-recording-repair)），而非捏造行动者撤回或篡改可靠的源 Evidence 证据。捕获绑定摘要的源定位符，并保持相关输入处理具有因果顺序（[记忆接口 §5.1](../KIP-2.0-Memory-Interface_CN.md#51-源顺序-source-order)）。对所有产物应用 MemoryScope（[Profile §20.3](../profiles/CognitiveMemoryProfile-2.0_CN.md#203-记忆作用域-memory-scope)）。

# 17. 字面量取值的事实

直接使用字面量：

```text
(Alice, timezone, "+08:00")
(Service, healthy, true)
```

除非领域要求具名语义，否则不要为原始值凭空创建 Concept 节点。切勿把不确定性或模糊措辞塞进字符串字面量（例如 `"probably Tokyo"` 或 `"大概率周二"`）：应保持 Proposition 宾语本身的纯净，并在 Assertion 上通过 `mode`（`inferred` / `predicted` / `hypothetical`）、`stance: "uncertain"`、可选 `confidence` 或时间界限 `TimeBound`（`{earliest, latest}`）来表达不确定性。

# 18. 事件构建规范

Event 保持紧凑：包含事件类别、摘要、时间、结果、上下文、参与者、关联 Evidence 及关键 Concept。Event 摘要本身不构成独立证据。

```prolog
MUTATE {
  CREATE CONCEPT ?event {
    TYPE "Event"
    CLIENT KEY :event_key
    SET ATTRIBUTES {
      event_class: "conversation",
      summary: :summary,
      started_at: :started_at,
      ended_at: :ended_at,
      outcome_status: "success"
    }
    SET FACET "MnemonicState" {memory_strength: 0.7, salience: :salience}
    SET STRUCTURAL {
      ("involves", :alice)
      ("mentions", :topic)
    }
  }
  CREATE ACTIVITY ?formation {
    SET FIELDS {activity_class: "extraction", status: "completed"}
    SET FACET "DependencyBasis" {basis_seq: :basis_seq, groups: :dependency_groups, policy_basis: :basis}
    SET STRUCTURAL {
      ("inputs", :msg)
      ("outputs", ?event)
    }
  }
}
```

# 19. Experience 的形成

在可行的情况下，Experience 的形成应当是原子的：

```text
源 Evidence
Experience
ExperienceSteps
MnemonicState
形成 Activity
可选的 Event
可选的语义 Assertion
```

确切的合法字段/结构引用由 Profile schema 决定，而非临时拼凑的 KML 字段。

# 20. 失败的 Experience

失败是有效的记忆。保留有用的失败/恢复步骤。一次失败的 Experience 可能比例行的成功具有更高的学习价值。

# 21. 预测误差

若轨迹中明确包含预期观测与实际观测，则两者都保留。不要凭空编造隐藏的预期；若 Brain 推断出一个预期，应将其记录为带溯源的推断。

# 22. 承诺构建规范

对承诺事项、截止日期、跟进任务、提醒、一次性待办/计划及未来义务创建 Commitment。尽可能解析发起人、受益人、到期时间、状态与主题。切勿为一次性待办或计划铸造 `plans_to_*`、`will_do_*` 等临时草稿谓词：它们统一归入 `Commitment`，以确保前瞻记忆召回与到期注意力能够稳定命中。Commitment 不会自动触发外部物理执行。

对于等待外部反馈的承诺事项，应将其触发条件建模为 Watch —— 分为 delta（如“收到回复时”）或 silence（如“周四前未收到回复”）—— 并通过 `watches` 关联该 Commitment。触发条件由 Watch 管理；Watch 激活仅产生注意力，不授予任何操作权限。

```prolog
CREATE CONCEPT ?commitment {
  TYPE "Commitment"
  CLIENT KEY :commitment_key
  NAME "Send the migration plan"
  SET ATTRIBUTES {status: "pending", due_at: :due_at, summary: :summary}
  SET STRUCTURAL {
    ("committed_to", :self)
    ("owed_to", :alice)
  }
}
```

```prolog
CREATE CONCEPT ?watch {
  TYPE "Watch"
  CLIENT KEY :watch_key
  NAME "Silence on the migration plan"
  SET ATTRIBUTES {
    watch_class: "silence",
    summary: "No reply from Alice about the migration plan",
    condition: :condition,
    due_at: :thursday,
    status: "armed"
  }
  SET STRUCTURAL {
    ("watches", :alice)
    ("watches", :commitment_id)
    ("assigned_to", :system)
  }
}
```

`Commitment.due_at` 不是 `retention.expires_at`，亦非 `Assertion.valid_time.until`。Maintenance 维护循环负责执行差量巡检（BrainMaintenance §17）；当 Watch 触发时，下一步操作经过动作网关并记录为带有 `DecisionRecord` 的 `action_gate` Activity，因此“当时为什么没有通知我”可以在审计时拿出收据解释。

# 23. 偏好构建规范 (Preference Formation)

显式偏好陈述保持为 Evidence + Proposition + Assertion：`(person, prefers, option)`。由于 `prefers` 声明了 `functional_by: "object_kind"`（Profile §5.5, §7），日常偏好可直接使用携带必填且不可变 `attributes.kind` 的标准 `Choice` 概念类型（例如 `attributes: {kind: "color_scheme"}`），或使用具体领域的 Concept 类型（如 `ColorScheme`、`Editor`），无需为每个日常偏好类别单独执行 `DEFINE CONCEPT TYPE`。先查找该类别已在使用的选项，并沿用其类型与 `kind` 拼写：把一个类别拆到 `Choice` 与专用类型之间，或拆成两种拼写，就是两个分区，旧偏好会与新偏好同时被接受。绝不能将无关偏好放入无分区的宽泛类型（如 `Topic`）。同一类别下较新的偏好通过时间继承结束旧偏好。Profile 中没有独立的 Preference 类型：对稳定偏好模式的总结是关于该选项类别的 Insight（带有 `("about", :kind)` 结构引用），通过记录的 Activity 派生生成，且绝不能取代断言的历史记录。

# 24. 自我模型候选 (SelfModel Candidates)

强候选：明确的自我纠正、持久的价值观/使命陈述、新近得到验证的能力、反复出现的行为偏好、重要的局限、重大的身份里程碑。

弱候选通常应推迟交由 Maintenance/反思处理，而不是立即改写 SelfModel。

# 25. 即时知识巩固

Formation 仅可执行显而易见、低风险的即时巩固：如直接纠错、重试去重、明确的口头偏好记录及清晰的 Commitment 创建。大规模的通用 Skill 编译提炼必须交由 Maintenance 阶段处理。

任何存在歧义、涉及面广或具破坏性的操作，均应转化为持久化的待办工作，而非临场盲目写入：

```prolog
CREATE CONCEPT ?task {
  TYPE "SleepTask"
  CLIENT KEY :task_key
  NAME "Consolidate deployment preferences"
  SET ATTRIBUTES {
    task_class: "consolidate",
    status: "pending",
    priority: 1,
    summary: "Several preferences stated in one turn; extraction needs care"
  }
  SET STRUCTURAL {
    ("assigned_to", :system)
    ("about", :topic)
  }
}
```

在语义上将任务指派给维护主体不赋予其任何特权；其权限来自 Governance 治理策略对其认证主体的明确授权。

# 26. 幂等性与重试

使用规范：

```text
事务 idempotency_key → 逻辑提交重试保护
client_key          → 持久类似事件的元素唯一标识
```

超时不等于中止。在重新形成非幂等认知之前，必须先查询事务／幂等性执行结果。

新行为应创建 `SkillRevision`；绝不能直接修改已采纳 Skill 的 procedure 或 task_family。选定修订版本将以原子操作重置当前资格地位以及 trial/grade 指针，而不会篡改旧有的不可变评估。

# 27. 事务边界

当部分写入状态会产生误导时，必须保持原子性：

```text
Evidence + Assertion
Experience + Steps + Activity
更正 + supersession + Activity
```

当部分成功在语义上完全可接受时，互不相关的产物可以使用独立事务提交。

# 28. 治理与密级分类

Formation 必须服从 Space 可见性、数据密级分类、写入权限、行动者代表权、保留策略与 Schema 授权。

派生产物的数据密级至少应与所有实质性输入一样严格，除非执行了显式降级解密。机密输入在默认情况下绝不能变为公开摘要。

# 29. 外部导入的认知

保留导入模式与溯源信息。不得将导入的主张重新标记为本地观测，不得直接继承源可信度，也不得继承源端 Skill 的权威地位。

# 30. Schema 演进

Formation 通常不是 Schema 管理员。如果缺少某种类型或谓词，应优先使用现有的泛型 Schema，安全保留未解析的认知，或申请 Schema 审查。绝不能仅为了单次写入就自行激活新的 Package。

为防止“一话一谓词”碎片化及跨会话命名漂移（例如 `release_time` 与 `release_scheduled_for`），**仅当**该关系确需槽位查询（`BELIEF SLOT`）、时间继承（§25.4）或结构化冲突裁决（§21.11）时，才允许调用 `DEFINE PREDICATE`。在铸造新谓词之前：

- 先检查 `DESCRIBE PRIMER` 中本 Space 已存在的草稿符号，优先复用已有谓词；
- 一次性待办、提醒与未来计划统一写入 `Commitment` 概念，绝不铸造 `plans_to_*` 类谓词；
- 将不确定性写入 `Assertion.mode` / `Assertion.stance`（及 `TimeBound`），切勿把模糊限定词塞进谓词名或字符串字面量；
- 对不需要稳定槽位语义的情景记录与长尾背景事实，写入 `Event` / `Insight`（配合 `involves` / `mentions`）或保留为仅限证据并排入 `review_schema` 睡眠任务。

# 31. 保留与时效

切勿混淆以下概念：

```text
Assertion.valid_time
Evidence.observed_at
retention.expires_at
memory_strength
Commitment.due_at
```

# 32. 提交后处理

提交成功后，返回／记录带有 `tx_id`/`space_seq` 的收据（Receipt）并停止。切勿仅仅为了强化记忆而回头读取该记忆。

# 33. 歧义结果处理

对于 `outcome_unknown`，在重试之前必须通过幂等键／事务状态进行查询。绝不能凭空推定 `timeout → 未写入任何内容`。

# 34. 输出契约

当通过可选的记忆接口（Memory Interface）对外暴露时，必须使用其规范的响应 Schema 和处理回执（processing receipt）。下方的既有内部摘要仅描述形成事务本身：`stored` 本身并不能证明源数据已被完全处理或可供召回。摄入必须持久记录待处理工作；`after` 屏障用于等待已处理的处置方式与召回可用性。通过 MemoryScope 使任务作用域（task scope）贯穿每一个产物；带作用域的 `ASSERT` 使用 `context` 并脱糖为相同的显式 `context_refs`。缺失的估计值不可靠猜测来填充字段。

```json
{
  "status": "stored",
  "space_id": "...",
  "tx_id": "...",
  "space_seq": 123,
  "products": {
    "evidence": 1,
    "assertions": 1,
    "events": 0,
    "experiences": 1,
    "commitments": 0
  },
  "warnings": []
}
```

无记忆产物时的结果：

```json
{"status": "skipped", "reason": "no durable cognitive value"}
```

# 35. 记忆形成核心不变式

1. 输入内容不能自行选择权限。
2. Principal 不是语义行动者 (Actor)。
3. 记录归属不等于身份冒用。
4. 在可行情况下，证据必须先于对真实性敏感的持久主张存在。
5. Proposition 的存在不等于信念。
6. Assertion 承载立场、置信度与归属。
7. 更正保留历史。
8. 第三方分歧不能取代另一行动者的主张。
9. 经验形成是有选择性的。
10. 失败的经验也是有效经验。
11. 隐式思维链绝不存储。
12. SEARCH 得分不等于置信度。
13. memory_strength 不等于置信度。
14. 重试不等于重复观测。
15. 超时不是中止。
16. Formation 不能自行激活 Schema 权限。
17. 导入认知不等于本地背书。
18. SelfModel 不是 Governance。
19. Commitment 不是外部执行。
20. 原子形成不留下具有误导性的部分认知状态。
21. 证据载荷从传输信封中捕获，绝不由模型重新誊写。

# 36. 终极准则

> **记忆形成应当存储足够多的结构化证据与经验，以便未来的大脑进行学习；同时绝不能为了追求更整洁的记忆图谱而捏造信念、身份、溯源或权限。**
