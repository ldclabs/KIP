export { tokenize } from './lexer.js'
export { canonicalize, parseCanonicalJson } from './canonical.js'
export { parseTimestamp, parseTimePoint } from './timestamp.js'
export {
  MemorySession,
  deriveIdempotencyKey,
  assertValidDigest,
  validateSourceCapture
} from './memory-session.js'
export type {
  MemorySessionScope,
  MemorySessionSnapshot,
  MemoryBundle,
  MemoryMutationOperation,
  MemoryRevisionKind,
  MemoryForgetMode,
  MemoryBudget,
  MemoryRequestOptions,
  MemoryMutationOptions,
  SourceCapture,
  MemoryObserveInput,
  MemoryRecallInput,
  MemoryReviseInput,
  MemoryFeedbackInput,
  MemoryForgetInput
} from './memory-session.js'
export { parse } from './parser.js'
export type { ParseOptions, ParseResult } from './parser.js'
export { format } from './formatter.js'
export type { FormatOptions } from './formatter.js'
export { diagnose, validateExecutable } from './diagnostics.js'
export type { Diagnostic } from './diagnostics.js'
export { analyzeSemantics } from './semantics.js'

export {
  TokenType,
  KEYWORDS,
  FILTER_FUNCTIONS,
  UPDATE_FUNCTIONS,
  FUNCTIONS,
  AGGREGATES,
  isKeyword,
  isFunction,
  isAggregate,
  isLiteral,
  isTrivia,
  isIdentifierLike
} from './token.js'
export type { Token, Position, Range } from './token.js'

export type {
  // Root
  Program,
  Statement,
  KqlStatement,
  KmlStatement,
  MetaStatement,
  MutationClause,
  // Shared operands
  SchemaSymbol,
  ScalarValue,
  TargetRef,
  Handle,
  // KQL
  FindStatement,
  AsOfClause,
  ForTimeClause,
  EpistemicClause,
  OrderByClause,
  OrderItem,
  LimitClause,
  CursorClause,
  WhereClause,
  WherePattern,
  ConceptPattern,
  PropositionPattern,
  AssertionPattern,
  EvidencePattern,
  ActivityPattern,
  StructuralPattern,
  BeliefPattern,
  BeliefSlotPattern,
  FilterClause,
  NotClause,
  OptionalClause,
  UnionClause,
  PropositionTuple,
  Term,
  PredicateAtom,
  RawPredicateExpression,
  PredicatePathAtom,
  PathQuantifier,
  ObjectPattern,
  // KML
  MutateStatement,
  CreateConceptStatement,
  UpsertConceptStatement,
  EnsurePropositionStatement,
  AssertStatement,
  CreateEvidenceStatement,
  CreateAssertionStatement,
  CreateActivityStatement,
  TypeClause,
  ClientKeyClause,
  NameClause,
  MatchClause,
  SetFieldsClause,
  SetAttributesClause,
  SetFacetClause,
  UnsetAttributesClause,
  UnsetFacetClause,
  UnsetField,
  SetStructuralClause,
  StructuralAssignment,
  UnsetStructuralClause,
  StructuralRemoval,
  ExpectVersionClause,
  VersionPlane,
  UpdateStatement,
  UpdateAction,
  TransitionStatement,
  SetRetentionStatement,
  PurgeStatement,
  PurgePayloadStatement,
  MergeConceptStatement,
  DefineStatement,
  // META
  DescribeStatement,
  DescribeTargetKind,
  ListStatement,
  ListTargetKind,
  SearchStatement,
  SearchKind,
  SearchPattern,
  VerifyStatement,
  VerifyTargetKind,
  ValidateStatement,
  ValidateTargetKind,
  PreviewStatement,
  HistoryStatement,
  ChangesStatement,
  ExportCapsuleStatement,
  // Expressions
  Expression,
  BinaryExpression,
  UnaryExpression,
  FunctionCallExpr,
  AggregateExpr,
  FieldAccess,
  FieldStep,
  DotStep,
  IndexStep,
  VariableRef,
  ParameterRef,
  StringLiteral,
  NumberLiteral,
  BooleanLiteral,
  NullLiteral,
  ObjectEntry,
  ObjectLiteral,
  ArrayLiteral
} from './ast.js'

export { lower, lowerAll, lowerStatement } from './lower.js'
export {
  checkBudget,
  checkBatchBudget,
  MAX_KIP_INPUT_LEN,
  MAX_KIP_NESTING_DEPTH,
  MAX_KIP_BATCH_COMMANDS
} from './budget.js'
export { KipSyntaxError, invalidSyntax, resourceExhausted } from './errors.js'
export type { KipSyntaxCode } from './errors.js'

export type {
  // Root
  Command,
  BoundValue,
  KipValue,
  Scalar,
  SymbolRef,
  ElementRef,
  // Shared terms
  DotPathVar,
  PathStep,
  PredAtom,
  PredTerm,
  PredPathAtom,
  HopRange,
  Term as ExecTerm,
  ObjectMatcher,
  MatchValue,
  PropositionMatcher,
  // KQL
  KqlQuery,
  FindClause,
  FindExpression,
  AggregationFunction,
  AsOf,
  OrderByItem,
  OrderDirection,
  WhereClause as ExecWhereClause,
  BeliefTarget,
  FilterExpression,
  FilterOperand,
  FilterFunction,
  ComparisonOperator,
  LogicalOperator,
  // KML
  KmlStatement as ExecKmlStatement,
  MutationClause as ExecMutationClause,
  ConceptCreate,
  ConceptUpsert,
  RecordCreate,
  EnsureProposition,
  FacetAssignment,
  FacetUnset,
  StructuralEdge,
  StructuralRemoval as ExecStructuralRemoval,
  Assignments,
  MutationValue,
  UpdateExpr,
  UpdateFunction,
  UpdateStatement as ExecUpdateStatement,
  UpdateAction as ExecUpdateAction,
  ExpectVersion,
  VersionPlane as ExecVersionPlane,
  Transition,
  SetRetention,
  PurgeStatement as ExecPurgeStatement,
  PurgePayloadStatement as ExecPurgePayloadStatement,
  MergeConcept,
  // META
  MetaCommand,
  DescribeTarget,
  ListCommand,
  ListTarget,
  SearchCommand,
  SearchTarget,
  SearchPatternClause,
  DefineCommand,
  VerifyTarget,
  ValidateCommand,
  ValidateTarget,
  PreviewCommand,
  HistoryCommand,
  ChangesCommand,
  ExportCapsuleCommand
} from './exec-ast.js'

export {
  buildAssertOperation,
  buildEntityBriefingQuery,
  buildBeliefSlotQuery,
  HOT_PATH_TOOL_SCHEMAS
} from './builders.js'
export type {
  AssertMode,
  AssertStance,
  ExplanationLevel,
  AssertTimeBound,
  AssertTimePoint,
  AssertValidTime,
  AssertBuilderInput,
  EntityBriefingBuilderInput,
  BeliefSlotBuilderInput,
  BuiltAstOperation
} from './builders.js'
export { PARSER_VERSION, KIP_SPEC_REVISION } from './version.js'
