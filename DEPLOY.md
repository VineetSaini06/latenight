# Putting the site online at nightdaysvideos.xyz

Follow the steps in order. Most of the work is done by two scripts, so you
mostly copy and paste commands.

You'll use two places:
- 🖥️ **Your PC**: Windows PowerShell
- ☁️ **The server**: the remote computer, which you reach through PowerShell with `ssh`

---

## ⚡ Quick way (after steps 1 and 2)

Once you have the server IP and DNS is set, steps 3–5 are one command on your PC 🖥️:

```powershell
powershell -ExecutionPolicy Bypass -File "E:\Streaming Platform\deploy\deploy.ps1" -Ip YOUR_IP
```

It checks your DNS, packs the site, uploads it and runs the setup. Enter the
server's root password when asked (twice), then choose your admin password.
Run the same command again any time to update the site.

---

## Step 1: Rent a server (VPS), about 10 min

1. Pick a VPS host. **Read its "Acceptable Use Policy" first and make sure it
   allows adult content.** Many hosts don't and will shut you down without
   warning. Search for "adult friendly VPS" if you're unsure.
2. Create a server with:
   - **Operating system:** Ubuntu 24.04
   - **Size:** 2 GB RAM or more, and as much disk as your videos need
   - **Login:** choose "password" (simplest) and set a root password
3. When it's created, copy its **IP address** (it looks like `203.0.113.25`).

From here on, replace `YOUR_IP` with that address.

---

## Step 2: Point your domain at the server, about 5 min

> **Your domain uses Cloudflare.** Its DNS is managed at **dash.cloudflare.com**,
> not at the registrar. Make these changes there: open nightdaysvideos.xyz, then **DNS → Records**.
> For both records, click the orange cloud so it turns **grey ("DNS only")**.
> With the orange proxy on, the HTTPS setup can fail and visitors may get
> redirect errors. Cloudflare's free plan also restricts serving large video files.

1. Log in at **dash.cloudflare.com** (or wherever your DNS is managed).
2. Open **DNS settings** (sometimes called "Manage DNS" or "DNS records").
3. Delete any existing `A` records for `@` and `www` (for example, the registrar's
   "parking" page).
4. Add these two records:

   | Type | Name / Host | Value / Points to | TTL |
   |------|-------------|-------------------|-----|
   | A    | `@`         | `YOUR_IP`         | Auto |
   | A    | `www`       | `YOUR_IP`         | Auto |

5. Save. It can take anywhere from 5 minutes to a few hours to start working.
   You can carry on with the next steps in the meantime.

---

## Step 3: Pack the website, 1 min 🖥️

Open **PowerShell** on your PC and run:

```powershell
powershell -ExecutionPolicy Bypass -File "E:\Streaming Platform\deploy\pack.ps1"
```

This creates `E:\Streaming Platform\site.tgz`.

> If you already uploaded real videos on your PC and want them on the server,
> add `-WithData` to the end of that command **for this first time only**.

---

## Step 4: Upload to the server, 1 min+ 🖥️

Still in PowerShell on your PC (replace `YOUR_IP`):

```powershell
scp "E:\Streaming Platform\site.tgz" "E:\Streaming Platform\deploy\setup-server.sh" root@YOUR_IP:/root/
```

- The first time, it asks *"Are you sure you want to continue connecting?"*. Type `yes`.
- Then enter the server's root password. **Nothing appears while you type a
  password. That's normal.** Type it and press Enter.

---

## Step 5: Run the setup script, about 5 min ☁️

Connect to the server:

```powershell
ssh root@YOUR_IP
```

Your prompt changes to something like `root@server:~#`. You're now typing on
the server. Run:

```bash
bash /root/setup-server.sh nightdaysvideos.xyz
```

The script will:
1. Install Node.js, pm2, Caddy and a firewall
2. Unpack the site to `/var/www/velvet`
3. **Ask you for an admin password** (at least 10 characters). Use a
   strong one, not `vin123`. Anyone on the internet can open `/admin` and try
   to guess it.
4. Start the site and set up HTTPS

When you see **✅ Done!**, open:
- **https://nightdaysvideos.xyz**: your website
- **https://nightdaysvideos.xyz/admin**: the admin page (sign in with the password from step 5)

Type `exit` to leave the server.

> If the site doesn't load yet, the DNS from step 2 probably hasn't spread
> yet. Wait a bit and try again. If it says "not secure", wait 1–2 minutes for
> the HTTPS certificate.

---

## Step 6 (only if you used `-WithData`): Remove the sample cards ☁️

If you packed with `-WithData`, the 24 "DEMO" cards came along too. To remove
them:

```bash
ssh root@YOUR_IP
cd /var/www/velvet && npm run unseed && pm2 restart velvet
```

---

## Updating the site later

When the code changes on your PC:

1. 🖥️ Run the pack command from step 3 (**without** `-WithData`, or your live
   videos and database would be overwritten)
2. 🖥️ Run the `scp` command from step 4
3. ☁️ `ssh root@YOUR_IP`, then `bash /root/setup-server.sh nightdaysvideos.xyz`

Your videos, database and admin password on the server are kept.

---

## Handy server commands ☁️

| What | Command |
|------|---------|
| Is the site running? | `pm2 status` |
| See errors / logs | `pm2 logs velvet` (Ctrl+C to exit) |
| Restart the site | `pm2 restart velvet` |
| How much disk is left? | `df -h /` |
| Change admin password | `rm /var/www/velvet/.env.admin` then run the setup script again |

## Backups (do this regularly!)

All your videos and data live in two folders on the server. To copy them to
your PC 🖥️:

```powershell
scp -r root@YOUR_IP:/var/www/velvet/data root@YOUR_IP:/var/www/velvet/uploads "E:\Backups\velvet\"
```

---

## ⚠️ Before you upload real content

The "I'm 18" button is fine for testing, but on a public adult site:
- Many countries and US states now **require real age verification** of visitors.
- You need **proof that every person in every video is an adult and agreed to
  it being published**. In the US, this is a legal record-keeping requirement.
- Expect takedown requests (DMCA). You'll need a contact address and a process
  for removing videos.

Check what applies where you and your visitors live before going public.
