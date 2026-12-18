# Spanish Wines & Spirits: setting up their server

How to give **Spanish Wines & Spirits** (main branch: Kobil Imara Daima) their own Tessera POS on the Contabo VPS that already runs Epic Lounge. Allow about an hour. Run every command on the server as the `tessera` user.

Each shop is a separate copy of Tessera with its own folder, database, uploads, image and port. **Nothing here touches Epic Lounge or the demo site**: every command names the Spanish Wines folder or the `tessera-spanish-wines` project.

| | Epic Lounge (live) | Demo site | **Spanish Wines & Spirits** |
| --- | --- | --- | --- |
| Address | pos.tesseratech.co.ke | demo.tesseratech.co.ke | **spanishwines.tesseratech.co.ke** |
| Folder | `/opt/tessera/pos-demo` | `/opt/tessera/demo` | **`/opt/tessera/spanish-wines`** |
| Compose project | `tessera-pos-demo` | `tessera-demo` | **`tessera-spanish-wines`** |
| App port (server only) | 127.0.0.1:8082 | 127.0.0.1:8083 | **127.0.0.1:8084** |
| Local image | `tessera-pos:latest` | `tessera-pos-demo-site:latest` | **`tessera-pos-spanish-wines:latest`** |
| Nightly backups | `~/backups/tessera` | — | **`~/backups/tessera-spanish-wines`** |

> **Important:** In the Spanish Wines folder, always pass `-p tessera-spanish-wines`. A bare `docker compose` or one copied from Epic's notes acts on the wrong shop. Paste only the commands in this sheet.

---

## 0. Before you start

- [ ] The owner has agreed the address. If it is not `spanishwines.tesseratech.co.ke`, replace it everywhere below.
- [ ] You have the client owner's **email address** for their Owner account, and a strong first password (12+ characters). They change it at the first sign-in.
- [ ] Port 8084 is free (this should print nothing):

  ```bash
  ss -ltn | grep -E ':8084\b'
  ```

## 1. Cloudflare: the address

In Cloudflare, for **tesseratech.co.ke**, go to *DNS → Records → Add record*:

- **Type:** `A`
- **Name:** `spanishwines`
- **IPv4:** the VPS address, the same as the `pos` record
- **Proxy status:** *Proxied* (orange cloud), the same as `pos` and `demo`

## 2. The folder

Copy Epic Lounge's folder so the new one gets the code and the same GitHub address. Only the code is copied: the `.env` file, the database and the uploads are not.

```bash
cd /opt/tessera
git clone --quiet /opt/tessera/pos-demo spanish-wines
cd spanish-wines
git remote set-url origin "$(git -C /opt/tessera/pos-demo remote get-url origin)"
git fetch --quiet origin main && git checkout --quiet -B main origin/main && git log --oneline -1
```

**Give it its own project name and image**, so building or updating it never replaces Epic Lounge's image:

```bash
printf 'name: tessera-spanish-wines\nservices:\n  app:\n    image: tessera-pos-spanish-wines:latest\n' > docker-compose.override.yml
cat docker-compose.override.yml
```

## 3. The settings (`.env`)

This writes the file with new random secrets (a database password, an app key and an M-PESA callback token). Then open it and fill in the owner's email and first password:

```bash
umask 077
cat > .env <<EOF
APP_ENV=production
APP_URL=https://spanishwines.tesseratech.co.ke
APP_PORT=127.0.0.1:8084
APP_KEY=base64:$(openssl rand -base64 32)
TESSERA_DEMO=false
TESSERA_OWNER_EMAIL=
TESSERA_OWNER_PASSWORD=
DB_PASSWORD=$(openssl rand -hex 24)
MPESA_DRIVER=manual
MPESA_CALLBACK_TOKEN=$(openssl rand -hex 24)
ETIMS_DRIVER=disabled
EOF
nano .env
```

- **`TESSERA_OWNER_EMAIL` is the shop owner's email, never `support@tesseratech.co.ke`.** If it is support's, the first start makes the support account the Owner, step 5 then turns it into Tessera support, and the shop is left with no Owner (only an Owner can create one). If the owner's email is not known yet, wait for it before step 4.
- Put the password in quotes if it contains `#`, `$` or spaces.
- Keep a copy of `APP_KEY` and `DB_PASSWORD` in your password manager. A backup can only be restored with them.
- `TESSERA_DEMO=false` and `APP_ENV=production` from the very first start mean this shop **never** gets the demo data. There is nothing to reset later, unlike Epic Lounge's go-live.

