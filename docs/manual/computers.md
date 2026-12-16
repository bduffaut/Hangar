# Computers

Another computer, such as a gaming PC, can run jobs for Hangar while nobody is using it. You queue
a job from any device, it starts when the computer is free, and it stops within seconds when
someone sits down. A stopped job goes back to the front of the queue. Jobs never run on the server
itself. Only admins can use this.

## How to set up the server

1. On the server, run `sudo hangar-cluster` once. It installs k3s (a small Kubernetes) on the
   server's private address.
2. In the dashboard, open **Settings**, **System**, **Modules**, and turn on **Computers**.

## How to add a computer

1. On Windows, install WSL2 with Ubuntu (`wsl --install -d Ubuntu-24.04` in PowerShell) and, for a
   graphics card, the NVIDIA driver in Windows.
2. Open **Computers**, type a name under **Add a computer**, and press **Add**.
3. Run the command it shows inside Ubuntu. Open the Tailscale link if it asks.
4. On Windows, paste the two lines the setup prints into PowerShell opened as administrator. They
   fetch their scripts straight from your Hangar. The first
   starts a small watcher that says whether the mouse and keyboard are in use; until it runs the
   computer gets no jobs. The second starts Linux with Windows, so the computer comes back by itself
   after a restart.

Run the setup command from your own account with `sudo`, not as root. The terminal runs as that
account.

## How to queue a job

1. Under **Queue a job**, give it a **Name** and an **Image**, like `python:3.13`.
2. Optionally give a **Command**. Files it saves in `/data` stay on that computer until you delete
   the job in Hangar.
3. Pick the cores, memory and whether it needs the graphics card, then press **Queue it**.

A job gets the internet, but not your home network or your other apps. Its log appears when it ends
or is stopped.

## How to leave it working while you are away

1. Set **Days for away mode** and press **Away for 7 days** on the computer.
2. It now takes jobs whatever the mouse does, and Windows is kept from sleeping.
3. Signing in or unlocking the computer ends away mode. So does **I'm back**.

Hangar cannot wake a computer that is off or asleep.

## How to leave your PC for a week

Everything Hangar needs on the PC starts by itself and starts again when it stops: Linux, Tailscale,
the jobs agent, Hangar's agent and the terminal. A few things only you can set, once:

1. Run `keeper.ps1` as the setup says. It starts Linux when Windows starts, before anyone signs in,
   and stops the PC from sleeping while it is plugged in.
2. In the PC's BIOS or UEFI settings, set **Restore on AC power loss** (sometimes called **AC
   back**) to **Power on**, so it starts again after a power cut.
3. Windows Update may restart the PC during the week. That is fine: Linux comes back without anyone
   signing in. To keep restarts to the night, set **Active hours** under **Settings**, **Windows
   Update**, **Advanced options**.
4. Press **Away for 7 days** on the computer, and check its **Health** shows every part running.

Under **Health**, each computer shows when Windows and Linux last started, and a dot for each part:
Tailscale, Jobs, Hangar agent and Terminal. A small ↻ number counts how often a part started again
by itself since Linux started. If Linux does not start with Windows yet, Hangar says so and shows
the command to run.

## Terminal

A terminal opens a shell on the computer, in the browser, from your Mac or your phone. Only admins
can open one, and only when Hangar is open at its Tailscale address. Each session runs in tmux on
the computer, so closing the page, locking your phone or losing signal leaves it running; open it
again to pick up where you were.

Know what this opens: the terminal runs as your Ubuntu account, and on Windows that account can
read and change your Windows files (under `/mnt/c`) and start Windows programs. It is a shell on
the whole PC, and anyone who controls your Hangar server has it too. It is on by default; switching
it off also stops the programs under **Kept running**.

1. On the computer, check **Allow a terminal from Hangar** is on (it is by default).
2. Under **Terminal**, press **Open** beside a session, or type a session name and press **Open
   terminal**.
3. On a phone, the row of keys under the terminal gives you **Ctrl**, **Esc**, **Tab**, the arrows
   and **Paste**. Press **Ctrl**, then a letter, for keys like Ctrl+C.

**End** stops a session and everything running in it. Turning the switch off closes every open
terminal on that computer at once.

## How to keep Claude Code running on your PC

With Claude Code's remote control running on the PC, its sessions show up in the Claude app on your
Mac and phone, and run on the PC's hardware.

1. Install Claude Code in Ubuntu on the PC, open a Hangar terminal on it, run `claude`, then
   `/login` and sign in.
2. Run `claude remote-control` once in the folder you want and answer its two questions, then press
   Ctrl+C.
3. Under **Kept running**, press **Keep Claude Code running**, set the **Folder**, and press **Keep
   it running**.

Hangar starts it in its own session, named `claude`, when the computer starts, and again within
seconds whenever it stops, such as after a long network outage. If it keeps stopping straight away
it shows **Keeps stopping** and waits five minutes between tries; open its session to see why. Any
other long-running program can be kept running the same way with **Another program**.

## How to stop it for a while

Press **Pause** on the computer; **Resume** undoes it. **Remove** takes it out of Hangar. To clean
up the computer too, run `sudo k3s-agent-uninstall.sh` in Ubuntu.
