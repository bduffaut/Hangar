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
2. Tell WSL not to shut Ubuntu down when you close its window. Put this in
   `%UserProfile%\.wslconfig`, then run `wsl --shutdown`:

   ```ini
   [wsl2]
   vmIdleTimeout=-1

   [general]
   instanceIdleTimeout=-1
   ```

3. Open **Computers**, type a name under **Add a computer**, and press **Add**.
4. Run the command it shows inside Ubuntu. Open the Tailscale link if it asks.
5. On Windows, run the PowerShell command the setup prints, as administrator. It starts a small
   watcher that says whether the mouse and keyboard are in use, and starts Ubuntu again after
   Windows restarts. Until then the computer gets no jobs.

## How to queue a job

1. Under **Queue a job**, give it a **Name** and an **Image**, like `python:3.13`.
2. Optionally give a **Command**. Files it saves in `/data` stay on that computer.
3. Pick the cores, memory and whether it needs the graphics card, then press **Queue it**.

A job gets the internet, but not your home network or your other apps. Its log appears when it ends
or is stopped.

## How to leave it working while you are away

1. Set **Days for away mode** and press **Away for 7 days** on the computer.
2. It now takes jobs whatever the mouse does, and Windows is kept from sleeping.
3. Signing in or unlocking the computer ends away mode. So does **I'm back**.

Hangar cannot wake a computer that is off or asleep.

## How to stop it for a while

Press **Pause** on the computer; **Resume** undoes it. **Remove** takes it out of Hangar. To clean
up the computer too, run `sudo k3s-agent-uninstall.sh` in Ubuntu.
