#!/usr/bin/env bash
# Same issuer freeze and clawback, run against a Blend v2 pool and against two Firebreak pods.
# Stellar Testnet only. Creates fresh throwaway keys with Friendbot. Needs stellar-cli 30.x.
# Blend side: Blend's own Testnet pool factory and its unmodified mock oracle wasm
# (blend-capital/blend-utils src/external/oracle.wasm, hash 66c0b87b...08be).
set -euo pipefail
export STELLAR_NETWORK=testnet
ORACLE_WASM=${ORACLE_WASM:?path to blend-utils src/external/oracle.wasm}
BLEND_FACTORY=CDV6RX4CGPCOKGTBFS52V3LMWQGZN3LCQTXF5RVPOOCG4XVMHXQ4NTF6
FIREBREAK=CAGI2EVQEIQ4N42UR25D3AVGIOWTCUXRZ63PEXQ3DVTACUQ6JPOC6PR2
CODE=${CODE:-FBX$RANDOM}
U=5000000000   # 500 units, 7 decimals

for k in cmp_issuer cmp_admin cmp_you cmp_other; do stellar keys generate "$k" --fund --overwrite >/dev/null; done
ISS=$(stellar keys address cmp_issuer); ADM=$(stellar keys address cmp_admin)
YOU=$(stellar keys address cmp_you); OTHER=$(stellar keys address cmp_other)
try() { echo "== $1"; shift; "$@" 2>&1 | grep -E 'tx/|[Ee]rror|^\[|^\{|^"|^null' || true; }

# Fresh regulated asset: auth required, revocable, clawback enabled.
stellar tx new set-options --source cmp_issuer --set-required --set-revocable --set-clawback-enabled >/dev/null
stellar contract asset deploy --asset "$CODE:$ISS" --source cmp_issuer >/dev/null || true
SAC=$(stellar contract id asset --asset "$CODE:$ISS")
for u in cmp_you cmp_other; do
  stellar tx new change-trust --source $u --line "$CODE:$ISS" >/dev/null
  stellar tx new set-trustline-flags --source cmp_issuer --trustor "$(stellar keys address $u)" --asset "$CODE:$ISS" --set-authorize >/dev/null
  stellar tx new payment --source cmp_issuer --destination "$(stellar keys address $u)" --asset "$CODE:$ISS" --amount 10000000000 >/dev/null
done
echo "asset $CODE SAC $SAC"

