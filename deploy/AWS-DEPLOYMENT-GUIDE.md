# tay.co.in: AWS deployment guide (EC2 + RDS + S3/CloudFront + SES)

This guide deploys tay.co.in to AWS in the **Mumbai region (`ap-south-1`)**. It assumes you're comfortable with the
AWS console and a Linux terminal.

```
                    ┌──────────────────────────── Route 53 / your DNS ────────────────────────────┐
                    │  tay.co.in, www.tay.co.in → CloudFront          api.tay.co.in → EC2 (Elastic IP) │
                    └───────────────┬─────────────────────────────────────────────┬────────────────┘
                                    ▼                                             ▼
                     CloudFront (HTTPS, ACM cert)                     EC2 Ubuntu 24.04 (t3.small)
                                    │                                 Nginx :443 (Let's Encrypt)
                                    ▼                                        │
                     S3 bucket  tay-web-prod (private)                       ▼
                     React build (index.html, assets, icons)         Node API :3000 (systemd: tay-api)
                                                                     Worker (tay-worker, optional + Redis)
                                                                        │          │           │
                                                       RDS MySQL 8 ◄────┘          │           └──► Amazon SES (email/OTP)
                                                       (private, tay)              ▼
                                                                         S3 bucket tay-uploads-prod (private)
                                                                         + Google Gemini API (AI)
```

| Piece | AWS service | Notes |
|---|---|---|
| Web app (React) | **S3 + CloudFront** | Static files with HTTPS and CDN |
| API (Node/Fastify) + worker | **EC2** behind Nginx | systemd services, Let's Encrypt TLS |
| Database | **RDS MySQL 8.0 or 8.4** | private, automated backups |
| Uploaded files | **S3** (private) | presigned 1-hour download links |
| Email (OTP, invites) | **SES** (SMTP) | domain must be verified |
| AI | Google Gemini | key goes in the server env file only |

Rough monthly cost (light usage, on-demand pricing):
- EC2 t3.small: about $15
- RDS db.t4g.micro (single-AZ, 20 GB): about $15–20
- S3, CloudFront and SES: a few dollars

Use Multi-AZ RDS and a bigger EC2 instance as usage grows.

Files used by this guide (all in this `deploy/` folder):

| File | Purpose |
|---|---|
| `database/tay_database.sql` | Schema plus the 4 initial accounts, ready for RDS |
| `env/backend.env.example` | Every server setting, documented |
| `nginx/api.tay.co.in.conf` | Nginx reverse proxy with TLS |
| `systemd/tay-api.service`, `systemd/tay-worker.service` | Services |
| `iam/ec2-instance-policy.json` | EC2 role permissions for the uploads bucket |
| `cloudfront/spa-error-responses.json` | Makes app links like `/join/...` work on CloudFront |
| `scripts/deploy-api.sh`, `scripts/deploy-web.sh` | Repeatable deployments |

---

## 0. Before you start

You need:
- An AWS account with admin access.
- Control of the **tay.co.in** DNS, either in Route 53 or at your registrar.
- On your own computer: Git, Node.js 20 or newer, and the AWS CLI v2 (`aws configure` with an IAM user that can
  use S3 and CloudFront).
- Your Gemini API key (an AI Studio key that starts with `AIza`).

### 0.1 Put the code in a private Git repository
The project is not under version control yet. From the project folder (`D:\Projects\Task management`):

```bash
git init
git add .
git commit -m "tay.co.in initial release"
# create an EMPTY private repo on GitHub / Bitbucket, then:
git remote add origin git@github.com:<you>/tay.git
git branch -M main
git push -u origin main
```

`backend/.env` (holding your local DB password and Gemini key), `backend/storage/`, `node_modules/` and
`web/.env.local` are already excluded by `.gitignore`. **Never commit real secrets.**

---

## 1. Network and security groups

Use the default VPC, or your own VPC with public subnets for EC2 and private subnets for RDS. Create two
security groups:

| Security group | Inbound rules |
|---|---|
| `tay-ec2-sg` | 443 (HTTPS) and 80 (HTTP) from `0.0.0.0/0` (and `::/0`); 22 (SSH) **only from your IP** (or use SSM Session Manager and skip 22) |
| `tay-rds-sg` | 3306 **only from `tay-ec2-sg`** (source = the security group, not an IP) |

