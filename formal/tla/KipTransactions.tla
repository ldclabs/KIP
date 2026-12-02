---------------------------- MODULE KipTransactions ----------------------------
(***************************************************************************)
(* KIP 2.0 transaction runtime — TLA+ model of                             *)
(*   §32   Transactions (atomic commit, no_effect)                         *)
(*   §33   Commit Record (ordered, state-changing only)                    *)
(*   §34   Idempotency (retained outcomes, same key ⇒ same outcome)        *)
(*   §35   EXPECT VERSION preconditions (element & OF <plane>, §35.1)      *)
(*   §36   Change Stream (space_seq dense and monotone)                    *)
(*                                                                         *)
(* The commit itself is modeled as one atomic step (that is §32.1's        *)
(* engine obligation, assumed here). What the model verifies is the        *)
(* protocol logic layered on that assumption, under full concurrency of    *)
(* several clients across multiple version planes (e.g. ATTRIBUTES vs      *)
(* FACET "MnemonicState"):                                                 *)
(*                                                                         *)
(*   LogExpectationsConsistent — every committed guarded write (element-   *)
(*       wide or OF <plane>) observed the exact version it expected (no    *)
(*       lost update).                                                     *)
(*   NoFalsePlaneConflict — a plane-guarded write (OF <plane>) is never    *)
(*       aborted merely because another plane (e.g. MnemonicState)         *)
(*       advanced the element's total version.                             *)
(*   AnswersConsistent — one idempotency key never yields two different    *)
(*       successful outcomes (§34.3, including no_effect outcomes §32.8).  *)
(*   SeqDense — space_seq is allocated densely, only by state-changing     *)
(*       commits, and equals the Commit Record index (§33.1, §36).         *)
(*   IdemUniqueCommit — at most one Commit Record per idempotency key.     *)
(*   VersionsMatchLog — total version and every per-plane version match    *)
(*       committed writes in the log.                                      *)
(*                                                                         *)
(* Three CONSTANT switches inject documented implementation bugs:          *)
(*   CommitTimeValidation = FALSE  — validate EXPECT VERSION against the   *)
(*       prepare-time snapshot instead of commit-time state (a TOCTOU      *)
(*       bug; §32.3 phase 12 forbids this). Expected: TLC finds a lost     *)
(*       update violating LogExpectationsConsistent.                       *)
(*   RetainNoEffect = FALSE — do not retain no_effect outcomes under the   *)
(*       idempotency key (§34.3 requires retention). Expected: TLC shows   *)
(*       the same key answering no_effect and then committed — violating   *)
(*       AnswersConsistent.                                                *)
(*   PlaneGuardChecksTotal = TRUE — evaluate OF <plane> against total      *)
(*       _system.version instead of the named plane's counter (violates    *)
(*       §35.1). Expected: TLC shows a MnemonicState write falsely         *)
(*       aborting a concurrent OF ATTRIBUTES guard — violating             *)
(*       NoFalsePlaneConflict.                                             *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets, TLC

CONSTANTS Clients, Elements, Planes, Vals, Keys,
          CommitTimeValidation, RetainNoEffect, PlaneGuardChecksTotal

NoReq      == [key |-> "none"]
Unset      == "unset"
GuardModes == {"none", "element", "plane"}

(* all non-empty partial write maps over Elements *)
WriteMaps == UNION { [D -> Vals] : D \in ((SUBSET Elements) \ {{}}) }

VARIABLES
  ver,              \* Elements -> Nat                : _system.version (total)
  planeVer,         \* Elements -> [Planes -> Nat]    : §35.1 per-plane version
  val,              \* Elements -> [Planes -> Vals+Unset]
  spaceSeq,         \* Nat                            : §5.4 space sequence
  log,              \* Seq of commit records          : §33.1 (state-changing only)
  idem,             \* Keys -> retained outcome or "none" : §34 retention store
  keyReq,           \* Keys -> first request digest bound to the key (or "none")
  answers,          \* Keys -> set of outcomes ever returned for the key
  falsePlaneAbort,  \* BOOLEAN : witness of a §35.1 false conflict on OF <plane>
  crossPlaneCommit, \* BOOLEAN : witness that OF <plane> committed past another plane's write
  pc,               \* Clients -> "idle" | "ready"
  req               \* Clients -> prepared request or NoReq

vars == <<ver, planeVer, val, spaceSeq, log, idem, keyReq, answers,
          falsePlaneAbort, crossPlaneCommit, pc, req>>

TypeOK ==
  /\ ver \in [Elements -> Nat]
  /\ planeVer \in [Elements -> [Planes -> Nat]]
  /\ val \in [Elements -> [Planes -> Vals \cup {Unset}]]
  /\ spaceSeq \in Nat
  /\ falsePlaneAbort \in BOOLEAN
  /\ crossPlaneCommit \in BOOLEAN
  /\ pc \in [Clients -> {"idle", "ready"}]

Init ==
  /\ ver = [e \in Elements |-> 0]
  /\ planeVer = [e \in Elements |-> [p \in Planes |-> 0]]
  /\ val = [e \in Elements |-> [p \in Planes |-> Unset]]
  /\ spaceSeq = 0
  /\ log = <<>>
  /\ idem = [k \in Keys |-> "none"]
  /\ keyReq = [k \in Keys |-> "none"]
  /\ answers = [k \in Keys |-> {}]
  /\ falsePlaneAbort = FALSE
  /\ crossPlaneCommit = FALSE
  /\ pc = [c \in Clients |-> "idle"]
  /\ req = [c \in Clients |-> NoReq]

(***************************************************************************)
(* Prepare: client builds a request targeting one plane over a non-empty   *)
(* set of elements. Guard mode is:                                         *)
(*   "none"    — unguarded                                                 *)
(*   "element" — EXPECT VERSION v        (reads ver[e] at prepare time)    *)
(*   "plane"   — EXPECT VERSION v OF <p> (reads planeVer[e][p] at prepare) *)
(***************************************************************************)
Prepare(c) ==
  /\ pc[c] = "idle"
  /\ \E k \in Keys, p \in Planes, w \in WriteMaps, g \in GuardModes :
       LET exp == IF g = "element" THEN [e \in DOMAIN w |-> ver[e]]
                  ELSE IF g = "plane" THEN [e \in DOMAIN w |-> planeVer[e][p]]
                  ELSE "none"
           d   == ToString(<<k, p, w, g, exp>>)
       IN /\ keyReq[k] \in {"none", d}
          /\ req' = [req EXCEPT ![c] =
                       [key |-> k, plane |-> p, w |-> w, g |-> g, exp |-> exp,
                        preparedVer |-> [e \in DOMAIN w |-> ver[e]]]]
          /\ keyReq' = [keyReq EXCEPT ![k] = d]
          /\ pc' = [pc EXCEPT ![c] = "ready"]
  /\ UNCHANGED <<ver, planeVer, val, spaceSeq, log, idem, answers,
                 falsePlaneAbort, crossPlaneCommit>>

(***************************************************************************)
(* Submit: one atomic transaction attempt (§32.3 phases fused).            *)
(***************************************************************************)

SpecPlaneMatches(r) ==
  \A e \in DOMAIN r.w : r.exp[e] = planeVer[e][r.plane]

ValidationOK(r) ==
  IF r.g = "none" THEN TRUE
  ELSE IF ~CommitTimeValidation THEN TRUE   \* BUG: snapshot-time TOCTOU
  ELSE IF r.g = "element"
       THEN \A e \in DOMAIN r.w : r.exp[e] = ver[e]          \* §35.1 total
       ELSE IF PlaneGuardChecksTotal
            THEN \A e \in DOMAIN r.w : r.exp[e] = ver[e]     \* BUG: ignores plane
            ELSE SpecPlaneMatches(r)                         \* §35.1 per-plane

ChangedElements(r) == {e \in DOMAIN r.w : val[e][r.plane] /= r.w[e]}
NoEffect(r) == ChangedElements(r) = {}                         \* §32.8

Replay(c, r) ==     \* §34.3: same key, same request ⇒ retained outcome
  /\ idem[r.key] /= "none"
  /\ answers' = [answers EXCEPT ![r.key] = @ \cup {idem[r.key]}]
  /\ UNCHANGED <<ver, planeVer, val, spaceSeq, log, idem, keyReq,
                 falsePlaneAbort, crossPlaneCommit>>

Abort(c, r) ==      \* precondition failed: no durable effect, not retained
  /\ idem[r.key] = "none"
  /\ ~ValidationOK(r)
  /\ answers' = [answers EXCEPT ![r.key] = @ \cup {"aborted"}]
  /\ falsePlaneAbort' = (falsePlaneAbort \/ (r.g = "plane" /\ SpecPlaneMatches(r)))
  /\ UNCHANGED <<ver, planeVer, val, spaceSeq, log, idem, keyReq, crossPlaneCommit>>

NoEffectCommit(c, r) ==   \* §32.8: unchanged state, no space_seq, no record
  /\ idem[r.key] = "none"
  /\ ValidationOK(r)
  /\ NoEffect(r)
  /\ answers' = [answers EXCEPT ![r.key] = @ \cup {"no_effect"}]
  /\ idem' = IF RetainNoEffect
               THEN [idem EXCEPT ![r.key] = "no_effect"]
               ELSE idem      \* BUG variant: outcome not retained
  /\ UNCHANGED <<ver, planeVer, val, spaceSeq, log, keyReq,
                 falsePlaneAbort, crossPlaneCommit>>

EffectCommit(c, r) ==     \* atomic commit: apply all writes, bump total + plane ver
  /\ idem[r.key] = "none"
  /\ ValidationOK(r)
  /\ ~NoEffect(r)
  /\ val' = [e \in Elements |->
               IF e \in DOMAIN r.w
               THEN [val[e] EXCEPT ![r.plane] = r.w[e]]
               ELSE val[e]]
  /\ ver' = [e \in Elements |->
               IF e \in ChangedElements(r) THEN ver[e] + 1 ELSE ver[e]]
  /\ planeVer' = [e \in Elements |->
                    IF e \in ChangedElements(r)
                    THEN [planeVer[e] EXCEPT ![r.plane] = @ + 1]
                    ELSE planeVer[e]]
  /\ spaceSeq' = spaceSeq + 1
  /\ log' = Append(log, [key   |-> r.key,
                         plane |-> r.plane,
                         elems |-> ChangedElements(r),
                         g     |-> r.g,
                         exp   |-> r.exp,
                         seq   |-> spaceSeq + 1])
  /\ idem' = [idem EXCEPT ![r.key] = "committed"]
  /\ answers' = [answers EXCEPT ![r.key] = @ \cup {"committed"}]
  /\ crossPlaneCommit' =
       (crossPlaneCommit \/
         (r.g = "plane" /\ \E e \in ChangedElements(r) : ver[e] > r.preparedVer[e]))
  /\ UNCHANGED <<keyReq, falsePlaneAbort>>

