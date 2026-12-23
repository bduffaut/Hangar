# Computers

Another computer, such as a gaming PC, can run jobs for Hangar while nobody is using it. You queue
a job from any device, it starts when the computer is free, and it stops within seconds when
someone sits down. A stopped job goes back to the front of the queue. Jobs never run on the server
itself, but the server can have a [terminal](#how-to-open-a-terminal-on-the-server) here too. Only
admins can use this.

## How to set up the server

1. On the server, run `sudo hangar-cluster` once. It installs k3s (a small Kubernetes) on the
   server's private address. It's safe to run again: on a cluster set up before December 2026 it
   moves the cluster's ports to the Tailscale address, and puts the old settings back if the
   cluster doesn't come up there.
2. In the dashboard, open **Settings**, **System**, **Modules**, and turn on **Computers**.

## How to add a computer

1. On Windows, install WSL2 with Ubuntu (`wsl --install -d Ubuntu-24.04` in PowerShell) and, for a
   graphics card, the NVIDIA driver in Windows.
2. Open **Computers**, then the **Add a computer** tab. Type a name and press **Add**.
3. Run the command it shows inside **Ubuntu**, not in PowerShell: it is a Linux command. It asks
   for your Ubuntu password. Open the Tailscale link if it shows one.
4. The page notices when the computer connects and shows the last step, with a button that copies
   both lines. On Windows, paste the two lines the setup prints into PowerShell opened as administrator (Start,
   type PowerShell, right-click it, **Run as administrator**). They fetch their scripts straight
   from your Hangar. The first starts a small watcher that says whether the mouse and keyboard are
   in use; until it runs the computer gets no jobs. The second starts Linux with Windows, so the
   computer comes back by itself after a restart.

Run the setup command from your own account with `sudo`, not as root. The terminal runs as that
account. The setup can be run again at any time with the same command: it skips what is already
done.

Docker Desktop's WSL integration works alongside it. The setup removes Docker Desktop's
`/Docker/host` folder link before the jobs agent starts, because the agent refuses to start while
it is there; Docker's own commands do not use it.

## What a computer's state means

Each computer shows one word for what it is doing, and a sentence that says why.

- **Ready for work:** nobody is using it, so it takes the next waiting job.
- **Working:** it is running a job.
- **In use:** someone is at it, so jobs wait. It takes work again after the idle time (10 minutes
  by default) without the mouse or keyboard, unless a game or full-screen app is open. If it says
  the Windows watcher is not running, run the PowerShell line it shows, as administrator.
- **Away mode:** it takes jobs whatever the mouse does, until the date shown.
- **Paused:** you paused it.
- **Setting up:** it talks to Hangar but cannot run jobs yet. Check **Jobs** under **Is everything
  running?**.
- **Offline:** it stopped answering: it is off, asleep or lost its network. Its job went back to
  the queue.
- **Not heard from yet:** the setup command has not run on it.

## What the controls do

- **Away for 7 days** (change the number of days beside it): for leaving the PC. It takes jobs even
  if the mouse moves, and Windows is kept from sleeping. Signing in or unlocking the PC ends it, and
  so does **I'm back**.
- **Pause** stops it taking jobs; a job it is running goes back to the queue. **Resume** undoes it.
- **Remove** takes it out of Hangar. It is under **Health and terminal**, at the bottom of the
  computer's card, with the terminal and the health checks.

The page has three tabs: **Computers** (each computer and its controls), **Jobs** (the queue, and
**Queue a job**) and **Add a computer** (the setup steps).

## How to check a computer works

On the **Jobs** tab, press **Queue a job**, then **Fill in a graphics card test** (or **Fill in a test job** when no
computer has a graphics card), then **Queue it**. The job prints what the computer has; for the
graphics card it runs `nvidia-smi`. Its log opens under **Queue** when it ends. To start it at once
instead of waiting for the computer to be idle, press **Away** on the computer, then **I'm back**.

## How to queue a job

1. On the **Jobs** tab, press **Queue a job**. Give it a **Name** and an **Image**, like `python:3.13`.
2. Optionally give a **Command**. Files it saves in `/data` stay on that computer until you delete
   the job in Hangar.
3. Pick the cores, memory and whether it needs the graphics card, then press **Queue it**.

A job gets the internet, but not your home network or your other apps. Its log appears when it ends
or is stopped, and opens by itself when the job failed. A waiting job says why it waits, such as
which computers are in use.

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
4. Press **Away for 7 days** on the computer, and check **Is everything running?** shows every
   part running.

Under **Health and terminal**, then **Is everything running?**, each computer shows when Windows and Linux last started, and each part with what it is for:
**Tailscale** (the private link to Hangar), **Jobs** (k3s, which runs the jobs), **Hangar agent**
(which says whether someone is using the PC) and **Terminal**. A part in red is not running. It also
counts how often a part started again by itself since Linux started. If Linux does not start with Windows yet, Hangar says so and shows
the command to run.

## Terminal

A terminal opens a shell on the computer, in the browser, from your Mac or your phone. Only admins
can open one, and only when Hangar is open at its Tailscale address. Each session runs in tmux on
the computer, so closing the page, locking your phone or losing signal leaves it running; open it
again to pick up where you were.

Know what this opens: the terminal runs as your Ubuntu account, and on Windows that account can
read and change your Windows files (under `/mnt/c`) and start Windows programs. It is a shell on
the whole PC, and anyone who controls your Hangar server has it too. It is on by default; switching
it off also stops the programs under **Programs kept running**.

1. On the computer, check **Allow a terminal from Hangar** is on (it is by default).
2. Press the terminal button at the top right of the computer's card. It opens your `main` session,
   or the first one running. To pick another, open **Health and terminal** and press **Open** beside
   it, or use the tabs once you are in.
3. On a phone, the terminal fills the screen; the arrow at the top left goes back. The row of keys
   under it gives you **Ctrl**, **Esc**, **Tab**, the arrows and **Select text**. Press **Ctrl**,
   then a letter, for keys like Ctrl+C.

Turning the switch off closes every open terminal on that computer at once.

### How to open a terminal on the server

The computer Hangar runs on can be in the list too, with a terminal and nothing else: it never runs
queued jobs.

1. Turn on **Computers** under **Settings**, **System**, **Modules**.
2. Sign in to the server once, as the account the terminal should use, and run
   `sudo hangar-terminal`.
3. The server appears under **Computers**. Press the terminal button on its card.

Know what this opens: everything that account can do on the server. If it can use `sudo` without a
password, that is the whole server and everything else that runs on it. A Claude Code key that may use
terminals reaches it as well.

Switch **Allow a terminal from Hangar** off to close it for a while. To take it out, run
`sudo hangar-terminal off` on the server. Running `sudo hangar-terminal` again is safe: it brings the
terminal up to date and gives it a new key.

### How to open more tabs and windows

- **New tab** (or Ctrl, Shift and the backtick key) opens another session: `shell-2`, `shell-3` and
  so on. Each keeps running on its own, and its tab says what runs in it.
- **New window** opens a new session in a window of its own, with nothing of the dashboard around
  it, so you can keep several side by side.
- The **x** on a tab ends that session and everything running in it, and asks first. To leave it
  running, close the page instead. `exit` in a shell closes its tab too.
- If the connection drops, Hangar reconnects by itself and the session is where you left it.

### How to copy and paste

- **Copy:** drag over the text, then ⌘C on a Mac. On Windows, Ctrl+C copies while text is selected
  and stops the program otherwise; Ctrl+Shift+C always copies. **Copy** at the top does the same. If
  a program such as Claude Code has the mouse and the drag does nothing, hold **Option** on a Mac
  (**Shift** on Windows) while you drag.
- **Paste:** ⌘V on a Mac, Ctrl+V on Windows, or **Paste** at the top. If the browser does not let
  Hangar read the clipboard, a box opens to paste into.
- **On a phone:** press **Select text**. The screen turns into plain text that your phone's own
  selection handles work on; copy as usual, then press **Done**.
- **From inside a program:** a copy made in tmux's copy mode, or with Claude Code's `/copy`, lands
  on your clipboard too. If the browser wants a tap first, Hangar shows **Copy it**.
- **Shift+Enter** starts a new line in Claude Code, without sending the message.

### How to give Claude Code a picture

Paste it as you would text (⌘V, or Ctrl+V as Claude Code has it on a Mac), drop it on the terminal,
or press **Add image** to pick one. Hangar sends the picture to the computer and pastes its path,
which Claude Code turns into an attached image. Any other file can be dropped the same way, up to
25 MB.

The files are saved on that computer in `~/.hangar/files`, readable only by your account. Hangar
removes files older than 30 days when a new one arrives, so copy what you want to keep.

### How to scroll back

Use the wheel, the trackpad, or a finger on a phone: a flick keeps gliding. It moves as far as your
hand does, through the last 5,000 lines. Scroll to the bottom, or type, to go back to the live screen;
what is printed meanwhile is there when you do.

Programs that fill the screen, such as Claude Code, `less` and `vim`, scroll by themselves.

### How to update the terminal on a computer

Pictures and smooth scrolling need the newest terminal agent on the computer itself. When it is older,
the terminal page says so: press **Update it**. A new tab opens with the command typed in; press
Enter there, and give your Ubuntu password if it asks. The page reconnects after a few seconds. What
runs in your other tabs is not stopped.

## How to keep Claude Code running on your PC

With Claude Code's remote control running on the PC, its sessions show up in the Claude app on your
Mac and phone, and run on the PC's hardware.

1. Install Claude Code in Ubuntu on the PC, open a Hangar terminal on it, run `claude`, then
   `/login` and sign in.
2. Run `claude remote-control` once in the folder you want and answer its two questions, then press
   Ctrl+C.
3. Under **Programs kept running**, press **Keep Claude Code running**, set the **Folder**, and press **Keep
   it running**.

Hangar starts it in its own session, named `claude`, when the computer starts, and again within
seconds whenever it stops, such as after a long network outage. If it keeps stopping straight away
it shows **Keeps stopping** and waits five minutes between tries; open its session to see why. Any
other long-running program can be kept running the same way with **Another program**.

## How to stop it for a while

Press **Pause** on the computer; **Resume** undoes it. **Remove** takes it out of Hangar. To clean
up the computer too, run `sudo k3s-agent-uninstall.sh` in Ubuntu.