---

## 2. Database: RDS MySQL 8

### 2.1 Parameter group (do this first)
**RDS → Parameter groups → Create**, family `mysql8.0` (or `mysql8.4`), named `tay-mysql8`. Edit it:

| Parameter | Value | Why |
|---|---|---|
| `log_bin_trust_function_creators` | `1` | **Required.** The schema creates triggers; without this the import fails with ERROR 1419. |
| `character_set_server` | `utf8mb4` | |
| `collation_server` | `utf8mb4_unicode_ci` | |
| `require_secure_transport` | `1` (optional) | Forces TLS; the app uses TLS with `MYSQL_SSL=rds`. |

### 2.2 Create the instance
**RDS → Create database → Standard create**:
- **Engine:** MySQL 8.0 (latest minor) or 8.4.
- **Template:** Production (or Free tier to start).
- **Identifier:** `tay-db`. **Master username:** `admin`. **Password:** a strong one; store it in a password manager.
- **Instance:** `db.t4g.micro` or `db.t4g.small`. **Storage:** 20 GB gp3 with autoscaling on.
- **Connectivity:** your VPC, **Public access: No**, security group `tay-rds-sg`.
- **Additional configuration:**
  - Initial database name: leave empty (the database is created in step 2.3).
  - DB parameter group: `tay-mysql8`.
  - Backups: 7 days.
  - Encryption: on.
  - Deletion protection: on.

Once it's *Available*, note the **endpoint**, e.g. `tay-db.abc123.ap-south-1.rds.amazonaws.com`.
RDS is private, so the import runs **from the EC2 server** (step 4.6).

---

## 3. S3 buckets

### 3.1 Uploads bucket: `tay-uploads-prod`
**S3 → Create bucket**:
- Region `ap-south-1`, name `tay-uploads-prod` (bucket names are global; if it's taken, use another name and
  change it everywhere below).
- **Block all public access: ON**, default encryption SSE-S3, versioning optional (recommended).
- No bucket policy or CORS is needed.

### 3.2 Web bucket: `tay-web-prod`
Same settings: private, Block Public Access ON. CloudFront reads it through Origin Access Control (step 7).

---

## 4. API server: EC2

### 4.1 IAM role for the instance
**IAM → Policies → Create policy → JSON**: paste `iam/ec2-instance-policy.json` and replace `tay-uploads-prod` if
you used another bucket name. Name it `tay-api-s3-uploads`.
**IAM → Roles → Create role** (trusted entity: EC2), attach `tay-api-s3-uploads` and
`AmazonSSMManagedInstanceCore` (optional, for Session Manager). Name it `tay-api-role`.

### 4.2 Launch the instance
**EC2 → Launch instance**:
- Ubuntu Server 24.04 LTS, `t3.small` (2 GB RAM), 20 GB gp3.
- Security group `tay-ec2-sg`; IAM instance profile `tay-api-role`; a key pair if you use SSH.
- **Elastic IP:** allocate one and associate it with the instance.

**DNS:** add an `A` record `api.tay.co.in` → the Elastic IP.

### 4.3 Install the system packages
SSH in (`ssh ubuntu@api.tay.co.in`), then:

```bash
sudo apt update && sudo apt -y upgrade
# Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs nginx certbot python3-certbot-nginx mysql-client git
node -v    # v22.x

# app user and folders
sudo useradd --system --create-home --home-dir /opt/tay --shell /usr/sbin/nologin tay
sudo mkdir -p /etc/tay /var/lib/tay/storage /var/www/certbot
sudo chown -R tay:tay /opt/tay /var/lib/tay
```

### 4.4 Get the code
```bash
# Private repo: add a read-only deploy key for the tay user, or use an HTTPS token.
sudo -u tay -H git clone git@github.com:<you>/tay.git /opt/tay
# (or copy it up from your computer: rsync -az --exclude node_modules --exclude .env ./ ubuntu@api.tay.co.in:/tmp/tay && sudo rsync -a /tmp/tay/ /opt/tay/ && sudo chown -R tay:tay /opt/tay)

cd /opt/tay/backend
sudo -u tay -H npx -y pnpm@11 install --prod --frozen-lockfile
```