Submit(c) ==
  /\ pc[c] = "ready"
  /\ LET r == req[c] IN
       \/ Replay(c, r)
       \/ Abort(c, r)
       \/ NoEffectCommit(c, r)
       \/ EffectCommit(c, r)
  /\ pc' = [pc EXCEPT ![c] = "idle"]
  /\ req' = [req EXCEPT ![c] = NoReq]

Next == \E c \in Clients : Prepare(c) \/ Submit(c)

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* Invariants *)

VersionBefore(i, e) ==
  Cardinality({ j \in 1..(i-1) : e \in log[j].elems })

PlaneVersionBefore(i, e, p) ==
  Cardinality({ j \in 1..(i-1) : e \in log[j].elems /\ log[j].plane = p })

(* §35.1: every committed guarded write observed its exact expected version *)
LogExpectationsConsistent ==
  \A i \in 1..Len(log) :
    /\ (log[i].g = "element" =>
          \A e \in DOMAIN log[i].exp : log[i].exp[e] = VersionBefore(i, e))
    /\ (log[i].g = "plane" =>
          \A e \in DOMAIN log[i].exp : log[i].exp[e] = PlaneVersionBefore(i, e, log[i].plane))

(* §35.1: an OF <plane> guard is never aborted while its plane version matches *)
NoFalsePlaneConflict == ~falsePlaneAbort

