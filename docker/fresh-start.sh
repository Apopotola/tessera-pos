#!/bin/sh
# Fresh start after practice, BEFORE the first real sale: the shop keeps its set-up (products, prices, photos,
# buying costs, suppliers, customers, staff, PINs, tills, settings) and starts with no sales, cash-ups, stock or paperwork.
#
# Nothing is deleted: the practice database is dumped to a file and stays on the server under another name,
# and the shop moves to a new database. Never use it once real sales exist.
#
#   sh docker/fresh-start.sh check    show what is in the live database (changes nothing)
#   sh docker/fresh-start.sh run      back up, build the clean database, compare, then switch
#   sh docker/fresh-start.sh undo     put the last practice database back (keeps the other one too)
#
# Run it in the folder with docker-compose.yml. PROJECT is the Compose project (default tessera-pos-demo, Epic Lounge;
# PROJECT=tessera-spanish-wines BACKUPS=~/backups/spanish-wines-practice for Spanish Wines).
set -eu

PROJECT="${PROJECT:-tessera-pos-demo}"
BACKUPS="${BACKUPS:-$HOME/backups/tessera-practice}" # not the nightly folder, which is emptied after 14 days
LIVE=tessera_pos
NEW=tessera_pos_new
STAMP=$(date +%Y%m%d_%H%M%S)

# Trading records: their tables start empty. Every other table is copied.
EMPTY="sales sale_lines sale_tenders sale_returns sale_return_lines sale_receipt_links parked_sales shifts cash_drops cash_checks
open_bottles open_bottle_pours offline_mpesa_codes mpesa_confirmations mpesa_stk_requests etims_submissions customer_payments
stock_movements stock_balances stock_adjustments stock_adjustment_lines stock_counts stock_count_lines stock_transfers stock_transfer_lines
purchase_orders purchase_order_lines goods_received_notes goods_received_lines supplier_invoices supplier_payments supplier_returns
supplier_return_lines expenses alerts alert_recipients outbound_messages audit_logs document_sequences
sessions cache cache_locks jobs job_batches failed_jobs password_reset_tokens"

dc() { docker compose -p "$PROJECT" "$@"; }
sql() { dc exec -T db psql -U tessera -v ON_ERROR_STOP=1 -qtA -d "$1" -c "$2" </dev/null; }
confirm() {
    printf '%s\nType %s to go on: ' "$1" "$2"
    read -r answer
    [ "$answer" = "$2" ] || { echo "Stopped. Nothing was changed."; exit 1; }
}
show() {
    sql "$1" "select 'Sales: '||count(*)||', KSh '||to_char(coalesce(sum(total_cents),0)/100.0,'FM999,999,990.00')||coalesce(', from '||min(completed_at)::date||' to '||max(completed_at)::date,'') from sales"
    sql "$1" "select 'Stock units: '||coalesce(sum(quantity),0) from stock_balances"
    sql "$1" "select 'Products: '||(select count(*) from products)||', sizes: '||(select count(*) from product_variants)||', staff: '||(select count(*) from users)||', customers: '||(select count(*) from customers)"
}
swap() { # live database becomes $1, $2 becomes the live one; both renames or neither
    sql postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname in ('$LIVE','$2') and pid <> pg_backend_pid()" >/dev/null
    printf 'alter database "%s" rename to "%s";\nalter database "%s" rename to "%s";\n' "$LIVE" "$1" "$2" "$LIVE" |
        dc exec -T db psql -U tessera -v ON_ERROR_STOP=1 -q -1 -d postgres
}

sql "$LIVE" "select 1" >/dev/null || { echo "Cannot reach the database of project '$PROJECT'."; exit 1; }
echo "Shop: Compose project $PROJECT (set PROJECT=... for another shop on this server)"

case "${1:-}" in
check)
    show "$LIVE"
    ;;

run)
    show "$LIVE"
    confirm "All these sales and quantities will be set aside. Only do this if EVERY sale was practice, and no till is selling." "FRESH START"

    mkdir -p "$BACKUPS" && chmod 700 "$BACKUPS"
    echo "Stopping the app (the till and back office are offline until this finishes)..."
    dc stop app >/dev/null 2>&1
    trap 'echo "Starting the app..."; dc start app >/dev/null 2>&1 || echo "Start it with: docker compose -p $PROJECT up -d app"' EXIT

    FILE="$BACKUPS/practice-$STAMP.dump"
    echo "Backing up to $FILE ..."
    dc exec -T db pg_dump -U tessera -d "$LIVE" -Fc </dev/null >"$FILE"
    chmod 600 "$FILE"
    dc exec -T db pg_restore -l <"$FILE" >/dev/null # the file is complete and readable

    echo "Building the clean database..."
    skip=""
    for t in $EMPTY; do skip="$skip --exclude-table-data=public.$t"; done
    sql postgres "drop database if exists $NEW"
    sql postgres "create database $NEW owner tessera"
    dc exec -T db sh -c "set -e; pg_dump -U tessera -d $LIVE -Fc $skip -f /tmp/fresh.dump; pg_restore -U tessera -d $NEW --exit-on-error /tmp/fresh.dump; rm -f /tmp/fresh.dump" </dev/null

    echo "Comparing it with the old one..."
    for t in $(sql "$LIVE" "select tablename from pg_tables where schemaname='public' order by 1"); do
        want=$(sql "$LIVE" "select count(*) from \"$t\"")
        for e in $EMPTY; do if [ "$e" = "$t" ]; then want=0; fi; done
        have=$(sql "$NEW" "select count(*) from \"$t\"")
        [ "$want" = "$have" ] || { echo "Table $t has $have rows, expected $want. Nothing was switched."; exit 1; }
    done
    sql "$NEW" "insert into audit_logs (action, reason, reference) values ('system.fresh-start', 'Practice data set aside before the first real sale', 'practice_$STAMP')"

    swap "tessera_pos_practice_$STAMP" "$NEW"
    echo "Done. The live shop now has:"
    show "$LIVE"
    echo "The practice data is kept as database tessera_pos_practice_$STAMP and in $FILE"
    ;;

undo)
    OLD=$(sql postgres "select datname from pg_database where datname like 'tessera\_pos\_practice\_%' order by 1 desc limit 1")
    [ -n "$OLD" ] || { echo "There is no practice database to put back."; exit 1; }
    echo "Live now:"; show "$LIVE"
    echo "To put back ($OLD):"; show "$OLD"
    confirm "The practice data becomes the live shop again." "UNDO"
    dc stop app >/dev/null 2>&1
    trap 'echo "Starting the app..."; dc start app >/dev/null 2>&1' EXIT
    swap "tessera_pos_undone_$STAMP" "$OLD"
    echo "Done. The clean database is kept as tessera_pos_undone_$STAMP"
    ;;

*)
    echo "Use: sh docker/fresh-start.sh check | run | undo"
    exit 1
    ;;
esac