### 4.5 Production environment file
```bash
sudo install -m 0640 -o root -g tay /opt/tay/deploy/env/backend.env.example /etc/tay/backend.env
openssl rand -base64 48   # → JWT_SECRET
openssl rand -base64 32   # → FIELD_ENCRYPTION_KEY_BASE64  (BACK THIS UP — e.g. AWS Secrets Manager)
openssl rand -base64 24   # → password for the tay_app database user (step 4.6)
sudo nano /etc/tay/backend.env
```

Fill in at least these values. Every variable is explained in the file.

| Variable | Value |
|---|---|
| `JWT_SECRET` | from `openssl rand -base64 48` |
| `FIELD_ENCRYPTION_KEY_BASE64` | from `openssl rand -base64 32`; **keep a safe copy, it can't be recovered** |
| `MYSQL_HOST` | the RDS endpoint |
| `MYSQL_DATABASE` / `MYSQL_USER` / `MYSQL_PASSWORD` | `tay` / `tay_app` / the password from above |
| `MYSQL_SSL` | `rds` |
| `API_PUBLIC_URL` / `APP_URL` | `https://api.tay.co.in` / `https://tay.co.in` |
| `CORS_ORIGINS` | `https://tay.co.in,https://www.tay.co.in` |
| `STORAGE_DRIVER` / `S3_BUCKET` / `AWS_REGION` | `s3` / `tay-uploads-prod` / `ap-south-1` |
| `GEMINI_API_KEY` | your Gemini key (`AI_PROVIDER=gemini` is already set) |
| `SMTP_*` | filled in at step 6 (until then sign-up OTP emails answer 503; signing in still works) |

> Don't `source` this file in bash: `MAIL_FROM` contains `<` and `>`. systemd reads it correctly.

### 4.6 Create the database and import the SQL file
Copy `deploy/database/tay_database.sql` to the server if it isn't already in `/opt/tay/deploy/database/`.

```bash
RDS=tay-db.abc123.ap-south-1.rds.amazonaws.com    # your endpoint

# 1) database + app user (as the RDS master user)
mysql -h $RDS -u admin -p <<'SQL'
CREATE DATABASE tay CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'tay_app'@'%' IDENTIFIED BY 'PASTE_THE_TAY_APP_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES, TRIGGER, CREATE ROUTINE, ALTER ROUTINE, EXECUTE ON tay.* TO 'tay_app'@'%';
FLUSH PRIVILEGES;
SQL

# 2) schema + the 4 initial accounts
mysql -h $RDS -u admin -p --default-character-set=utf8mb4 tay < /opt/tay/deploy/database/tay_database.sql

# 3) confirm the app agrees the schema is current (expects: "Database is up to date.")
cd /opt/tay/backend
sudo systemd-run --wait --pipe --collect -p User=tay -p WorkingDirectory=/opt/tay/backend \
  -p EnvironmentFile=/etc/tay/backend.env /usr/bin/node src/scripts/migrate.js
```

If step 2 fails with **ERROR 1419**, the parameter group from 2.1 isn't attached or the setting isn't 1. Fix
it, then `DROP DATABASE tay;`, re-create it and import again.

> **Alternative to the SQL file:** import nothing and run the migrations, then the bootstrap seed with passwords
> of your choice. The command is in the comment at the bottom of `env/backend.env.example`.

### 4.7 Start the API
```bash
sudo cp /opt/tay/deploy/systemd/tay-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now tay-api
curl -s http://127.0.0.1:3000/health
# {"status":"ok", ..., "ai":{"provider":"gemini",...}, "email":{"configured":false}, "storage":{"driver":"s3"}}
journalctl -u tay-api -f      # logs (Ctrl+C to exit)
```

