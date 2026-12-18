# Security policy

## Supported versions

Only the latest release receives security fixes. This project is pre-1.0, so a fix ships as a new patch or minor release, not as a backport.

## Reporting a vulnerability

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Please do not open a public issue or pull request for it.

Include the version, the steps to reproduce, and what an attacker gains. You can expect an acknowledgement within a few days. Once a fix is released, the advisory is published and you are credited unless you ask otherwise.

## Scope

The package reads the kernel-reported credentials of a connected UNIX domain socket through a small native addon. Reports about wrong or spoofable credentials, memory safety in the addon, loading a binary from an unexpected path, and failing open instead of returning `null` are in scope.
