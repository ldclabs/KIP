#!/usr/bin/env bash
# Run the complete KIP 2.0 formal verification suite.
#
# Requirements:
#   - Python 3.10+                                  (suites 3–9)
#   - Java 17+ on PATH (or set JAVA)                (suites 1–2)
#   - org.alloytools.alloy.dist.jar (Alloy 6.2+)  — set ALLOY_JAR
#   - tla2tools.jar (TLA+ tools / TLC)            — set TLA_JAR
#
# Official sources:
#   https://github.com/AlloyTools/org.alloytools.alloy/releases
#   https://github.com/tlaplus/tlaplus/releases
#
# The Java-backed suites are skipped, loudly, when their jar is not set; the
# run then exits 3 ("passed what it could run") instead of 0, so a CI job
# cannot mistake a partial run for the whole argument.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
JAVA="${JAVA:-java}"
ALLOY_JAR="${ALLOY_JAR:-}"
TLA_JAR="${TLA_JAR:-}"
OUT="${OUT:-$HERE/.out}"
mkdir -p "$OUT"
fail=0
skipped=0

# A jar path is not a working toolchain. macOS ships a /usr/bin/java stub that
# exists, runs, and reports no runtime — so probe the JVM once and treat a
# missing one as a skip, never as a violated theorem.
java_ok=1
"$JAVA" -version >/dev/null 2>&1 || java_ok=0

echo "==================== 1. Alloy: Core data model ===================="
if [ -z "$ALLOY_JAR" ]; then
  echo "SKIPPED — set ALLOY_JAR to org.alloytools.alloy.dist.jar"; skipped=1
elif [ "$java_ok" != 1 ]; then
  echo "SKIPPED — ALLOY_JAR is set but \`$JAVA -version\` fails; install a JRE 17+ or set JAVA"; skipped=1
else
  # checks (expected UNSAT = theorem holds)
  for cmd in C1_CanonicalUniquenessWithoutMerge C2_LiveMonotone \
             C3_NoLifecycleResurrection C4_SameSpaceClosure \
             C5_GuardedMergeIsAcyclic C6_AuthorityRequiresElevation \
             C7_DerivedEvidenceRootConservation; do
    res=$("$JAVA" -Xmx4g -Djava.awt.headless=true -jar "$ALLOY_JAR" \
          exec -f -o "$OUT/alloy" -s glucose -c "$cmd" \
          "$HERE/alloy/kip-core.als" 2>&1 | grep -E '^[0-9]+\. +(check|run)' | tail -1)
    echo "${res:-  (no result line — Alloy produced no check/run output)}"
    case "$res" in
      "")      echo "  ^^ $cmd — ALLOY ERROR, NOT A RESULT"; fail=1;;
      *UNSAT*) ;;
      *)       echo "  ^^ EXPECTED UNSAT — FAIL"; fail=1;;
    esac
  done
  # witness traces (expected SAT = scenario reachable)
  for cmd in R1_MergeInducedCollision R2_MergeCycleReachable \
             R3_LaunderingUnderBuggyDerive R4_CorroborationCollapse; do
    res=$("$JAVA" -Xmx4g -Djava.awt.headless=true -jar "$ALLOY_JAR" \
          exec -f -o "$OUT/alloy" -s glucose -c "$cmd" \
          "$HERE/alloy/kip-core.als" 2>&1 | grep -E '^[0-9]+\. +(check|run)' | tail -1)
    echo "${res:-  (no result line — Alloy produced no check/run output)}"
    case "$res" in
      "")        echo "  ^^ $cmd — ALLOY ERROR, NOT A RESULT"; fail=1;;
      *" SAT"*)  ;;
      *)         echo "  ^^ EXPECTED SAT — FAIL"; fail=1;;
    esac
  done
fi

echo "==================== 2. TLC: Transactions ===================="
if [ -z "$TLA_JAR" ]; then
  echo "SKIPPED — set TLA_JAR to tla2tools.jar"; skipped=1
elif [ "$java_ok" != 1 ]; then
  echo "SKIPPED — TLA_JAR is set but \`$JAVA -version\` fails; install a JRE 17+ or set JAVA"; skipped=1
else
  cd "$HERE/tla"
  run_tlc() { # cfg, expectation ("pass"|"violate")
    local cfg="$1" expect="$2"
    local out
    out=$("$JAVA" -cp "$TLA_JAR" tlc2.TLC -workers auto -deadlock \
          -config "$cfg" KipTransactions.tla 2>&1)
    if echo "$out" | grep -q "No error has been found"; then
      [ "$expect" = pass ] && echo "$cfg: PASS (all invariants hold)" \
        || { echo "$cfg: FAIL — expected a counterexample"; fail=1; }
    elif echo "$out" | grep -q "Error: Invariant"; then
      [ "$expect" = violate ] \
        && echo "$cfg: PASS (expected counterexample found: $(echo "$out" | grep -o 'Invariant [A-Za-z]*' | head -1))" \
        || { echo "$cfg: FAIL — invariant violated"; fail=1; }
    else
      echo "$cfg: FAIL — TLC error"; echo "$out" | tail -5; fail=1
    fi
  }
  run_tlc KipTransactions_spec.cfg                 pass
  run_tlc KipTransactions_multielem_spec.cfg       pass
  run_tlc KipTransactions_toctou.cfg               violate
  run_tlc KipTransactions_noretain.cfg             violate
  run_tlc KipTransactions_plane_false_conflict.cfg violate
  run_tlc KipTransactions_plane_witness.cfg        violate
  cd "$HERE"