### 4.8 Nginx and HTTPS
```bash
# get the certificate first using a temporary HTTP-only site
sudo tee /etc/nginx/conf.d/acme.conf >/dev/null <<'EOF'
server { listen 80; server_name api.tay.co.in; location ^~ /.well-known/acme-challenge/ { root /var/www/certbot; } }
EOF
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/certbot -d api.tay.co.in -m you@tay.co.in --agree-tos -n
sudo certbot install --nginx -d api.tay.co.in --cert-name api.tay.co.in -n || true   # creates options-ssl-nginx.conf & dhparams

# real site
sudo rm /etc/nginx/conf.d/acme.conf
sudo cp /opt/tay/deploy/nginx/api.tay.co.in.conf /etc/nginx/conf.d/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
curl -s https://api.tay.co.in/health
```
Certificates renew automatically (`systemctl list-timers | grep certbot`).

---

## 5. Background worker (optional, recommended)

The worker handles overdue escalation, reminders, carry-forward and morning birthday alerts. It needs Redis.
The simplest setup is Redis on the same EC2 instance:

```bash
sudo apt -y install redis-server
sudo systemctl enable --now redis-server
sudo sed -i 's|^REDIS_URL=.*|REDIS_URL=redis://127.0.0.1:6379|' /etc/tay/backend.env
sudo cp /opt/tay/deploy/systemd/tay-worker.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now tay-worker
sudo systemctl restart tay-api
journalctl -u tay-worker -n 20
```
(Amazon ElastiCache works too: set `REDIS_URL=rediss://<endpoint>:6379`.)

---

## 6. Email: Amazon SES (OTP, password reset, invites)

1. **SES → Identities → Create identity → Domain** `tay.co.in` (region `ap-south-1`) with Easy DKIM.
   Add the 3 DKIM CNAME records to DNS.
2. Add DNS records:
   - SPF: `TXT tay.co.in "v=spf1 include:amazonses.com ~all"` (merge with any existing SPF record).
   - DMARC: `TXT _dmarc.tay.co.in "v=DMARC1; p=quarantine; rua=mailto:dmarc@tay.co.in"`.
3. **Request production access** (SES → Account dashboard). While in the sandbox, SES only delivers to verified
   addresses, so real users would not receive OTPs.
4. **SES → SMTP settings → Create SMTP credentials.** These are not your normal AWS access keys. Put them in
   `/etc/tay/backend.env`:
   ```
   SMTP_HOST=email-smtp.ap-south-1.amazonaws.com
   SMTP_PORT=587
   SMTP_USER=<smtp username>
   SMTP_PASS=<smtp password>
   MAIL_FROM=tay.co.in <no-reply@tay.co.in>
   ```
5. `sudo systemctl restart tay-api`. `/health` should now show `"email":{"configured":true}`.
6. Test: on the site, use **Forgot password** with one of the accounts; the OTP email should arrive.

---

## 7. Web app: S3 + CloudFront

### 7.1 Certificate (must be in us-east-1)
**ACM → switch region to N. Virginia (us-east-1) → Request certificate:** `tay.co.in` and `www.tay.co.in`, DNS
validation. Add the CNAMEs and wait until the status is *Issued*.

### 7.2 Distribution
**CloudFront → Create distribution**:
- **Origin:** the `tay-web-prod` bucket (choose the S3 bucket, **not** the website endpoint). **Origin access:**
  *Origin access control (OAC)*, create one, then apply the bucket policy CloudFront offers.
- **Viewer protocol policy:** Redirect HTTP to HTTPS. **Allowed methods:** GET, HEAD. **Compress:** Yes.
- **Response headers policy:** `Managed-SecurityHeadersPolicy`.
- **Alternate domain names:** `tay.co.in`, `www.tay.co.in`. **Custom SSL certificate:** the one from 7.1.
- **Default root object:** `index.html`.
- **Error pages:** add two custom error responses, 403 → `/index.html` (HTTP 200) and 404 → `/index.html` (HTTP 200),
  TTL 10. See `cloudfront/spa-error-responses.json`. This makes links like `/join/<token>` work.

