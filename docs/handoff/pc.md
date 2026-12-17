# Handoff: the Windows PC

For a Claude Code session on Ben's Windows PC, run inside WSL2. Read [CLAUDE.md](../../CLAUDE.md)
and the top of [plan.md](../../plan.md) first, then this file. The Mac has its own note,
[mac.md](mac.md).

## Update (Dec 16)

Computers is built and deployed (D90): follow `docs/manual/computers.md` to add this PC. WSL2 keeps
its default NAT networking, and Tailscale runs inside Ubuntu as its own device. The notes below
that differ from the manual are from before it was built.

## Update (Dec 17)

This PC is added: it joined the cluster as `bens-pc-55284e`, and `plan.md` has what was checked
under "Checked on the real PC". Docker Desktop's WSL integration is on for `pnpm dev`; the setup
works around its `/Docker/host` mount. Next: the watcher and keeper on Windows, then "First tasks"
2 to 6.

## What this machine is for

Two jobs:

1. **A second place to develop Hangar**, the same as the Mac, inside WSL2.
2. **Charter nodes:** the PC as a part-time worker for the home server's cluster. When Ben is not
   using it, it takes jobs from Hangar's queue using its GPU, every CPU core and all the RAM it can
   spare. When he sits down, those jobs stop within seconds and go back to the queue. In away mode
   it keeps working for a week with nobody home, survives Windows Update restarts, and Ben queues
   jobs from his Mac or iPhone over Tailscale. The full design, with the decisions (C1 to C11),
   is the "Charter nodes" section of [plan.md](../../plan.md). On "t3": the plan reads it as k3s.

The finished feature lives in the Control Tower: Settings → Computers, an **Add a computer**
guided setup with one command to run on the PC, every setting editable on the computer's page,
and step-by-step guides (plan C12). The manual steps below are how the first PC gets built and
tested; each one becomes a step of that setup, so note anything that was hard to explain.

## Where things stand (Dec 16, evening)

- Everything in the Mac note's "Where things stand" is merged and applies here too.
- **Charter nodes are built (D90):** the `cluster` module, the queue, the Computers page, the setup
  script (`installer/charter/setup.sh`), the Windows watcher and `hangar-charter`.
- **Terminal, Claude Code and coming back by itself are built (D91):** a terminal in the browser
  (admin only, Tailscale only, each session in tmux), programs kept running such as `claude
remote-control`, a health report on the Computers page, and `keeper.ps1`, which starts WSL with
  Windows before anyone signs in.
- **None of it has run on this PC yet.** Unit tests, a fake agent and CI cover the code. The list
  under "First tasks" is what only this machine can check.

## Set up the PC for development

Windows-side steps are Ben's to do (they change settings on his own computer); a session gives
him the exact steps and checks the result.

1. **WSL2 with Ubuntu 24.04:** `wsl --install -d Ubuntu-24.04` in an admin PowerShell, then
   restart. `wsl --version` should show WSL 2.x.
2. **`%UserProfile%\.wslconfig`**, so WSL2 can use the whole machine (WSL2 takes half the RAM by
   default):

   ```ini
   [wsl2]
   # The PC's RAM minus about 4 GB for Windows, and every logical core
   memory=28GB
   processors=32
   # Never shut the VM down on its own
   vmIdleTimeout=-1
   [general]
   # Nor the Ubuntu distro once no window is open
   instanceIdleTimeout=-1
   [experimental]
   # Hand memory back to Windows when jobs stop
   autoMemoryReclaim=gradual
   ```

   Then `wsl --shutdown` and open Ubuntu again. Check with `free -g` and `nproc`.

3. **systemd inside WSL2:** `/etc/wsl.conf` with `[boot]` and `systemd=true`, then
   `wsl --shutdown`. k3s and the charter agent run as systemd services later.
4. **The toolchain:** clone inside the WSL filesystem, not under `/mnt/c` (much faster), then run
   the setup script, which installs Node 24 with fnm, pnpm and the dependencies:

   ```sh
   mkdir -p ~/code && git clone https://github.com/bduffaut/Hangar.git ~/code/hangar
   cd ~/code/hangar && bash scripts/setup-wsl.sh && source ~/.bashrc
   ```

5. **Docker:** Docker Desktop with WSL integration turned on for Ubuntu, or Docker Engine
   installed inside WSL2. Either works for `pnpm dev`. For charter work later, k3s uses its own
   containerd, not Docker.
6. **Tailscale on Windows**, signed in to Ben's tailnet, with "Run unattended" on so it is up
   before anyone signs in. Mirrored networking gives WSL2 the same address. `ssh
bduffaut@homeserver` from Ubuntu should then work.
7. `pnpm dev`, then `pnpm hangar-admin issue-setup-code` for the first sign-in at
   `http://localhost:5173`.

## Run the checks

The same as on the Mac:

```sh
pnpm lint && pnpm typecheck && pnpm test
pnpm catalog --check
pnpm test:integration > /tmp/int.log 2>&1    # needs pnpm dev
pnpm test:site
pnpm exec prettier --check .
```

For the GPU (step 1 below): `nvidia-smi` inside Ubuntu should list the card.

## First tasks on this machine

Everything below runs on the real PC. Write what you find in plan.md under "What could not be
tested here", and fix what breaks.

1. **Set up from the dashboard.** Follow the Guide's Computers chapter exactly as a new user would:
   WSL2, **Add a computer**, the setup command from Ben's own account with `sudo`, then
   `install-watcher.ps1` and `keeper.ps1` as administrator. Note every step that was unclear.
2. **GPU in WSL2.** The NVIDIA driver goes on Windows only. Check `nvidia-smi` in Ubuntu, then queue
   a CUDA job with the graphics card on and check its log.
3. **The terminal.** From the Mac and from the iPhone, over Tailscale: open a session, run
   something long, close the tab, open it again and see it still running. Check the extra keys
   on the iPhone, then that the page refuses to open on a public address (close code 4405).
4. **Claude Code.** Sign in with `claude` and `/login`, run `claude remote-control` once by hand,
   then **Keep Claude Code running**. Check the session shows in the Claude app on the phone, and
   that it comes back after `tmux kill-session -t claude`.
5. **Coming back by itself.** Restart Windows and do not sign in: within a few minutes the
   computer should show as connected, with every part running under **Health**. Then pull the
   power (with the BIOS set to power on after a power cut) and check again. Check that
   `keeper.ps1`'s S4U task really starts WSL before sign-in on this Windows build; if it does not,
   try `-LogonType Password` in the script and say so in the Guide.
6. **A real week.** Away mode on, jobs queued from the iPhone, a Windows Update restart in the
   middle.
7. **Wake-on-LAN** is still not built (C7). Only needed if the PC is ever allowed to sleep.

## Keep the Guide current

Charter nodes are new things a user does, so they get their own chapter in `docs/manual/` (adding a
computer, away mode, what runs when, taking the PC back) in the same pull request as the feature,
and a place in `frontend/src/lib/guides.test.ts`. Ben asked for full, easy guides for this; the
manual's chapters are the model (D88).

## Safety

- Changes to Windows (BIOS, power plan, Windows Update, Task Scheduler, the firewall) are Ben's to
  make or approve. Give exact steps; don't make them from a script without asking.
- Charter jobs follow the app rules: never privileged, no container runtime socket, no host
  folders beyond the job's kept folder. The GPU is the only device a job gets.
- The PC is never reachable from the internet. Everything goes through the home server over
  Tailscale; the k3s agent dials out.
