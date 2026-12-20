# 17. Deploying on the Canadian web host (cPanel) with the GoDaddy domain

Written 2026-12-20. The site is a static Astro build (`dist/`), so any host that serves plain files works. Most Canadian hosts (Canadian Web Hosting, HostPapa, WHC, CanSpace, Hostinger CA and others) run cPanel on Apache or LiteSpeed, and this guide assumes that. Vercel (`docs/16`) can keep running in parallel as a preview.

How it works: GitHub builds the site on every push to `main` (`.github/workflows/deploy-host.yml`) and uploads `dist/` to the host over FTPS. Only changed files are uploaded. `public/.htaccess` ships with the build and gives the host the same behaviour as `vercel.json`: HTTPS, `www` to the bare domain, trailing slashes, the nine old-URL redirects, security headers, long caching for `/_astro/`, and the custom 404 page.

## 1. On the host: get FTP details

1. Log in to the host's control panel (cPanel).
2. Open **FTP Accounts**. Either use the main cPanel account, or create a new FTP account whose directory is `public_html`.
3. Note three things: the **FTP server** (often `ftp.yourdomain.com` or the server name the host gave you, such as `server123.hostname.ca`), the **username** (for a new FTP account it looks like `deploy@yourdomain.com`) and the **password**.
4. In **Domains**, make sure the GoDaddy domain is added as the account's primary domain (or as an addon domain, and note its folder).
5. Note the server's **shared IP address** (cPanel home page, right column, "Shared IP Address"). You need it for DNS in step 3.

## 2. In GitHub: add the secrets

In the repository: **Settings > Secrets and variables > Actions > New repository secret**.

| Secret | Value |
|---|---|
| `FTP_SERVER` | the FTP server from step 1 |
| `FTP_USERNAME` | the FTP username |
| `FTP_PASSWORD` | the FTP password |
| `FTP_SERVER_DIR` | optional. Leave it out when you log in with the main cPanel account (the default is `public_html/`). Set it to `./` when the FTP account was created with `public_html` as its own directory. For an addon domain, its folder, for example `public_html/servepointcanada.com/` |

The folder must end with `/`.

Then open **Actions > Deploy to web host > Run workflow** to run the first upload. Later uploads happen by themselves on every merge to `main`. Until the secrets exist, the workflow builds the site and skips the upload, with a note saying so.

If the host does not support FTPS (the upload fails with a TLS error), change `protocol: ftps` to `protocol: ftp` in the workflow.

Before the first upload, delete the host's placeholder files from `public_html` (for example `index.php` or `default.html`), because they can be served before `index.html`.

## 3. At GoDaddy: point the domain to the host

Recommended: keep GoDaddy's DNS and change two records, so anything else on the domain (email in particular) keeps working.

1. GoDaddy > **My Products** > the domain > **DNS** (Manage DNS).
2. Edit the **A** record with name `@`: set its value to the host's shared IP from step 1. Delete any other `@` A records, and any GoDaddy "Forwarding" or "Parked" setting.
3. Edit the **CNAME** record with name `www`: set its value to `@` (or to the bare domain).
4. Leave the **MX** and **TXT** records alone if email runs through GoDaddy, Microsoft 365 or Google.

Alternative: switch GoDaddy's **Nameservers** to the ones the host gives you (for example `ns1.host.ca`, `ns2.host.ca`). Then the host manages all DNS, and any email records must be re-created at the host first.

DNS changes usually take effect within an hour, and can take up to 48 hours. Check with https://dnschecker.org.

## 4. On the host: turn on HTTPS

Once the domain points to the host, open **SSL/TLS Status** (or **Let's Encrypt** / **AutoSSL**) in cPanel and run it for the domain and `www`. The `.htaccess` sends every visitor to HTTPS, so the site shows a certificate error until this is done.

## 5. Launch

1. In GitHub, **Settings > Secrets and variables > Actions > Variables**, add `ALLOW_INDEXING` = `true`, then run the workflow again. Until then every page says `noindex` (see `docs/16` section 2).
2. If the production domain is not `servepointcanada.com`, change `site` in `astro.config.mjs` and the `www` rule comment in `public/.htaccess`.
3. Check: the home page, `/pricing` (redirects to `/pricing/`), `/services/` (redirects to `/process-serving/`), a made-up URL (shows the 404 page), `http://` (redirects to `https://`) and `www.` (redirects to the bare domain).

## 6. The request form (launch blocker on this host too)

The request form was built for Netlify Forms. On a cPanel host the form posts to `/request-service/received/`, the visitor sees the thank-you page, **and the submission is thrown away**. Before launch, pick a handler (`docs/16` section 5): a form service such as Formspree, or a small PHP mail script on the host, since cPanel hosts run PHP. Until then the phone number and email address on the page are the working channels.

## Tested

The `.htaccess` was checked on Apache 2.4 against the real build: redirects, trailing slashes, 404 page, HTTPS and `www` redirects, security headers, `/_astro/` caching, and `_headers` blocked.
