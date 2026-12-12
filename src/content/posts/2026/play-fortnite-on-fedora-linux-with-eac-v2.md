---
title: "Play Fortnite on Fedora Linux with EAC v2"
date: "2026-12-03"
url: /play-fortnite-on-fedora-linux-with-eac-v2/
image: images/2026-thumbs/play-fortnite-on-fedora-linux-with-eac-v2.webp
categories:
  - "Linux"
tags: ["Fedora", "Gaming", "NVIDIA", "Secure Boot"]
description: "Set up Fedora 45 with the Universal Blue signing key, a signed OGC kernel, and the boot settings required by EAC v2."
draft: false
---

Fortnite's EAC Linux v2 beta runs the Windows game through Proton. On Fedora Workstation, enroll the Universal Blue signing key first, install the signed Open Gaming Collective (OGC) kernel with the EAC boot arguments, then enable Secure Boot and check the running system.

<!--more-->

These commands target Fedora 45 Workstation on x86_64. Atomic desktops such as Silverblue use a different installation workflow. Before changing the boot configuration, save your disk-encryption recovery information and keep a working Fedora kernel in GRUB. Check the Fedora section of the [official EAC Linux setup guide](https://www.easy.ac/support/articles#linux-setup) for current requirements. If you use a Flatpak launcher, follow the guide's **If using Flatpak** section for host permissions.

## 1. Enroll the Universal Blue signing key

![The MOK workflow: download and verify the public certificate, choose a temporary password in mokutil, confirm enrollment in MOK Manager, then verify after reboot.](/images/2026/eac-mok-enrollment.svg)

[Open the diagram at full size](/images/2026/eac-mok-enrollment.svg).

On an existing Workstation install, run `sudo dnf upgrade --refresh` and reboot into the updated Fedora kernel before starting enrollment.

Download the public certificate from Universal Blue. This is a public signing certificate, not a private key:

```bash
sudo dnf install mokutil openssl
mkdir -p "$HOME/eac-migration"
cd "$HOME/eac-migration"
curl --fail --location \
  https://raw.githubusercontent.com/ublue-os/akmods/main/certs/public_key.der \
  --output ./ublue.der
openssl x509 -inform DER -in ./ublue.der -noout -subject -fingerprint -sha256
```

Our certificate had this SHA-256 fingerprint. Compare the full value with the current upstream certificate; investigate any change before trusting it:

```text
4E:5C:68:47:4C:B1:33:FD:89:84:D9:59:97:62:CE:CE:91:00:C3:E6:CD:8A:97:09:AE:AA:BD:85:DD:9E:70:D1
```

Export existing MOKs before changing them:

```bash
mkdir -p ./mok-before
(cd ./mok-before && sudo mokutil --export)
sudo mokutil --list-enrolled
```

Queue the new certificate:

```bash
sudo mokutil --import ./ublue.der
```

**This is where you set the MOK password.** After any normal sudo authentication, `mokutil` asks for `input password` and `input password again`. Choose a temporary password you can enter using the firmware keyboard layout. It is separate from your Linux login password. Keep it available for the next reboot; do not put it in a command, script, or article screenshot.

Check the pending requests:

```bash
sudo mokutil --list-new
sudo mokutil --list-delete
```

At reboot, the blue **MOK Manager** screen asks you to confirm the queued changes. Choose **Enroll MOK**, inspect the certificate, continue, confirm, and enter the temporary password. Finish enrollment and boot back into Fedora.

After booting, confirm that the key is enrolled before installing the kernel:

```bash
cd "$HOME/eac-migration"
sudo mokutil --test-key ./ublue.der
sudo mokutil --list-enrolled
sudo mokutil --list-new
sudo mokutil --list-delete
```

## 2. Install the signed OGC kernel and add the EAC v2 boot arguments

Universal Blue publishes the signed kernel RPMs in its [akmods image repository](https://github.com/ublue-os/akmods). The Fedora 45 image below is pinned to the build used in this guide. Follow the repository's [image verification instructions](https://github.com/ublue-os/akmods#verification) before installing packages from it. If your machine depends on out-of-tree modules, prepare the matching signed modules before switching kernels. See [Troubleshooting](#troubleshooting) for the driver migration.

```bash
cd "$HOME/eac-migration"
sudo dnf install podman sbsigntools grubby
mkdir -p ogc-kernel
extra_image=ghcr.io/ublue-os/akmods-extra@sha256:58c7e8dada0b9798f218dc60f584e9e55e298ea211085be9c3b6f5c7916d784c
podman pull "$extra_image"
extra_container=$(podman create "$extra_image" /bin/true)
podman cp "$extra_container:/kernel-rpms/." ./ogc-kernel/
podman rm "$extra_container"
sudo dnf --setopt=installonly_limit=0 install ./ogc-kernel/kernel-core-*.rpm \
  ./ogc-kernel/kernel-modules-*.rpm ./ogc-kernel/kernel-7*.rpm
```

Check that the installed kernel is signed by the key enrolled in step 1. Continue once `sbverify` reports `Signature verification OK`.

```bash
kernel=/boot/vmlinuz-7.3.6-ogc3.1.fc45.x86_64
openssl x509 -inform DER -in ./ublue.der -out ./ublue.pem
sudo sbverify --cert ./ublue.pem "$kernel"
```

![The verified trust chain runs from UEFI Secure Boot through Fedora shim and GRUB to the Universal Blue-signed OGC kernel and signed device drivers; EAC also checks TPM measurements, IOMMU, lockdown, kexec, and BPF.](/images/2026/eac-boot-chain.svg)

[Open the diagram at full size](/images/2026/eac-boot-chain.svg).

Back up the selected boot entry before changing it. Apply these arguments to the tested OGC kernel, leaving older kernel entries unchanged:

```bash
sudo cp -a /boot/loader "$HOME/eac-migration/loader-before-eac"
sudo grubby --update-kernel="$kernel" \
  --args="lockdown=integrity sysctl.kernel.kexec_load_disabled=1 iommu.passthrough=0 intel_iommu=on"
sudo grubby --set-default "$kernel"
sudo grubby --info=DEFAULT
```

`lockdown=integrity` restricts kernel tampering. The `sysctl` boot argument disables kexec before userspace starts. `iommu.passthrough=0` selects translated DMA rather than bypassing the IOMMU. These arguments are documented in the [Linux kernel parameter reference](https://docs.kernel.org/admin-guide/kernel-parameters.html).

**Fortnite compatibility requirement:** Include `intel_iommu=on` even on AMD systems. The Intel-specific flag does not configure the AMD IOMMU, but Fortnite still requires it in the kernel command line. Keep the actual AMD IOMMU enabled in firmware and retain `iommu.passthrough=0`; the Intel flag does not replace those settings.

## 3. Enable Secure Boot, reboot, and verify

In UEFI, enable Secure Boot, TPM 2.0, and IOMMU. Firmware may label the TPM as Intel PTT or AMD fTPM and the IOMMU as Intel VT-d or AMD IOMMU. Save the settings and boot the OGC entry. Leave the TPM contents and existing firmware keys intact.

```bash
uname -r
cat /proc/cmdline
mokutil --sb-state
cat /sys/kernel/security/lockdown
sysctl kernel.kexec_load_disabled
cat /sys/kernel/security/lsm
cat /sys/class/tpm/tpm0/tpm_version_major
sudo journalctl -b -k | grep -Ei 'Default domain type|Interrupt remapping'
```

Compare `uname -r` with the OGC release from step 2 and check that all four arguments appear in `/proc/cmdline`. Look for Secure Boot enabled, `[integrity]` in the lockdown output, a kexec value of `1`, and `bpf` in the active LSM list. The TPM should report version `2` and the IOMMU boot log should show a translated default domain.

To inspect measured boot, install `tpm2-tools` and decode the firmware event log:

```bash
sudo tpm2_eventlog /sys/kernel/security/tpm0/binary_bios_measurements
```

Look for the kernel and its arguments in the measured boot log. These checks establish the host configuration. EAC makes its own attestation decision when you launch the game.

## Install and launch Fortnite

Once the official Fedora setup is complete, follow the [Epic Games Launcher link in Epic's announcement](https://launcher.epicgames.com/) for the current Linux installation instructions. Sign in to your Epic account and install Fortnite through the launcher. The game itself remains the Windows build running through Proton.

On the first protected launch, Epic says you will be prompted to install its anti-cheat systemd service. Complete that official prompt. Do not download a replacement anti-cheat installer from a forum or run the game launcher as root.

Launch the game and test an ordinary supported match. Reaching the launcher or lobby alone is not evidence that a full match works. Tournament play remains outside the Linux beta's supported scope.

## What changed

[Epic's launch announcement](https://onlineservices.epicgames.com/news/eac-linux-v2-brings-fortnite-to-linux-in-beta) confirms that the Windows version runs through Proton and directs players to the Epic Games Launcher. This is a beta, and tournaments are not supported yet.

EAC Linux v2 does **not** install a separate kernel module. It uses Linux's existing security features, eBPF programs, and a systemd service that runs while the protected game is running. You still need a trusted kernel and trusted drivers: changing the anti-cheat implementation does not remove those requirements.

## Windows EAC versus Linux EAC v2

[Epic describes](https://onlineservices.epicgames.com/news/introducing-easy-anti-cheat-linux-v2) a Windows kernel driver and a Linux systemd service with eBPF logic. Epic also says the Windows driver starts with the protected game and stops when it exits. Linux is not the only platform where EAC is intended to stop after play.

| Detail | Windows EAC | Linux EAC v2 |
| --- | --- | --- |
| Kernel integration | EAC's own kernel-mode driver | eBPF programs using kernel-provided interfaces; no separate EAC kernel module |
| Execution limits | Kernel-driver APIs and Windows platform protections | BPF verifier, program-type rules, permitted helpers, and attachment points |
| Runtime protection | Driver works with the anti-cheat's other components | Privileged service and eBPF logic, including BPF LSM support |
| Shutdown | Epic says its driver stops when the game exits | Epic says its service stops |
| Privacy conclusion | Driver architecture alone does not establish collection scope | eBPF architecture alone does not establish collection scope |

### What the Windows kernel driver can do

A normal Windows application runs in user mode, with operating-system protections separating it from kernel memory. A kernel-mode driver operates with much greater privilege. [Microsoft's driver documentation](https://learn.microsoft.com/en-us/windows-hardware/drivers/gettingstarted/user-mode-and-kernel-mode) explains that kernel-mode code shares the kernel's address space and is not isolated from the operating system or other kernel drivers. A faulty kernel driver can corrupt kernel data or crash Windows.

That privileged position lets an anti-cheat driver participate in protection and inspection beyond an ordinary application. It does not mean Windows imposes no restrictions, or that EAC uses every capability available to a driver. The exact callbacks, memory inspection, and telemetry used by a particular EAC build cannot be established from the fact that it has a driver.

### How Linux eBPF differs

An eBPF program is loaded through Linux's BPF interfaces rather than installed as an ordinary loadable kernel module. Before accepting it, the [BPF verifier](https://docs.kernel.org/bpf/verifier.html) checks matters such as pointer types, memory-access bounds, initialized data, and permitted function calls. The available context and helpers depend on the program type. This is a defined execution model, rather than giving the program the same general execution freedom as a conventional kernel module.

**eBPF still executes in the kernel.** It is not merely a userspace monitoring application. Its access depends on the hook, program type, permitted operations, and loader privileges. Verification is a program-safety mechanism, not a promise that monitoring is harmless or that no kernel vulnerability can exist.

For access control, Linux exposes **BPF LSM** hooks. These allow privileged software to attach policy to security decisions and, where the hook permits, deny an operation as well as observe it. The [kernel's LSM BPF documentation](https://docs.kernel.org/bpf/prog_lsm.html) shows an example that rejects a memory-protection change. That example explains the mechanism; it is not a claim that EAC uses that exact hook or policy.

Epic specifically describes using BPF LSM to help prevent other processes from reading or writing protected game memory and to monitor for cheating. The signed kernel, measured boot, lockdown, and IOMMU settings support the integrity of that environment. They do not turn the anti-cheat service into an unprivileged application or restrict all its activity to eBPF.

### What stops when Fortnite closes?

Do not infer cleanup solely from a service showing `inactive`. BPF program lifetime depends on references and attachment ownership: some attachments can outlive the process that created them, as the [Linux BPF system-call documentation](https://man7.org/linux/man-pages/man2/bpf.2.html) explains. Compare the relevant programs and attachments before launch, during play, and after exit. Other legitimate software may also use BPF, so an unrelated remaining program is not evidence that EAC stayed active.

Stopping monitoring also does not undo data already collected or transmitted during the session. Establishing collection scope, retention, or whether Linux collects less than Windows would require separate evidence about EAC's implementation and data handling.

## What this means for Linux gaming

Fortnite's beta is a meaningful change, but it comes with a more constrained boot environment. Stock Fedora signing is a useful foundation; custom kernels and locally signed drivers need closer attention. EAC v2 support also does not automatically enable every other EAC game. Epic plans to open the new implementation to other developers after validating it with Fortnite.

## Troubleshooting

### If EAC rejects the system

Record the exact error, then work through the failed requirement rather than changing several settings at once:

- **Secure Boot or signing error:** Verify the running Fedora kernel, boot chain, loaded modules, and enrolled MOKs.
- **IOMMU error:** Check both firmware settings and the kernel configuration required by the official guide. Remove conflicting passthrough configuration only after understanding its purpose.
- **Lockdown, BPF, or kexec error:** Recheck the Fedora setup instructions and reboot before testing again.
- **Flatpak integration error:** Follow the separate Flatpak section of the official support page.

Epic says a system that fails these requirements receives an error rather than an automatic cheating ban merely for attempting to start the game.

### Check the running system

For a quick overview, paste this command into Bash:

```bash
echo -e "Secure Boot: $(mokutil --sb-state 2>/dev/null || bootctl status 2>/dev/null | grep -i 'Secure Boot' | xargs || echo 'Unknown')\nTPM 2.0: $([ -c /dev/tpmrm0 ] && echo 'Present' || echo 'Missing')\nLockdown: $(cat /sys/kernel/security/lockdown 2>/dev/null || echo 'Unavailable')\nSig Enforce: $(cat /sys/module/module/parameters/sig_enforce 2>/dev/null || echo 'N')\nkexec Disabled: $(cat /proc/sys/kernel/kexec_load_disabled 2>/dev/null || echo '0')\nBPF LSM: $(grep -qw bpf /sys/kernel/security/lsm 2>/dev/null && echo 'Active' || echo 'Inactive')\nIOMMU Mode: $(cat /sys/kernel/iommu_groups/0/type 2>/dev/null || echo 'Disabled')"
```

This is a diagnostic summary, not a complete EAC verifier. The TPM line checks for a device, not its version or measured boot. An unavailable file may reflect permissions rather than a missing feature. `Sig Enforce: N` does not by itself mean unsigned modules are permitted: lockdown can enforce module signatures separately. The IOMMU line inspects group 0 only; confirm the boot log too. No shell command here proves that EAC accepts the machine.

### NVIDIA and custom signing keys

This is the part to check before spending time downloading Fortnite. A driver can work with Fedora Secure Boot and still fail EAC's stricter trust requirements.

Epic requires out-of-tree modules to be built by an organization and signed with a recognized key. A locally generated Machine Owner Key used for an akmods driver is not automatically recognized. Epic also says every enrolled MOK must be recognized because shim normally trusts those keys for kernel modules, even when they were not used to boot.

Do not assume enrolling your own key solves an EAC rejection. Check your driver's signing source against Epic's requirements. Do not remove an existing MOK without understanding which drivers depend on it, or your graphics and other hardware may stop working.

### Fedora 45 test hardware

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

### Back up before replacing packages

Keep another way to access the machine and save disk-encryption recovery information. An older kernel alone is not a complete rollback: its NVIDIA module still needs matching userspace libraries.

```bash
mkdir -p "$HOME/eac-migration"
rpm -qa > "$HOME/eac-migration/packages-before.txt"
sudo cp -a /boot/loader "$HOME/eac-migration/loader-before"
sudo cp -a /etc/yum.repos.d "$HOME/eac-migration/repos-before"
sudo cp -a /etc/dracut.conf.d "$HOME/eac-migration/dracut-before"
mkdir -p "$HOME/eac-migration/rpmfusion-recovery"
dnf download --resolve --alldeps --destdir="$HOME/eac-migration/rpmfusion-recovery" \
  xorg-x11-drv-nvidia akmod-nvidia xorg-x11-drv-nvidia-cuda \
  xorg-x11-drv-nvidia-libs.i686
```

The download command saves the repository's available recovery versions, which may differ from the currently installed version. Review that inventory before relying on it. Keep the old kernel entries and don't remove the working driver until the replacement packages are ready.

### Download the signed OGC package set

These are the exact immutable Universal Blue image digests used for this setup. They are a historical working set, not a command to install the newest kernel indefinitely. Check upstream for a newer matching signed set when following this later.

```bash
sudo dnf install podman skopeo mokutil sbsigntools
mkdir -p "$HOME/eac-migration/ogc-nvidia" "$HOME/eac-migration/ogc-extra" \
  "$HOME/eac-migration/ogc-kernel"
cd "$HOME/eac-migration"

nvidia_image=ghcr.io/ublue-os/akmods-nvidia-open@sha256:c4ebd60246cc68f5767731fe3e6522766d6e5a2ff4d28cd2a3e4a3989cb27027
extra_image=ghcr.io/ublue-os/akmods-extra@sha256:58c7e8dada0b9798f218dc60f584e9e55e298ea211085be9c3b6f5c7916d784c
podman pull "$nvidia_image"
podman pull "$extra_image"
nvidia_container=$(podman create "$nvidia_image" /bin/true)
extra_container=$(podman create "$extra_image" /bin/true)
podman cp "$nvidia_container:/rpms/." ./ogc-nvidia/
podman cp "$extra_container:/rpms/." ./ogc-extra/
podman cp "$extra_container:/kernel-rpms/." ./ogc-kernel/
podman rm "$nvidia_container" "$extra_container"
```

The containers are only used to extract RPMs; no image code is started. A digest pins downloaded bytes, while provenance and signing-key trust still need verification. Universal Blue documents its image-signature verification in the [akmods README](https://github.com/ublue-os/akmods#verification). Inspect package names, versions, and dependencies before installation:

```bash
rpm -qp --queryformat '%{NAME} %{VERSION}-%{RELEASE}.%{ARCH}\n' \
  ./ogc-kernel/*.rpm ./ogc-nvidia/kmods/*.rpm
```

The open NVIDIA build fits this RTX 4070 SUPER. Do not use it blindly for older GPUs: check Universal Blue's hardware support list first.

### Replace RPM Fusion NVIDIA and install OGC

The NVIDIA userspace RPMs come from the same image as the signed module. Keep their versions together. We enabled negativo17's NVIDIA repository only for dependencies such as `nvidia-driver-selinux`:

```bash
curl --fail --location https://negativo17.org/repos/fedora-nvidia.repo \
  --output ./fedora-nvidia.repo
sed 's/^enabled=1/enabled=0/' ./fedora-nvidia.repo > ./eac-fedora-nvidia.repo
sudo install -m 644 ./eac-fedora-nvidia.repo /etc/yum.repos.d/eac-fedora-nvidia.repo
```

Review the transaction first. On this computer, switching packages removed the RPM Fusion `xorg-x11-drv-nvidia` stack and installed the matching `nvidia-driver` packages. `--allowerasing` can remove conflicts, so read every removal rather than accepting an unexpected desktop or application removal.

```bash
sudo dnf --enable-repo=fedora-nvidia --setopt=installonly_limit=0 \
  install --assumeno --allowerasing \
  ./ogc-kernel/kernel-core-*.rpm \
  ./ogc-kernel/kernel-modules-*.rpm \
  ./ogc-kernel/kernel-7*.rpm \
  ./ogc-nvidia/nvidia/*.rpm \
  ./ogc-nvidia/kmods/*.rpm
```

Once the preview matches the intended replacement, repeat that command without `--assumeno` and confirm interactively. `installonly_limit=0` preserves the old kernels during this transaction; check `/boot` has enough space first.

If you already installed Universal Blue's stock-Fedora NVIDIA kmod as an intermediate step, its RPM may have the same name and version as the OGC build despite containing modules for a different kernel. An ordinary install can skip it as already installed. Replace that intermediate package explicitly:

```bash
sudo dnf --setopt=installonly_limit=0 reinstall ./ogc-nvidia/kmods/*.rpm
```

After the replacement succeeds, remove the competing local NVIDIA build source:

```bash
sudo dnf --setopt=installonly_limit=0 remove --no-autoremove \
  akmod-nvidia xorg-x11-drv-nvidia-kmodsrc
```

### Keep DisplayLink and the capture card working

This machine also needed signed `evdi` and `sc0710` modules. Skip this section if you do not use those devices. The OGC extra image contains other drivers too; install only the ones you need.

```bash
sudo dnf --setopt=installonly_limit=0 install --assumeno \
  ./ogc-extra/kmods/kmod-evdi*.rpm \
  ./ogc-extra/kmods/kmod-sc0710*.rpm \
  ./ogc-extra/extra/libevdi*.rpm \
  ./ogc-extra/extra/displaylink*.rpm \
  ./ogc-extra/extra/sc0710*.rpm
```

Review, then repeat without `--assumeno`. DisplayLink 6.4.0 replaced our older DKMS-based package and changed its service name:

```bash
sudo systemctl enable displaylink.service
```

The old `sc0710` DKMS source was still registered. We retained it for recovery but disabled automatic rebuilding so it would not replace the signed module. If you have that same old DKMS setup, back up any existing override before setting:

```bash
sudo mkdir -p /etc/dkms
sudoedit /etc/dkms/sc0710.conf
```

```text
AUTOINSTALL="no"
```

A local DKMS build is not a substitute for a module signed by a recognized organization. Missing development-file errors from the old build hook do not mean the new prebuilt module needs compiling; verify the installed module instead.

### An unrecognized MOK remains enrolled

Our computer also had an **Arch Secure Boot** MOK. EAC requires all MOKs to be recognized, so we queued removal of that specific certificate after replacing the drivers. Inspect each exported file to identify yours:

```bash
openssl x509 -inform DER -in ./mok-before/MOK-0001.der -noout -subject -fingerprint -sha256
```

The filename is an example, not a fixed identity. Only after identifying the unwanted certificate and checking its dependents, run `sudo mokutil --delete` with that file's actual path. It asks for a confirmation password too. We used the same temporary password for both requests. Keep Fedora's certificate; do not use a blanket MOK reset.

Confirm the queued deletion in MOK Manager on reboot. Check the enrolled keys and pending requests again as in step 1.

### NVIDIA modules missing from the boot image

Check the installed module identities too:

```bash
modinfo -k 7.3.6-ogc3.1.fc45.x86_64 -F signer nvidia
modinfo -k 7.3.6-ogc3.1.fc45.x86_64 -F signer evdi
modinfo -k 7.3.6-ogc3.1.fc45.x86_64 -F signer sc0710
```

All three reported `ublue kernel`. Signer text is useful inspection evidence; successful loading with Secure Boot enforced is the stronger runtime check.

The NVIDIA package omitted its modules from the initramfs by default. We used this user-owned override, after backing up any existing file at that path:

```bash
sudoedit /etc/dracut.conf.d/99-eac-nvidia.conf
```

```text
omit_drivers=""
force_drivers+=" nvidia nvidia_drm nvidia_modeset nvidia_uvm "
```

Clearing `omit_drivers` also clears other earlier driver omissions; inspect your existing dracut configuration before copying this override. Build the image only after the matching NVIDIA kmod is installed:

```bash
sudo dracut --force --kver 7.3.6-ogc3.1.fc45.x86_64
sudo grubby --set-default /boot/vmlinuz-7.3.6-ogc3.1.fc45.x86_64
```

We initially hit a missing-NVIDIA-module error when the kernel install ran before its matching module was installed. Reinstalling the correct OGC kmod and rebuilding the initramfs resolved it.

Our AMD system already had IOMMU enabled in firmware and BPF in its active LSM list, so no replacement `lsm=` list was needed. Other hardware or kernels may need additional configuration; these arguments cannot enable missing firmware features.

First boot the signed OGC set with Secure Boot still off if you are migrating from a working unsigned setup. Confirm NVIDIA, DisplayLink, and capture work. Then reboot into UEFI, enable Secure Boot, and boot the same OGC entry. Keep TPM 2.0 and IOMMU enabled. Do not clear the TPM or reset firmware keys.

### What passed on this computer

After the Secure Boot reboot, these checks passed:

| Check | Observed result |
| --- | --- |
| Running kernel | `7.3.6-ogc3.1.fc45.x86_64` |
| Secure Boot | Enabled |
| Lockdown | `none [integrity] confidentiality` |
| Kexec | `kernel.kexec_load_disabled = 1` |
| Active LSMs | Includes `bpf` |
| TPM | Version 2; measured boot log records the kernel and arguments |
| IOMMU | Translated domain; interrupt remapping enabled |
| NVIDIA | RTX 4070 SUPER, driver 620.85.02 |
| DisplayLink | `evdi` loaded; `displaylink.service` running |
| Capture card | `sc0710` loaded; capture sessions logged without overruns |
| MOKs | Fedora and Universal Blue |

Use these commands after your own reboot:

```bash
uname -r
mokutil --sb-state
cat /sys/kernel/security/lockdown
cat /sys/kernel/security/lsm
sysctl kernel.kexec_load_disabled
cat /sys/class/tpm/tpm0/tpm_version_major
nvidia-smi
systemctl status displaylink.service
sudo journalctl -b -k | rg 'Default domain type|Interrupt remapping'
```

These results verify host configuration, not EAC's final attestation decision. The EAC shutdown behavior was observed on this machine: its monitoring hooks were removed when Fortnite closed, but a complete Fortnite match remains unverified.

### Monitor layout and Wi-Fi after switching kernels

Our dwm-titus layout reset after the driver change. We restored its saved display profile before positioning the DisplayLink Elgato output. This returned DP-0 to primary at 2560x1440 and 164.83 Hz, with HDMI above it and Elgato to its right. The layout persisted after reboot. This is a desktop configuration fix, not an EAC requirement.

The Intel AX210 also reported missing `iwlwifi-ty-a0-gf-a0-89.ucode`. Fedora provides it in a separate package:

```bash
sudo dnf install iwlwifi-mvm-firmware
```

The package was installed and the requested firmware file is present. Wi-Fi still needs a driver reload or reboot to verify it starts; Ethernet was working throughout.

### Updates and recovery

Prebuilt modules must match the kernel. We temporarily version-locked the kernel and driver packages so normal updates could not separate the working set. GPU firmware remained unlocked. These locks defer security fixes too: review new signed builds promptly, replace the complete matched set, and revise the locks rather than leaving this snapshot pinned indefinitely.

Before resuming normal updates, create the locks. [DNF5 versionlock](https://dnf5.readthedocs.io/en/latest/commands/versionlock.8.html) prefers installed versions when resolving a package name. Filter out uninstalled optional packages so it does not lock a repository version instead. These commands add locks without clearing existing rules. Inspect the initial list first: if any managed package name below already has custom ranges or exclusions, back up `/etc/dnf/versionlock.toml` and reconcile those rules before continuing. Adding a precise version does not override a broader existing allowance. Do not apply this generic procedure over custom rules without preserving their intent:

```bash
cd "$HOME/eac-migration"
sudo dnf versionlock list

eac_packages=()
for package in \
  kernel kernel-core kernel-modules kernel-modules-core kernel-modules-extra \
  nvidia-driver nvidia-driver-common nvidia-driver-libs nvidia-driver-cuda \
  nvidia-driver-cuda-libs nvidia-driver-selinux nvidia-kmod-common \
  nvidia-modprobe nvidia-persistenced nvidia-settings nvidia-libXNVCtrl \
  nvidia-xconfig libnvidia-fbc xorg-x11-nvidia kmod-nvidia \
  kmod-evdi libevdi displaylink kmod-sc0710 sc0710; do
  if rpm -q "$package" >/dev/null 2>&1; then
    eac_packages+=("$package")
  fi
done
printf '%s\n' "${eac_packages[@]}" > ./locked-packages.txt
sudo dnf versionlock add "${eac_packages[@]}"
sudo dnf versionlock list
```

Check the final list includes the installed OGC kernel, matching NVIDIA libraries and module, and any optional drivers you installed. `nvidia-gpu-firmware` is deliberately absent from this list. Keep `locked-packages.txt` as the package-name manifest for this setup.

When a newer complete signed set is available, download and inspect it first. Extract each new set into a fresh, empty staging directory, not the original `ogc-*` directories. Keep the previous RPMs separately for recovery. Adapt the working directory in the download and installation blocks to that new staging directory so their `./ogc-*` globs match only the new set; never combine old and new RPMs in an installation directory. Keep `locked-packages.txt` in the original migration directory. Then remove locks only for the names in this manifest, preserving rules for other packages. `versionlock delete` removes every rule for each named package, including exclusions. If you maintain custom rules for those same names, preserve and reconcile them explicitly rather than using this generic deletion step:

```bash
cd "$HOME/eac-migration"
mapfile -t eac_packages < ./locked-packages.txt
sudo dnf versionlock delete "${eac_packages[@]}"
```

Do not run an ordinary system upgrade while this set is unlocked. Return to the fresh staging directory before running the installation commands. Install the reviewed matching kernel, NVIDIA userspace, and required signed modules together using the installation steps above with the new artifacts. Adjust kernel-version paths, verify signatures, rebuild the initramfs, and select the new kernel. Repeat the lock-creation block immediately after installation to pin the newly installed versions, then reboot and repeat the host and hardware checks. Never pin a partially updated combination. If any required optional-driver installation fails, either complete that installation or restore the entire previous matched kernel, NVIDIA, and device-driver set before adding locks and resuming other updates. Verify the final lock list contains only the intended allowances for managed names; a leftover broad range can defeat the pin. Never use `versionlock clear` for this procedure; it would remove unrelated protections too.

If boot fails, an older entry remains available in GRUB, but restoring the old NVIDIA stack may also require the cached RPM Fusion packages and disabling Secure Boot for locally signed modules. Review a recovery `dnf install --allowerasing` transaction before accepting it. Our backups were saved under `/var/lib/eac-driver-migration/`; the reader commands above use `$HOME/eac-migration/`. The full rollback has not been tested.
