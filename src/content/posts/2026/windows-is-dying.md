---
title: "Windows is dying"
date: "2026-12-12"
url: /windows-is-dying/
image: images/2026-thumbs/windows-is-dying.webp
categories:
  - Windows
  - Linux
tags:
  - Microsoft 365
  - AI
draft: false
---

Remember when people told you to avoid Linux because your sound might quit working? Here's what [Microsoft documented](https://learn.microsoft.com/en-us/windows/release-health/resolved-issues-windows-11-26H2) on Windows 11 26H2.

<!--more-->

- **No sound.** Some USB Audio Class 1.0 devices stopped working after the upgrade. Volume could get stuck at zero. Fixed November 10.
- **No calls.** Your phone paired over Bluetooth, texts came through, and Phone Link couldn't make or receive a call. [Broken December 8, fixed December 11](https://support.microsoft.com/en-us/servicing/os/windows-11/2026/12/kb5143899-windows-11-24h2-25h2-26h2-update).
- **Printing failed.** A single image with zero width or height could keep an entire Word document from printing. [Fixed December 8](https://support.microsoft.com/en-us/servicing/os/windows-11/2026/12/kb5135566-windows-11-24h2-25h2-26h2-security-update).
- **Remote Desktop locked users out.** Standard users could lose access to PCs with Administrator protection enabled. Fixed October 28.
- **Black screen after login.** Some Azure Virtual Desktop users had to start their desktops manually. Fixed October 13.
- **Games and media players crashed** when Windows decoded Dolby Digital audio. Fixed October 13.
- **Valid passwords rejected.** Some PCs using Credential Guard lost their trust relationship with Active Directory. Fixed September 22.
- **SQL Server slowed down** as linked server queries left database connections open. Fixed December 8.

Several of these bugs hit older versions too. So much for sitting out the upgrade.

## Just use the cloud

On [January 22](https://tech.yahoo.com/business/articles/microsoft-down-outage-reported-thousands-210229217.html), Microsoft 365 had trouble processing traffic in North America. Outlook went down for users. On [November 12](https://www.bleepingcomputer.com/news/microsoft/microsoft-says-months-old-bug-caused-global-microsoft-365-outage/), a worldwide outage hit Outlook, Teams and Copilot. It took nearly a day to restore service.

It kept going into December. On [December 11](https://uptimerobot.com/is-it-down/microsoft-365/2026-12-11/), a Microsoft 365 authentication bug (MO1588495) started hitting Windows users at 19:07 UTC, repeatedly prompting them to sign back into Office apps and reactivate licenses. Days later it is still ongoing, with Microsoft not expecting the fix to finish rolling out until December 16. Two days after it started, an [Azure Storage outage](https://arstechnica.com/gadgets/2026/12/microsoft-cloud-reliability-woes-continue-with-11-hour-azure-outage/) ran from 17:20 UTC on December 13 to 04:30 UTC on December 14 (11 hours and 10 minutes), knocking out storage clusters, virtual machines and databases across multiple regions.

Imagine being the IT guy. You can fix a mail server. What do you do when your entire company is waiting on Microsoft to fix theirs?

Then there's the other half of the job. In December, attackers were already exploiting [NemesIIS](https://www.itpro.com/cybersecurity/attackers-are-spraying-the-internet-aggressively-security-agencies-issue-alert-over-critical-microsoft-net-flaw-as-experts-warn-of-active-exploitation), a critical .NET flaw that let them run code remotely on vulnerable IIS web servers. Now you're checking whether someone got in before you patched.

## AI agents give Linux superpowers

Let's go back to that sound problem. On Linux, I'd open a terminal and give an agent one job.

> My USB headset worked yesterday. Compare the last two boot logs, check what PipeWire sees and show me what changed. Don't change anything.

Maybe the headset works fine and HDMI stole the default output. The agent can show me the evidence, suggest one command to switch it back and explain how to undo it.

PowerShell can do plenty of this too. But think about who just gained the most. Yesterday, a new Linux user had to know what PipeWire was to even start looking for an answer.

For years, the best sales pitch for Windows was "I don't want to spend my weekend fixing Linux."

What happens when you spend it fixing Windows?
