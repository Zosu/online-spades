# Setting up the server

This takes an Ubuntu VM to a working site. Everything used is free. Replace `your-name.duckdns.org` with your own hostname wherever it appears, and don't commit the real one.

Run the commands on the VM unless a step says otherwise.

## 1. Check what is already there

```bash
lsb_release -ds; uname -m
sudo ss -ltnp | grep -E ':(80|443|3000) '
```

The second command should print nothing. If something already uses port 80 or 443, stop: that program and Caddy can't both have them, so decide how they will share first.

Check that your hostname points at this VM. These two should print the same address:

```bash
curl -4 -s https://ifconfig.me; echo
getent ahostsv4 your-name.duckdns.org | head -1
```

If they differ, correct the address on the DuckDNS website. In Oracle's console, a *reserved* public IP stops the address changing.

## 2. Open the ports

Both of these are needed.

**In Oracle's console:** Networking > Virtual cloud networks > your network > its subnet > security list > Add ingress rules. Add two rules with source `0.0.0.0/0`, protocol TCP and destination ports `80` and `443`. Don't open port 3000.

**On the VM**, whose Ubuntu image blocks them separately:

```bash
sudo iptables -I INPUT 1 -p tcp -m multiport --dports 80,443 -m conntrack --ctstate NEW -j ACCEPT
sudo netfilter-persistent save
```

## 3. Install Node and Caddy

Node must be version 24 or later, at `/usr/bin/node`.

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x -o nodesource.sh
less nodesource.sh        # have a look before running it
sudo bash nodesource.sh
sudo apt install -y nodejs git
node --version
```

Install Caddy from its official repository by following <https://caddyserver.com/docs/install#debian-ubuntu-raspbian>.

## 4. Install the game

```bash
sudo useradd --system --home /var/lib/spades --shell /usr/sbin/nologin spades
sudo git clone https://github.com/OWNER/spades-online.git /opt/spades
cd /opt/spades
sudo deploy/build.sh /opt/spades
```

`build.sh` builds the site as a separate user, `spades-build`, which it creates. Packages from the internet therefore never run their own code as root.

A private repository needs a read-only deploy key: create one with `sudo ssh-keygen -t ed25519`, add the public half under the repository's Settings > Deploy keys, and clone the `git@github.com:` address.

Start it, along with the nightly backup:

```bash
sudo cp deploy/spades.service deploy/spades-backup.service deploy/spades-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now spades spades-backup.timer
curl http://127.0.0.1:3000/healthz
```

The last command prints `ok`.

## 5. Turn on HTTPS

If Caddy already serves something else here, add the block from `deploy/Caddyfile` to its existing file rather than replacing it.

```bash
echo 'SITE_HOST=your-name.duckdns.org' | sudo tee /etc/caddy/spades.env
sudo mkdir -p /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/caddy/spades.env\n' | sudo tee /etc/systemd/system/caddy.service.d/spades.conf
sudo cp /opt/spades/deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl daemon-reload
sudo systemctl restart caddy
```

Open `https://your-name.duckdns.org`. The first visit can take a minute while Caddy gets the certificate. It renews by itself.

Hostnames with certificates appear in public logs, so assume strangers can find the site. They can create their own tables, but can't find yours without its code.

## Updating

The usual way is `npm run release` on your own computer. It checks everything first, then updates the site and checks the result. [Scripts](scripts.md) explains it. To update by hand, on the VM:

```bash
sudo /opt/spades/deploy/update.sh
```

This builds the new version separately, backs up, then switches over. If the new version doesn't start, it goes back to the old one. Games carry on: players see "Reconnecting" for a few seconds and then load the new version.

Changes to the files in `deploy/` ending in `.service` or `.timer` need copying again, as in step 4.

## Automatic security updates

Ubuntu installs its own updates every day, but not Node or Caddy, which come from elsewhere. Add them, along with Tailscale if the VM has it:

```bash
cd /opt/spades
sudo cp deploy/spades-auto-updates /etc/apt/apt.conf.d/
sudo cp deploy/spades-node-check.service deploy/spades-node-check.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now spades-node-check.timer
sudo unattended-upgrade --dry-run -v
```