(* Witness helper: expected to be VIOLATED in KipTransactions_plane_witness.cfg,
   proving a plane-guarded write can commit after another plane advanced ver[e]. *)
NoCrossPlaneCommitWitness == ~crossPlaneCommit

(* §34.3 + §32.8: one key never yields two different successful outcomes *)
AnswersConsistent ==
  \A k \in Keys : Cardinality(answers[k] \cap {"committed", "no_effect"}) <= 1

(* §33.1/§36: dense gapless sequencing by state-changing commits only *)
SeqDense ==
  /\ spaceSeq = Len(log)
  /\ \A i \in 1..Len(log) : log[i].seq = i

(* §34: at most one Commit Record per idempotency key *)
IdemUniqueCommit ==
  \A k \in Keys : Cardinality({ i \in 1..Len(log) : log[i].key = k }) <= 1

(* total and per-plane versions exactly reflect committed writes *)
VersionsMatchLog ==
  /\ \A e \in Elements :
       ver[e] = Cardinality({ i \in 1..Len(log) : e \in log[i].elems })
  /\ \A e \in Elements, p \in Planes :
       planeVer[e][p] = Cardinality({ i \in 1..Len(log) : e \in log[i].elems /\ log[i].plane = p })

StateBound ==
  /\ spaceSeq <= 3
  /\ \A e \in Elements : ver[e] <= 3

============================================================================