########## Blend v2 pool ##########
ORACLE=$(stellar contract deploy --wasm "$ORACLE_WASM" --source cmp_admin | tail -1)
stellar contract invoke --id "$ORACLE" --source cmp_admin -- set_data --admin "$ADM" --base '{"Other":"USD"}' --assets "[{\"Stellar\":\"$SAC\"}]" --decimals 7 --resolution 300 >/dev/null
stellar contract invoke --id "$ORACLE" --source cmp_admin -- set_price_stable --prices '["10000000"]' >/dev/null
POOL=$(stellar contract invoke --id $BLEND_FACTORY --source cmp_admin -- deploy --admin "$ADM" --name FirebreakClawbackTest --salt "$(openssl rand -hex 32)" --oracle "$ORACLE" --backstop_take_rate 1000000 --max_positions 4 --min_collateral 0 | tail -1 | tr -d '"')
echo "blend pool $POOL oracle $ORACLE"
stellar contract invoke --id "$POOL" --source cmp_admin -- queue_set_reserve --asset "$SAC" --metadata '{"index":0,"decimals":7,"c_factor":9000000,"l_factor":9000000,"util":5000000,"max_util":9500000,"r_base":100000,"r_one":500000,"r_two":5000000,"r_three":15000000,"reactivity":20,"supply_cap":"1000000000000000","enabled":true}' >/dev/null
stellar contract invoke --id "$POOL" --source cmp_admin -- set_reserve --asset "$SAC" >/dev/null
stellar contract invoke --id "$POOL" --source cmp_admin -- set_status --pool_status 3 >/dev/null   # On-Ice: no backstop, no borrowing
blend() { stellar contract invoke --id "$POOL" --source "$1" -- submit --from "$2" --spender "$2" --to "$2" --requests "[{\"request_type\":$3,\"address\":\"$SAC\",\"amount\":\"$4\"}]"; }
try "blend: you supply 500 before the issuer authorizes the pool (expect refusal)" blend cmp_you "$YOU" 2 $U
try "issuer authorizes the pool" stellar contract invoke --id "$SAC" --source cmp_issuer -- set_authorized --id "$POOL" --authorize true
try "blend: you supply 500" blend cmp_you "$YOU" 2 $U
try "blend: other borrower supplies 500" blend cmp_other "$OTHER" 2 $U
try "issuer freezes the pool (it can't target one borrower)" stellar contract invoke --id "$SAC" --source cmp_issuer -- set_authorized --id "$POOL" --authorize false
try "blend: you withdraw 500 while frozen (expect refusal)" blend cmp_you "$YOU" 3 $U
try "issuer claws back 400 from the pool" stellar contract invoke --id "$SAC" --source cmp_issuer -- clawback --from "$POOL" --amount 4000000000
try "issuer unfreezes the pool" stellar contract invoke --id "$SAC" --source cmp_issuer -- set_authorized --id "$POOL" --authorize true
try "blend: other borrower withdraws 500" blend cmp_other "$OTHER" 3 $U
try "blend: you withdraw 500 (expect refusal)" blend cmp_you "$YOU" 3 $U
try "blend: you withdraw the 100 left" blend cmp_you "$YOU" 3 1000000000
try "blend: your recorded collateral" stellar contract invoke --id "$POOL" --source cmp_admin --send=no -- get_positions --address "$YOU"

########## Firebreak pods ##########
curl -sS -X POST https://firebreak-hq.vercel.app/api/faucet -H 'content-type: application/json' -d "{\"action\":\"register_asset\",\"asset\":\"$SAC\",\"symbol\":\"$CODE\"}"; echo
pod() { stellar contract invoke --id $FIREBREAK --source "$1" -- create_pod --owner "$2" --asset "$SAC" | tail -1; }
R1=$(pod cmp_you "$YOU"); R2=$(pod cmp_other "$OTHER")
L1=$(echo "$R1" | tr -d '[]"' | cut -d, -f1); P1=$(echo "$R1" | tr -d '[]"' | cut -d, -f2)
L2=$(echo "$R2" | tr -d '[]"' | cut -d, -f1); P2=$(echo "$R2" | tr -d '[]"' | cut -d, -f2)
echo "your pod: loan $L1 $P1 / other pod: loan $L2 $P2"
fb() { stellar contract invoke --id $FIREBREAK --source "$1" -- "${@:2}"; }
for p in "$P1" "$P2"; do try "issuer authorizes pod $p" stellar contract invoke --id "$SAC" --source cmp_issuer -- set_authorized --id "$p" --authorize true; done
try "reconcile your pod (to Active)" fb cmp_you reconcile --loan_id "$L1"
try "reconcile other pod (to Active)" fb cmp_you reconcile --loan_id "$L2"
try "firebreak: you deposit 500" fb cmp_you deposit --owner "$YOU" --loan_id "$L1" --amount $U
try "firebreak: other borrower deposits 500" fb cmp_other deposit --owner "$OTHER" --loan_id "$L2" --amount $U
try "issuer freezes only the other borrower's pod" stellar contract invoke --id "$SAC" --source cmp_issuer -- set_authorized --id "$P2" --authorize false
try "issuer claws back 400 from that pod" stellar contract invoke --id "$SAC" --source cmp_issuer -- clawback --from "$P2" --amount 4000000000
try "reconcile the other pod (to Quarantined)" fb cmp_you reconcile --loan_id "$L2"
try "firebreak: you withdraw 500" fb cmp_you withdraw --owner "$YOU" --loan_id "$L1" --amount $U
try "firebreak: other borrower withdraws 100 (expect refusal, pod quarantined)" fb cmp_other withdraw --owner "$OTHER" --loan_id "$L2" --amount 1000000000