## 4. Build and start

```bash
docker compose -p tessera-spanish-wines build app        # about 5 minutes
docker compose -p tessera-spanish-wines up -d
docker compose -p tessera-spanish-wines logs -f app       # wait until the migrations finish, then Ctrl+C
docker compose -p tessera-spanish-wines ps                # app "healthy", on 127.0.0.1:8084
curl -s http://127.0.0.1:8084/api/v1/ping; echo          # pong
```

The first start builds a clean shop:

- the roles and menus,
- one branch, **MAIN · Main Branch** (renamed to *Kobil Imara Daima* in the set-up),
- the Owner account from `.env`.

**Then take the owner's password out of the file.** It is only used on the very first start:

```bash
sed -i 's/^TESSERA_OWNER_PASSWORD=.*/TESSERA_OWNER_PASSWORD=/' .env
```

## 5. Your Tessera support account

The same super-user account as at Epic Lounge, `support@tesseratech.co.ke`, but with its own password in this shop. The command prints the first password once:

```bash
docker compose -p tessera-spanish-wines exec -w /var/www/tessera/backend app php artisan tinker --execute="\$p = Illuminate\Support\Str::password(16, symbols: false); \$u = Modules\Auth\Models\User::firstOrCreate(['email' => 'support@tesseratech.co.ke'], ['name' => 'Tessera Support', 'password' => \$p, 'must_change_password' => true]); \$u->syncRoles([Modules\Authorization\Support\Roles::TESSERA_ADMIN]); echo \$u->wasRecentlyCreated ? 'First password: '.\$p.PHP_EOL : 'Already there'.PHP_EOL;"
```

## 6. Nginx: connect the address to the app

Start from Epic Lounge's site file, changing only the address and the port. First look at the file names:

```bash
ls /etc/nginx/sites-available/
```

Epic's file is `pos.tesseratech.co.ke` (if it has another name, use that name in the next command):

```bash
sudo sh -c "sed -e 's/pos\.tesseratech\.co\.ke/spanishwines.tesseratech.co.ke/g' -e 's/127\.0\.0\.1:8082/127.0.0.1:8084/g' /etc/nginx/sites-available/pos.tesseratech.co.ke > /etc/nginx/sites-available/spanishwines.tesseratech.co.ke"
grep -nE 'server_name|proxy_pass|ssl_certificate ' /etc/nginx/sites-available/spanishwines.tesseratech.co.ke
```

The `grep` must show `spanishwines.tesseratech.co.ke` and `127.0.0.1:8084` only, never `8082`. The certificate lines stay as they are: the Cloudflare origin certificate in `/etc/ssl/cloudflare/`. Check that it covers the new address. The output should include `*.tesseratech.co.ke`:

```bash
sudo openssl x509 -noout -ext subjectAltName -in "$(awk '$1=="ssl_certificate"{gsub(";","",$2); print $2; exit}' /etc/nginx/sites-available/spanishwines.tesseratech.co.ke)"
```

If it lists only `pos.tesseratech.co.ke`, make a new origin certificate in Cloudflare (*SSL/TLS → Origin Server*) for `*.tesseratech.co.ke` and `tesseratech.co.ke`, and point the new file at it.

Switch the site on:

