# homebrew-wine-dxmt

wine + dxmt + steam 설치를 하나로 통합한 brew cask 입니다.  
DJMax, EZ2ON 의 실행이 안되는 버그를 막고, 스팀 설정 및 여러 설정을 미리 넣어둔 스크립트로 보면 됩니다.

자세한 패치 내역은 [TECHNICAL.md](./TECHNICAL.md) 을 참고해주세요.

- wine-staging 11.23 (Gcenx 빌드 + CrossOver CEF 패치 + Proton mfreadwrite 패치)
- dxmt v0.81
- macOS 15 (Sequoia) 이상 필요

## 설치 방법

```bash
# Steam까지 모두 설치 (권장)
brew tap zzzz465/homebrew-wine-dxmt
brew install --cask wine-dxmt-steam

# 이미 Steam이 설치된 경우
brew tap zzzz465/homebrew-wine-dxmt
WINE_DXMT_PREFIX=/path/to/your/steam/prefix brew install --cask wine-dxmt-steam
```

## 사용법

```bash
# Steam 실행
wine-dxmt-steam

# 게임 바로 실행 (예: DJMax)
wine-dxmt-steam -applaunch 960170

# 종료는 일반적으로 스팀의 종료 버튼 (Exit) 을 누르면 됩니다. 안꺼지면 아래 커맨드를 써주세요.
# FYI: 우클릭 후 종료할 경우 재시작됩니다.
wine-dxmt-steam shutdown
```

## 문제 해결

### DJMAX: "보안 프로그램 초기화에 실패하였습니다"

첫 실행 때 XIGNCODE3 가 자체 업데이트(약 12MB)를 받습니다. Wine 에서는 이 과정이 가끔 시작되지 않고, 약 60초 뒤에 이 오류가 표시됩니다.

- 게임을 종료하고 다시 실행해주세요. 여러 번 시도해야 할 수도 있습니다.
- 업데이트가 한 번 끝나면 Steam 을 재시작해도 정상적으로 실행됩니다. 완료되면 `DJMAX RESPECT V_Data/StreamingAssets/Xem/xmag_x64.xem` 파일이 8KB 에서 약 12MB 로 커집니다.
- 다음에 XIGNCODE3 가 업데이트되면 다시 발생할 수 있습니다.

원인은 아직 확정하지 못했고, Wine 의 스레드 타이밍 문제일 가능성이 가장 높습니다. 안티치트를 패치하거나 변경하지 않습니다.

DJMAX RESPECT V v2.823.3148, Wine 11.23, DXMT v0.81, macOS 15.7.7 에서 타이틀 화면까지 확인했습니다.
