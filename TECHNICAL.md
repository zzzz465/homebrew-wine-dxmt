# Technical Notes

Patches and workarounds applied to make Wine + DXMT work on macOS Apple Silicon.

The release tarball is [Gcenx's Wine Staging build](https://github.com/Gcenx/macOS_Wine_builds) with only the modules below replaced.

## Wine patches (`patches/wine`)

| Patch | Modules | Purpose |
|-------|---------|---------|
| `cw-hack-steam-cef-injection` | kernelbase | From CrossOver via [Gcenx/game-porting-toolkit](https://github.com/Gcenx/game-porting-toolkit). Adds `--in-process-gpu`/`--disable-gpu`/`--no-sandbox` to `steamwebhelper.exe` and other Chromium-based helpers so the Steam UI renders. Not in Gcenx's builds. |
| `proton-mfreadwrite-164af86d` | mfreadwrite | [Proton `164af86d`](https://github.com/ValveSoftware/wine/commit/164af86dd770f975cdff3e09884f14ebc14b856b). VGA/BGA video backgrounds in DJMax/EZ2ON. |
| `dxmt-macdrv-adapter` | winemac.drv | Exports `macdrv_functions`, the table DXMT uses to attach a Metal layer to a window. |
| `winemac-resize-fix` | winemac.drv | Keeps the Metal view the size of its parent. |

## DXMT patches (`patches/dxmt`)

| Patch | Purpose |
|-------|---------|
| `metal-view-frame-sync` | Resizes the content and Metal views with the window, for in-game resolution changes. |
| `ue5-timestamp-calibration` | UE5.6 Development builds assert when a timestamp query stays unset. Can go once [3Shain/dxmt#251](https://github.com/3Shain/dxmt/pull/251) is released. |

## GStreamer

The framework bundled by Gcenx is used as is, except that:

- only the plugins Wine needs are kept. Wine scans all of them on first use, and ~200 plugins stall the first video for almost a minute.
- its MoltenVK is a symlink to Wine's, because two copies in one process clash.

## Environment

Set by the `wine-dxmt` wrapper.

| Variable | Value | Purpose |
|----------|-------|---------|
| `WINEMSYNC` / `WINEESYNC` | `1` / `0` | msync avoids the audio underruns seen with esync |
| `WINE_DO_NOT_CREATE_DXGI_DEVICE_MANAGER` | `1` | DXMT setting |
| `GST_REGISTRY_1_0` | `~/.config/wine-dxmt/gstreamer-registry.x86_64.bin` | registry separate from other GStreamer installs |

## Building

```bash
bun scripts/build.ts
```

To update, change the versions and checksums at the top of the script, then copy the printed version and sha256 into both casks. Patches can apply cleanly and still fail to compile, because Wine reworks winemac.drv often.

Needs llvm-mingw, bison 3, flex and autoconf (MacPorts), meson and ninja (Homebrew), and x86_64 static libraries of LLVM 15. Their locations can be overridden with `LLVM_MINGW`, `GNU_TOOLS` and `LLVM15`. Xcode is not needed: the Metal shaders are taken from the official DXMT release of the same version.
