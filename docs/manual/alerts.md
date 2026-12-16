# Alerts

Hangar tells you when something needs you. Alerts always show under the bell at the top of the
Control Tower, and can also go to your phone, a chat or email.

## What sends an alert

| Alert                                 | When                                            |
| ------------------------------------- | ----------------------------------------------- |
| **A deploy failed**                   | A build or health check failed.                 |
| **A scheduled job failed**            | A job ended with an error.                      |
| **An app went down** / **is back up** | A running app stopped answering, or came back.  |
| **The disk is nearly full**           | The server's disk is close to full.             |
| **The computer is running hot**       | The processor's temperature stays high.         |
| **A backup did not finish**           | The nightly backup failed.                      |
| **hangar.yml could not be applied**   | The file has a mistake; the last good one runs. |
| **Radar found something**             | A finding at or above the level you chose.      |

Alerts about an app go to its owner. Alerts about the computer itself (the disk, the temperature,
backups) go to every admin.

## How to get alerts on your phone or in a chat

1. Open **Account** and find **Where alerts go**.
2. Press **Add a channel** and paste a **Link or email**: an ntfy topic (like
   `https://ntfy.sh/your-topic`), a Discord or Slack webhook, any address that takes a JSON post, or
   an email address.
3. Under **Send these**, pick which alerts it gets.
4. Press **Send a test** and check it arrived, then **Save**.

Email needs a mail server first; see [below](#how-to-set-up-email).

## Quiet hours

Under **Quiet hours** in **Account**, pick **From** and **Until**. Alerts wait during those hours and
arrive together when they end. They still show under the bell.

## How to set up email

An admin adds a mail server once, under **Settings → System → Email**:

1. Press **Add a mail server**.
2. Fill in the **Mail server** (your provider's SMTP server, like `smtp.fastmail.com`), the
   **Port**, the **Connection** (TLS on 465 or STARTTLS on 587), the **User name** and
   **Password** (most providers want an app password here), and **Send from**.
3. Press **Save**. Then add your email under **Account → Where alerts go** and send a test.
