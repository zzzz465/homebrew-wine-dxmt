# homebrew-wine-dxmt

[한국어 가이드](README.kor.md)

Prepackaged Wine + DXMT + Steam setup for macOS (Apple Silicon).

Bundles patched binaries and automated installation so games like DJMax and EZ2ON work out of the box.

For technical details on patches applied, see [TECHNICAL.md](./TECHNICAL.md).

## What's included

- Wine Staging 11.23 ([Gcenx build](https://github.com/Gcenx/macOS_Wine_builds), including GStreamer and MoltenVK)
- CrossOver CEF injection patch (Steam UI fix)
- Proton mfreadwrite patch (VGA/BGA video background rendering fix)
- DXMT v0.81 (DirectX 11-to-Metal translation) with a Metal view frame sync patch (in-game resolution change fix)

Requires macOS 15 (Sequoia) or later.

## Install

```bash
# install everything including Steam (recommended)
brew tap zzzz465/homebrew-wine-dxmt
brew install --cask wine-dxmt-steam

# if Steam is already installed in an existing prefix
brew tap zzzz465/homebrew-wine-dxmt
WINE_DXMT_PREFIX=/path/to/your/steam/prefix brew install --cask wine-dxmt-steam
```

## Usage

```bash
# launch Steam
wine-dxmt-steam

# launch game directly (eg: DJMax)
wine-dxmt-steam -applaunch 960170

# shutdown — use Steam's Exit button. If that doesn't work:
wine-dxmt-steam shutdown
```

## Troubleshooting

### DJMAX: "보안 프로그램 초기화에 실패하였습니다" (failed to initialize the security program)

On first launch, XIGNCODE3 downloads its own update (about 12 MB). Under Wine this step sometimes never starts, and DJMAX shows this error after about 60 seconds.

- Quit the game and launch it again. It may take a few tries.
- Once the update has finished, the game starts normally, including after restarting Steam. `DJMAX RESPECT V_Data/StreamingAssets/Xem/xmag_x64.xem` grows from 8 KB to about 12 MB when it is done.
- It may come back when XIGNCODE3 is updated again.

The cause is not confirmed. A thread timing issue in Wine is the most likely one. No patch or change to the anti-cheat is involved.

Checked with DJMAX RESPECT V v2.823.3148, Wine 11.23 and DXMT v0.81 on macOS 15.7.7, up to the title screen.