The last command's "Allowed origins" should include nodesource and caddy. The VM then restarts at 09:00 UTC on days when an update needs it, and the game restarts at 09:10 UTC if Node was updated. To change the times, edit those files.

This doesn't update the packages the game itself uses. Those change only when the project is updated. To see what was installed, look in `/var/log/unattended-upgrades/`.

## Backups

A nightly copy is made in `/var/lib/spades/backups` (newest 7 kept). Pre-update backups made by `deploy/update.sh` use a separate `spades-deploy-` series (newest 5 kept), so frequent updates never push out a week of nightly backups. They are on the same VM, so copy one elsewhere now and then. From your own computer, in PowerShell or any other terminal:

```powershell
npm run pull-backup
```

This streams raw bytes straight to `data/backups/` (ignored by Git) and verifies `PRAGMA integrity_check` locally. (If copying manually with shell redirection instead, use Git Bash, macOS, or Linux — PowerShell and Command Prompt text redirection can corrupt binary files.)

The backup contains everyone's player codes, so keep it private.

To restore one:

```bash
sudo systemctl stop spades
sudo rm -f /var/lib/spades/spades.db-wal /var/lib/spades/spades.db-shm
sudo install -o spades -g spades -m 600 /var/lib/spades/backups/CHOSEN.db /var/lib/spades/spades.db
sudo systemctl start spades
```

## If the VM is on Oracle's Always Free tier

Oracle may reclaim Always Free machines it considers idle. Over 7 days that means 95th-percentile CPU use below 20%, network use below 20% and, on A1 (ARM) machines, memory use below 20%. This game is light enough to count. Keep backups off the VM, and watch for emails from Oracle. See [Oracle's page](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm) for the current rules.

## Adding it to a phone

- **iPhone:** open the site in Safari, tap Share, then Add to Home Screen. The app doesn't share data with Safari, so on first opening choose "I have a player code". Your code is on the Profile page in Safari.
- **Android:** open the site in Chrome, tap the menu, then Add to Home screen or Install app.

## When something is wrong

| Problem | Look at |
|---|---|
| The site doesn't load at all | `sudo systemctl status caddy spades`, then step 2 |
| Certificate errors | `sudo journalctl -u caddy -n 50`; usually a closed port 80 or a wrong DuckDNS address |
| The page loads but says it can't reach the server | `sudo journalctl -u spades -n 50` |
| Something odd happened in a game | The log, described below |
| Is last night's backup there? | `systemctl list-timers spades-backup` and `sudo ls -l /var/lib/spades/backups` |

### The log

To check whole games for illegal plays and wrong scores, run `npm run audit-game` on your own computer. [Scripts](scripts.md) explains it.

The game writes one line for each thing that happens. To watch it live during a game, or look back at one:

```bash
sudo journalctl -u spades -f -o short-iso
sudo journalctl -u spades --since "2 hours ago" | grep table=ABCDE
sudo journalctl -u spades --since today | grep -E 'client-error|refused|silent|Error'
```

Times are the VM's own, which is UTC. The most useful lines:

| Line | Meaning |
|---|---|
| `joined`, `left` | Someone connected or disconnected. `device` is their browser. A `left` with `code=1006` means the connection broke; 1000, 1001 or 1005 means they closed or left the page |
| `silent` | A device stopped answering for 8 seconds and was dropped, such as a locked phone |
| `paused`, `resumed` | The game stopped or carried on. `missing=2:disconnected` is the seat number, counting from 0, and why |
| `host` | Someone else became host |
| `command`, `refused` | What a person did, and why it was refused. `stale` and `not-your-turn` are usually just a double tap |
| `hand-scored`, `game-finished` | Results, in seat or team order |
| `client-error` | The page crashed in someone's browser, with details |
| `limited`, `turned-away`, `flood` | A limit was reached, or someone could not join |
| `log-limited` | One kind of line was repeated so often that the rest were left out for 10 seconds |

The log holds names, table codes and the cards people play, so treat it as private. It never holds player codes, sign-in details, visitors' addresses, or cards still in a hand.
