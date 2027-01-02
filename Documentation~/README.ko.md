# Dynamic Fire 사용법

[English](../README.md)

기존 메시 위에서 불꽃과 연기, 불티, 그을음을 표현하는 Unity 6.3 URP 패키지입니다. 불 소리도 코드에서 생성합니다.

![장작 끝에서 옆 나무로 번지는 불](Hearth.jpg)

*1.0.0 버전을 Unity 6000.3.28f1, URP 17.3, Windows D3D12에서 촬영한 모습입니다. 조명이 있는 바닥에 예제를 놓고 High로 촬영했습니다. 1.1.0부터는 불꽃과 연기, 그을음의 모습이 다릅니다. 기본 설정은 Balanced입니다.*

## 설치와 미리보기

Unity가 Git을 실행할 수 있는 환경에서 **Window → Package Management → Package Manager**를 엽니다. **+ → Install package from git URL**을 누르고 아래 주소를 붙여 넣으세요.

```text
https://github.com/Nayatrei/DynamicFire.git#v1.1.0
```

1. Mesh Renderer나 Skinned Mesh Renderer가 있는 오브젝트 또는 그 부모에 **Genesis → Dynamic Fire**를 추가합니다.
2. **Burn**을 0에서 1로 올리면 불이 커집니다. 0으로 내리면 원래 표면으로 돌아옵니다. 미리보기는 피해를 주거나 다른 오브젝트를 점화하지 않습니다.
3. 나무와 금속이 잘못 구분되면 **Material**을 직접 지정합니다. **Detail**에서 불길 높이, 연기, 불티, 빛 번짐, 탄화, 바람에 흔들리는 정도, 색상, 조명과 소리를 조절합니다. **Near Smoke Fade**를 높이면 카메라 바로 앞의 연기가 옅어집니다.
4. 패키지 **Samples**에서 **Timber hearth**를 불러옵니다. 조명이 있는 씬의 원점에 빈 오브젝트를 두고 **Genesis → Samples → Timber Hearth**를 추가하세요. 약 3m 거리에서 원점을 바라보도록 카메라를 맞추고 Play를 누르면 장작 여섯 개의 발화와 소화, 복원이 11초마다 반복됩니다.

## 게임에 연결하기

- **TryIgnite**에 월드 접점과 반경, 발화원 콜라이더를 전달합니다. 불은 접점에서 갈래로 나뉘어 번지고, 옆보다 위로 더 빨리 오릅니다. 일반 메시에서는 **Spread Seconds**가 불이 번지는 시간을 정합니다. 트리거에는 **Fire Igniter**를 사용할 수 있습니다.
- **Extinguish**를 부르면 열은 바로 0이 되고, 불꽃은 **Quench Seconds** 동안 사그라듭니다. 탄 흔적은 탄 자리에 남고, 다시 불이 닿으면 그곳에서 새로 번집니다. **ResetFire**는 깨끗한 표면으로 되돌립니다. 플레이 중 메시나 재질을 교체했다면 **Refresh**를 호출합니다.
- **FireSpread**는 지면의 연료와 수분을 계산합니다. 일정한 시간 간격으로 **Step**을 호출하세요. 권장 간격은 0.1초, 허용 최대 간격은 0.25초입니다. **Wet**은 해당 지점 주변에 물을 더합니다. 물은 쌓이고, 타던 칸은 **FireSpread.Douse**(0.3)에 이르면 꺼집니다.
- **FireFront**는 지면에 불길과 재를 그리고 **Firebrands**는 바람에 날리는 불씨를 최대 160개까지 추적합니다. 불씨가 처음 닿은 콜라이더가 발화할지는 호출 측에서 결정합니다. **FireField**는 여러 열원과 이동하는 표면에 맞춰 불을 그립니다. 사용이 끝난 후 각 렌더러와 불씨 시뮬레이션의 **Dispose**를 호출하세요.
- 피해와 파괴는 게임에서 처리합니다. 물리 오브젝트의 현재 상태는 **Follow**, **FollowDebris**, **ReleaseSurface**로 연결할 수 있습니다. [충돌과 지면 확산 예제](../README.md#start-from-a-hit)를 참고하세요.

## 확인할 조건

Unity 6000.3과 URP 17.3을 기준으로 합니다. 불을 그리는 동안 패키지가 깊이 텍스처를 직접 요청하므로 **Depth Texture**를 켜지 않아도 됩니다. 프로젝트에서 깊이를 따로 준비한다면 **DynamicFire.RequestDepthTexture**를 false로 두세요. 컴퓨트 셰이더, 쓰기 가능한 3D 텍스처와 픽셀 셰이더의 임의 쓰기가 필요합니다. **DynamicFire.Supported**로 지원 여부를 확인할 수 있습니다. 여러 개를 함께 쓸 때는 Low부터 시작하세요. 불 하나가 쓰는 그래픽 메모리는 Low 약 0.8MiB, Balanced 3.0MiB, High 9.1MiB이고, 모든 불이 함께 쓰는 2MiB가 따로 있습니다.

카메라에 보이지 않는 불은 계산을 멈췄다가 다시 보일 때 따라잡습니다. 스크립트로 직접 렌더링하는 카메라로 찍는 불은 **Adaptive**를 끄세요. 셰이더에는 씬 안개와 싱글 패스 인스턴스드 VR, Metal용 코드가 들어 있습니다. 컴파일은 확인했지만 헤드셋과 Apple 기기에서는 아직 실행해 보지 않았습니다.

임의의 버텍스 변형이나 절차적 투명도는 자동으로 재현되지 않습니다.

## 테스트

지면 확산과 재질 이름을 확인하는 에디트 모드 테스트가 들어 있습니다. 프로젝트의 `Packages/manifest.json`에 `"testables": ["com.genesisframeworks.dynamicfire"]`를 넣고 **Window → General → Test Runner**에서 실행하세요.

## 라이선스

[MIT 라이선스](../LICENSE.md)입니다. 저작권자는 Genesis Frameworks입니다.
