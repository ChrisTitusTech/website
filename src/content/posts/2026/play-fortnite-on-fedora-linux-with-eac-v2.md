---
title: "Play Fortnite on Fedora Linux with EAC v2"
date: "2026-12-03"
url: /play-fortnite-on-fedora-linux-with-eac-v2/
categories:
  - "Linux"
tags: []
draft: true
---


Fortnite is finally playable on Linux through Proton. Epic launched its EAC Linux v2 beta on December 2, 2026, and Fedora is among the distributions it has tested. Here is how to approach setup on Fedora, what Secure Boot actually needs to verify, and where NVIDIA users can get stuck.

<!--more-->

## What changed

[Epic's launch announcement](https://onlineservices.epicgames.com/news/eac-linux-v2-brings-fortnite-to-linux-in-beta) confirms that the Windows version runs through Proton and directs players to the Epic Games Launcher. This is a beta, and tournaments are not supported yet.

EAC Linux v2 does **not** install a separate kernel module. It uses Linux's existing security features, eBPF programs, and a systemd service that runs while the protected game is running. You still need a trusted kernel and trusted drivers: changing the anti-cheat implementation does not remove those requirements.

## Start with Fedora and check your hardware

This guide targets a conventional Fedora Workstation installation. Atomic desktops such as Silverblue have a different update workflow; do not apply Workstation package commands to them.

Update Workstation before configuring the game:

```bash
sudo dnf upgrade --refresh
```

Reboot into the updated Fedora kernel. Keep the stock Fedora boot chain and kernel as your starting point.

In your motherboard's UEFI settings, enable Secure Boot, TPM 2.0, and IOMMU. Vendors may call the TPM Intel PTT or AMD fTPM. IOMMU may appear as Intel VT-d or AMD IOMMU; CPU virtualization alone is not the same setting. Consult your hardware manual for the exact names.

Before changing firmware settings, save any disk-encryption recovery information you need. Do not clear the TPM or delete Secure Boot keys as a setup shortcut.

## Secure Boot is only one part of the check

Epic's [technical requirements](https://onlineservices.epicgames.com/news/introducing-easy-anti-cheat-linux-v2) cover the whole boot session:

- A kernel and loaded kernel modules signed with recognized keys.
- Secure Boot with recognized signing keys.
- TPM 2.0 and a measured boot log.
- IOMMU enabled, with passthrough disabled on non-handheld systems.
- Kernel lockdown integrity mode explicitly enabled at boot.
- Kexec explicitly disabled at boot.
- The BPF Linux Security Module enabled and active.

Fedora's Secure Boot CA is on Epic's recognized key list. That does not mean every customized Fedora installation passes. A custom kernel, locally signed module, or incompatible boot configuration can still fail verification.

Open the [official EAC Linux setup guide](https://www.easy.ac/support/articles#linux-setup), expand **Fedora**, and apply its current distribution-specific configuration before installing the game. If your launcher uses Flatpak, expand **If using Flatpak** as well. Those instructions are the authority for the current boot arguments and host integration; avoid substituting an older Wine guide.

**Draft verification note:** The retrieved support page exposed the Fedora and Flatpak headings but omitted their collapsed instructions. The exact Fedora configuration and launcher installation procedure still need to be checked against those sections before this article is published.

## Check the running system

These commands inspect your current boot; they do not configure EAC:

```bash
mokutil --sb-state
cat /sys/kernel/security/lockdown
cat /sys/kernel/security/lsm
cat /proc/cmdline
sysctl kernel.kexec_load_disabled
ls /sys/class/tpm/
```

If `mokutil` is missing on Workstation, install it with `sudo dnf install mokutil`.

Secure Boot should report enabled. The lockdown file marks the active mode with brackets, and the LSM list must include `bpf`. Compare the boot command line and kexec result with the official Fedora instructions after rebooting. A TPM device appearing in sysfs does not by itself prove TPM 2.0 or valid measured boot, and these checks do not certify that EAC will accept the machine.

## NVIDIA and custom signing keys

This is the part to check before spending time downloading Fortnite. A driver can work with Fedora Secure Boot and still fail EAC's stricter trust requirements.

Epic requires out-of-tree modules to be built by an organization and signed with a recognized key. A locally generated Machine Owner Key used for an akmods driver is not automatically recognized. Epic also says every enrolled MOK must be recognized because shim normally trusts those keys for kernel modules, even when they were not used to boot.

Do not assume enrolling your own key solves an EAC rejection. Check your driver's signing source against Epic's requirements. Do not remove an existing MOK without understanding which drivers depend on it, or your graphics and other hardware may stop working.

## Fedora 45 hardware setup: NVIDIA, DisplayLink, and capture cards

Our test machine started with Fedora 45, an RTX 4070 SUPER, NVIDIA 620.70.06 from RPM Fusion, and Secure Boot disabled. The NVIDIA module had a local signing identity. It also used locally built `evdi` for DisplayLink and `sc0710` for a capture card.

Changing only the NVIDIA driver would leave two more out-of-tree modules to address. EAC checks loaded modules beyond the GPU driver.

### Use a matching signed kernel and module set

[Universal Blue's akmods project](https://github.com/ublue-os/akmods) publishes prebuilt modules and cached kernel packages. Its NVIDIA open-module build supports RTX 40-series GPUs. At the time of this setup, the stock Fedora build targeted `7.3.6-300.fc45.x86_64`, but the signed DisplayLink and capture-card builds were available in its **OGC** extra-module image instead.

That required a matching set for `7.3.6-ogc3.1.fc45.x86_64`:

- The OGC kernel repackaged and signed by Universal Blue.
- NVIDIA 620.85.02 open kernel modules and matching NVIDIA userspace libraries.
- Signed `evdi` 1.15.1, `libevdi`, and DisplayLink userspace 6.4.0.
- Signed `sc0710` and its matching support package.

This remains Fedora userspace with an additional kernel. It is a more involved setup than stock Fedora, and should not be presented as a requirement for AMD or Intel graphics systems without these extra devices.

The kernel's signature was checked against Universal Blue's public certificate with `sbverify`; it reported `Signature verification OK`. The extracted `evdi` and `sc0710` modules reported `ublue kernel` as their signer. Module signer text alone does not prove EAC acceptance.

### Replace the local trust path

The machine had an enrolled **Arch Secure Boot** MOK. We exported the existing public certificates for recovery, then queued removal of that key and enrollment of the [Universal Blue certificate](https://github.com/ublue-os/akmods/blob/main/certs/public_key.der).

The certificate's SHA-256 fingerprint was:

```text
4E:5C:68:47:4C:B1:33:FD:89:84:D9:59:97:62:CE:CE:91:00:C3:E6:CD:8A:97:09:AE:AA:BD:85:DD:9E:70:D1
```

Queued MOK changes are not effective immediately. Confirm the enrollment and deletion in MOK Manager during reboot using the temporary password chosen when queuing them. Keep the Fedora certificate enrolled.

### Preserve recovery and verify after reboot

Before changing packages, we saved the package inventory, boot files, repository configuration, enrolled public certificates, and RPM Fusion recovery packages under `/var/lib/eac-driver-migration/`. Existing kernels were preserved. The RPM Fusion NVIDIA akmod source was removed to prevent it from rebuilding a competing locally signed NVIDIA module.

After rebooting into the matching kernel, check:

```bash
uname -r
nvidia-smi
modinfo -F signer nvidia
modinfo -F signer evdi
modinfo -F signer sc0710
mokutil --sb-state
sudo mokutil --list-enrolled
```

The new DisplayLink package uses `displaylink.service`, replacing the former `displaylink-driver.service`. Enable the new unit for boot:

```bash
sudo systemctl enable displaylink.service
```

We rebuilt the OGC boot image after installing its matching NVIDIA module:

```bash
sudo dracut --force --kver 7.3.6-ogc3.1.fc45.x86_64
sudo grubby --set-default /boot/vmlinuz-7.3.6-ogc3.1.fc45.x86_64
```

The first kernel-install attempt ran before the NVIDIA module was in place and logged a missing-module error. The subsequent boot-image rebuild completed successfully. The old DisplayLink service also produced missing-unit messages during replacement; the new service is enabled for the next boot. Local DKMS build attempts reported missing kernel development files, but the signed prebuilt modules do not require local compilation. Automatic rebuilding of the old `sc0710` DKMS source was disabled to avoid replacing the signed module.

Then test every DisplayLink monitor and the capture card.

We temporarily version-locked the kernel and driver packages to prevent a routine update from separating the matched set. These locks also defer kernel security updates: review and update the complete signed set promptly, then revise the locks. GPU firmware was left unlocked.

Prebuilt modules must match the kernel they were built for. Update the kernel, NVIDIA userspace, and signed modules together. Do not assume a normal kernel update will produce a new trusted module through local DKMS or akmods builds.

**Testing status:** Package installation and on-disk signature inspection completed on this machine. Rebooted graphics, DisplayLink, capture-card operation, Secure Boot, and a complete Fortnite match remain unverified. These steps are not yet a fully tested EAC installation recipe.

## Install and launch Fortnite

Once the official Fedora setup is complete, follow the [Epic Games Launcher link in Epic's announcement](https://launcher.epicgames.com/) for the current Linux installation instructions. Sign in to your Epic account and install Fortnite through the launcher. The game itself remains the Windows build running through Proton.

On the first protected launch, Epic says you will be prompted to install its anti-cheat systemd service. Complete that official prompt. Do not download a replacement anti-cheat installer from a forum or run the game launcher as root.

Launch the game and test an ordinary supported match. Reaching the launcher or lobby alone is not evidence that a full match works. Tournament play remains outside the Linux beta's supported scope.

## If EAC rejects the system

Record the exact error, then work through the failed requirement rather than changing several settings at once:

- **Secure Boot or signing error:** Verify the running Fedora kernel, boot chain, loaded modules, and enrolled MOKs.
- **IOMMU error:** Check both firmware settings and the kernel configuration required by the official guide. Remove conflicting passthrough configuration only after understanding its purpose.
- **Lockdown, BPF, or kexec error:** Recheck the Fedora setup instructions and reboot before testing again.
- **Flatpak integration error:** Follow the separate Flatpak section of the official support page.

Epic says a system that fails these requirements receives an error rather than an automatic cheating ban merely for attempting to start the game.

## What this means for Linux gaming

Fortnite's beta is a meaningful change, but it comes with a more constrained boot environment. Stock Fedora signing is a useful foundation; custom kernels and locally signed drivers need closer attention. EAC v2 support also does not automatically enable every other EAC game. Epic plans to open the new implementation to other developers after validating it with Fortnite.