**DNS:** `tay.co.in` and `www.tay.co.in` → the CloudFront distribution (Route 53 *Alias* records, or a CNAME for
`www` plus your registrar's ALIAS/ANAME for the bare domain).

### 7.3 Build and upload
From your own computer (AWS CLI configured), in the project folder:

```bash
WEB_BUCKET=tay-web-prod CLOUDFRONT_DISTRIBUTION_ID=E1234567890 bash deploy/scripts/deploy-web.sh
```

This builds the React app against `https://api.tay.co.in/api/v1`, uploads it with the right cache headers and
invalidates CloudFront. (On Windows, run it from Git Bash or WSL.)

---

## 8. Go-live checklist

- [ ] `https://api.tay.co.in/health` shows `ai.provider = gemini`, `email.configured = true`, `storage.driver = s3`.
- [ ] `https://tay.co.in` shows the tay.co.in login page and the favicon; `https://tay.co.in/join/anything` shows
      "invalid link" (not a CloudFront error).
- [ ] Sign in with each of the 4 accounts; the admin sees the Admin dashboard.
- [ ] **Change the 4 initial passwords:** sign out, then **Forgot password** with each email. This needs SES and
      real inboxes for `admin@`, `manager@`, `employee@` and `individual@tay.co.in`.
- [ ] Admin → **Organisation & branding**: set your real company name and logo. Admin → **Hierarchy & join link**:
      build your posts and copy the join link.
- [ ] Capture a task by voice and check the review screen shows the **Gemini** badge.
- [ ] Attach a file to a task and open it (tests S3 and the IAM role).
- [ ] Register a new account; the OTP email arrives (tests SES).
- [ ] Replace the placeholder phone number on the Contact page (`web/src/features/static/common.tsx`) and have the
      Terms and Privacy text reviewed. Mention that task text is processed by Google Gemini.

---

## 9. Day-2 operations

| Task | How |
|---|---|
| Deploy a backend update | `git push`, then on EC2: `sudo -E bash /opt/tay/deploy/scripts/deploy-api.sh` (pulls, installs, migrates, restarts, health-checks) |
| Deploy a web update | `bash deploy/scripts/deploy-web.sh` (as in 7.3) |
| Logs | `journalctl -u tay-api -f`, `journalctl -u tay-worker -f`, `/var/log/nginx/api.tay.co.in.*.log` |
| Backups | RDS automated backups (7 days) + manual snapshot before big changes; S3 versioning on `tay-uploads-prod` |
| Monitoring | CloudWatch alarms: EC2 CPU/status check, RDS CPU/free storage/connections; an uptime check on `/health` (e.g. Route 53 health check) |
| Secrets | Keep `/etc/tay/backend.env` mode 0640 root:tay. Back up `FIELD_ENCRYPTION_KEY_BASE64`; never change it once data exists (encrypted fields would become unreadable). |
| Patching | `sudo apt update && sudo apt -y upgrade` monthly; RDS minor upgrades in a maintenance window |
| Gemini usage | Watch usage and billing in Google AI Studio |

---

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Import or migrate fails with **ERROR 1419** | Parameter group `log_bin_trust_function_creators=1` not attached (2.1). Drop and re-create the DB, then import again. |
| API won't start: "Missing or weak …" | A required value in `/etc/tay/backend.env` is empty or weak (JWT secret under 32 chars, all-zero encryption key, no CORS). Check `journalctl -u tay-api -n 50`. |
| `connect ETIMEDOUT` to the DB | `tay-rds-sg` doesn't allow 3306 from `tay-ec2-sg`, or the wrong endpoint. |
| Sign-up/OTP says "Email delivery is not configured" (503) | `SMTP_*` missing; see step 6. "We couldn't send the verification email" means SES rejected it (sandbox, unverified domain or wrong credentials). |
| Browser console shows a CORS error | `CORS_ORIGINS` must exactly match `https://tay.co.in` (plus `https://www.tay.co.in`); restart the API after editing. |
| Refreshing `/app/...` or opening a join link gives AccessDenied XML | CloudFront error pages (403/404 → `/index.html`, 200) are missing (7.2). |
| File upload fails or attachments don't open | IAM role missing or wrong bucket name in the policy; `STORAGE_DRIVER=s3` and `S3_BUCKET` must match. |
| Review screen says "Basic extraction" | Gemini key missing or invalid: check `GEMINI_API_KEY`, then `/health` and `journalctl -u tay-api`. A 403 "project denied" is a Google account issue; create a new key in AI Studio. |
| "Too many attempts" | Rate limit (10 logins per minute per IP and email). Wait a minute. |