fi

echo "==================== 3. Governance evaluation ===================="
python3 "$HERE/governance/check_governance.py" || fail=1

echo "==================== 4. EBNF grammars ===================="
python3 "$HERE/grammar/check_ebnf.py" || fail=1

# Explicit-state Python suites: spec mode and spec variants must PASS (exit 0);
# bug-injection modes must find their counterexample (the script exits 0 only
# when it did, so the same expectation applies).
run_py() { # script, label, args...
  local script="$1" label="$2"; shift 2
  local out
  if out=$(python3 "$script" "$@" 2>&1); then
    echo "$label: PASS — $(echo "$out" | tail -1)"
  else
    echo "$label: FAIL"; echo "$out" | tail -5; fail=1
  fi
}

echo "==================== 5. Skill lifecycle / consequence channel ===================="
run_py "$HERE/lifecycle/check_lifecycle.py" "spec"
run_py "$HERE/lifecycle/check_lifecycle.py" "self-graded deployment (variant)" --self-graded
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: family join"        --family-join
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: verdict without its trial record" --skip-trial
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: imported counted"   --count-imported
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: no gate, no flag"   --no-gate
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: observation fan-out" --observation-count
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: late outcome reused" --reuse-trial
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: edited behavior inherits standing" --edit-revision
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: direct promotion bypasses trial" --direct-promotion
run_py "$HERE/lifecycle/check_lifecycle.py" "bug: monitoring inherits promotion quota" --monitor-as-promotion

echo "==================== 6. Watch firing under concurrency ===================="
run_py "$HERE/watch/check_watch.py" "spec"
run_py "$HERE/watch/check_watch.py" "variant: EXPECT VERSION only"  --no-client-key
run_py "$HERE/watch/check_watch.py" "variant: client_key only"      --no-guard
run_py "$HERE/watch/check_watch.py" "bug: no guard at all"          --no-guard --no-client-key
run_py "$HERE/watch/check_watch.py" "bug: silence on the clock"     --premature-silence

echo "==================== 7. Purge / legal hold / payload purge ===================="
run_py "$HERE/purge/check_purge.py" "spec"
run_py "$HERE/purge/check_purge.py" "bug: hold after policy"        --hold-after-policy
run_py "$HERE/purge/check_purge.py" "bug: no stub"                  --no-stub
run_py "$HERE/purge/check_purge.py" "bug: payload purge drops citations" --payload-drops-citations
run_py "$HERE/purge/check_purge.py" "bug: stub drops provenance root group" --stub-drops-root-group

echo "==================== 8. World time: succession, time bounds, memory-default ===================="
run_py "$HERE/temporal/check_temporal.py" "spec"
run_py "$HERE/temporal/check_temporal.py" "bug: succession across actors"     --cross-actor
run_py "$HERE/temporal/check_temporal.py" "bug: agreeing re-assertion cuts"   --agreeing-cuts
run_py "$HERE/temporal/check_temporal.py" "bug: successor keeps unknown start" --no-start-bound
run_py "$HERE/temporal/check_temporal.py" "bug: order by arrival, not start"  --arrival-order
run_py "$HERE/temporal/check_temporal.py" "bug: testimony outranks observation" --outrank-observation
run_py "$HERE/temporal/check_temporal.py" "bug: inferences succeed one another" --infer-succeeds
run_py "$HERE/temporal/check_temporal.py" "bug: recency before the other rules" --recency-first
run_py "$HERE/temporal/check_temporal.py" "bug: winner-only drops dominated elimination" --winner-only-precedence
run_py "$HERE/temporal/check_temporal.py" "bug: per-proposition splits merged value" --per-proposition-precedence

echo "==================== 9. Draft vocabulary governance ===================="
run_py "$HERE/governance/check_draft_vocabulary.py" "spec"
run_py "$HERE/governance/check_draft_vocabulary.py" "bug: propose_schema implies manage_schema" --propose-implies-manage
run_py "$HERE/governance/check_draft_vocabulary.py" "bug: DEFINE overwrites a symbol"          --define-overwrites
run_py "$HERE/governance/check_draft_vocabulary.py" "bug: authority claim accepted"            --no-claim-check
run_py "$HERE/governance/check_draft_vocabulary.py" "bug: ungated propose_schema grant"        --ungated-grant
run_py "$HERE/governance/check_draft_vocabulary.py" "bug: repeated or cross-kind promotion"    --repromote

echo "==================== 10. Contracts, artifacts and the engine-suite shape ===================="
if command -v node >/dev/null 2>&1 && [ -f "$HERE/../packages/kip-lang/dist/index.js" ]; then
  node "$HERE/../conformance/update-digests.mjs" || fail=1
  node --test "$HERE/../packages/kip-lang/test/canonical.test.mjs" \
    "$HERE/../packages/kip-lang/test/contracts.test.mjs" \
    "$HERE/../packages/kip-lang/test/memory-interface.test.mjs" \
    "$HERE/../packages/kip-lang/test/reliability.test.mjs" \
    "$HERE/../packages/kip-lang/test/engine-suite.test.mjs" || fail=1
else
  echo "SKIPPED — install workspace dependencies and build packages/kip-lang"; skipped=1
fi

echo
if [ "$fail" != 0 ]; then
  echo "VERIFICATION FAILURES PRESENT"; exit 1
elif [ "$skipped" != 0 ]; then
  echo "AVAILABLE SUITES PASS — SOME SUITES SKIPPED (see prerequisites above)"; exit 3
else
  echo "ALL VERIFICATION SUITES PASS"; exit 0
fi
