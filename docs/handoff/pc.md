# Handoff: the Windows PC

For a Claude Code session on Ben's Windows PC, run inside WSL2. Read [CLAUDE.md](../../CLAUDE.md)
and the top of [plan.md](../../plan.md) first, then this file. The Mac has its own note,
[mac.md](mac.md).

## Update (Dec 16)

Computers is built and deployed (D90): follow `docs/manual/computers.md` to add this PC. WSL2 keeps
its default NAT networking, and Tailscale runs inside Ubuntu as its own device. The notes below
that differ from the manual are from before it was built.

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

## Where things stand (Dec 16)

- Everything in the Mac note's "Where things stand" is merged and applies here too.
- **Charter nodes: designed, nothing built.** The PC joins a k3s cluster, and Hangar's `cluster`
  module, which sets that cluster up, is not built yet (Mac note, step 4). The queue and the Queue
  page may land from the Mac first (Mac note, step 6).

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

Start with what does not need the `cluster` module, so the PC is ready the day it lands:

1. **GPU in WSL2.** The NVIDIA driver goes on Windows only; nothing NVIDIA is installed as a
   driver inside Ubuntu (CUDA on WSL uses the Windows driver). Check `nvidia-smi` in Ubuntu. Then
   install the NVIDIA Container Toolkit inside Ubuntu and run a CUDA container that prints
   `nvidia-smi`. Write down the driver, CUDA and toolkit versions in plan.md.
2. **The Windows watcher, as a small tested program.** It reads keyboard and mouse idle time
   (`GetLastInputInfo`), the session's lock and unlock, and whether a full-screen app or game holds
   the GPU, and reports "idle", "in use" or "signed in just now" to WSL2 (a local socket or a small
   file under `\\wsl$`). WSL2 cannot see Windows input, so this part has to run on Windows. Keep
   it tiny and readable: Ben has to trust what runs at startup.
3. **Power and wake.** With Ben: BIOS set to power on after an outage and to keep Wake-on-LAN on,
   the network card's "Wake on magic packet" on, Windows Fast Startup off, and the PC on Ethernet.
   Then wake it from the home server (`wakeonlan <mac address>`) and write down what worked.
4. **Boot without signing in.** A Task Scheduler task "at startup, whether the user is signed in
   or not" that starts the Ubuntu distro, so systemd services come up after a Windows Update
   restart. Test it with a real restart and nobody signing in: `ssh` from the home server into
   WSL2 over Tailscale should answer.

Then, once the `cluster` module is merged, follow "Order of work" in plan.md's Charter nodes
section: the k3s agent joining as a tainted worker over Tailscale, the GPU in k3s (RuntimeClass
`nvidia` and the NVIDIA device plugin; check the plugin version supports WSL2), `hangar-charter`
with cordon and evict, away mode, Wake-on-LAN from the server, `hangar charter check`, and a real
week away with jobs queued from the iPhone.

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