```bash
sudo ln -s /etc/nginx/sites-available/spanishwines.tesseratech.co.ke /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

`nginx -t` must say *syntax is ok*. If it does not, nothing is reloaded and Epic Lounge keeps running. Fix the new file and try again.

## 7. Check it

- [ ] https://spanishwines.tesseratech.co.ke/api/v1/ping answers `pong`.
- [ ] https://pos.tesseratech.co.ke still shows **Epic Lounge** (the other shop is untouched).
- [ ] The Spanish Wines login page opens, and `owner@tessera.test` / `password` is **refused**.
- [ ] The client's owner signs in with their email and the first password, then chooses their own. While two-step login is on, they scan the QR code and **write down the 8 recovery codes**.
- [ ] You sign in as `support@tesseratech.co.ke` with the printed password and choose your own.
- [ ] *Inventory → Stock levels* is empty, *Sales* has no sales, and *Administration → Branches* shows only **MAIN · Main Branch**.

> **Note:** Do not use the go-live checklist's test *"the login page no longer says Spanish Wines & Spirits"* here: the demo shop has the same name, and so will this one once its branding is set. Check that `owner@tessera.test` is refused instead.

## 8. Nightly backup

The same backup as Epic Lounge (go-live checklist, section 7), but in its own folder and 15 minutes later:

```bash
mkdir -p ~/bin ~/backups/tessera-spanish-wines && cat > ~/bin/tessera-backup-spanish-wines.sh <<'SH'
#!/bin/sh
# Nightly backup of Spanish Wines & Spirits: database + uploaded files, 14 days kept.
set -e
PROJECT=tessera-spanish-wines
DIR="$HOME/backups/tessera-spanish-wines"
STAMP=$(date +%F-%H%M)
docker exec "$PROJECT-db-1" pg_dump -U tessera -d tessera_pos -Fc > "$DIR/db-$STAMP.dump"
docker run --rm -v "${PROJECT}_app-storage":/data:ro -v "$DIR":/out alpine tar czf "/out/files-$STAMP.tar.gz" -C /data .
find "$DIR" -type f -mtime +14 -delete
SH
chmod 700 ~/bin/tessera-backup-spanish-wines.sh ~/backups/tessera-spanish-wines
~/bin/tessera-backup-spanish-wines.sh && ls -lh ~/backups/tessera-spanish-wines
(crontab -l 2>/dev/null; echo '45 2 * * * $HOME/bin/tessera-backup-spanish-wines.sh >> $HOME/backups/tessera-spanish-wines/backup.log 2>&1') | crontab -
crontab -l
```

`crontab -l` should now show **both** lines: Epic Lounge's at 02:30 and this one at 02:45. As with Epic Lounge, copy the latest `db-*.dump` off the server at least once a week.

## 9. Updates

- **Automatic** (once the GitHub secrets are set, see README *Production deploys*): every push to `main` that passes CI deploys **Epic Lounge first, then Spanish Wines**. Each shop gets its own backup in `~/pos-backups/` (`pos-*` for Epic Lounge, `spanish-wines-*` for this shop). If Epic Lounge's update fails, Spanish Wines is not touched.
- **By hand**, out of trading hours, after a backup:

  ```bash
  cd /opt/tessera/spanish-wines && git pull --ff-only
  docker compose -p tessera-spanish-wines up -d --build app
  ```

## 10. Fresh start after the practice run

If the shop practised on the live till before the first real sale, start it clean the same way as Epic Lounge (go-live checklist, section 8), naming this shop:

```bash
cd /opt/tessera/spanish-wines
PROJECT=tessera-spanish-wines BACKUPS=~/backups/spanish-wines-practice sh docker/fresh-start.sh check
PROJECT=tessera-spanish-wines BACKUPS=~/backups/spanish-wines-practice sh docker/fresh-start.sh run
```

Never run it without `PROJECT=tessera-spanish-wines`: the default is Epic Lounge.

## 11. Loading their product list and counts

From CSV files, as described in README *Loading a shop's product list*. Copy each file in first, then do a dry run (nothing is saved), and add `--commit` only when the dry run is clean:

```bash
cd /opt/tessera/spanish-wines
docker compose -p tessera-spanish-wines cp products.csv app:/tmp/products.csv
docker compose -p tessera-spanish-wines exec -w /var/www/tessera/backend app php artisan catalogue:import-products /tmp/products.csv --user=<owner's email>
docker compose -p tessera-spanish-wines exec -w /var/www/tessera/backend app php artisan catalogue:import-products /tmp/products.csv --user=<owner's email> --commit
```

- **Supplier buying prices:** `purchasing:import-supplier-prices /tmp/prices.csv --supplier="<name>" --user=<owner's email>` (the supplier must exist first).
- **A long opening count sheet:** `inventory:import-count /tmp/count.csv --location="Shop floor" --counter=<storekeeper's email>`, one location at a time. The owner then approves it in *Inventory → Stock counts*.
