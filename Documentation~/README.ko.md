# Dynamic Fire 사용법

[English](../README.md)

기존 메시 위에서 불꽃과 연기, 불티, 그을음을 표현하는 Unity 6.3 URP 패키지입니다. 불 소리도 코드에서 생성합니다.

![장작 끝에서 옆 나무로 번지는 불](Hearth.jpg)

*Unity 6000.3.28f1, URP 17.3, Windows D3D12에서 촬영한 모습입니다. 조명이 있는 바닥에 예제를 놓고 High로 촬영했습니다. 기본 설정은 Balanced입니다.*

## 설치와 미리보기

Unity가 Git을 실행할 수 있는 환경에서 **Window → Package Management → Package Manager**를 엽니다. **+ → Install package from git URL**을 누르고 아래 주소를 붙여 넣으세요.

```text
https://github.com/Nayatrei/DynamicFire.git#v1.0.0
```

1. Mesh Renderer나 Skinned Mesh Renderer가 있는 오브젝트 또는 그 부모에 **Genesis → Dynamic Fire**를 추가합니다.
2. **Burn**을 0에서 1로 올리면 불이 커집니다. 0으로 내리면 원래 표면으로 돌아옵니다. 미리보기는 피해를 주거나 다른 오브젝트를 점화하지 않습니다.
3. 나무와 금속이 잘못 구분되면 **Material**을 직접 지정합니다. **Detail**에서 불길 높이, 연기, 불티, 빛 번짐, 탄화, 바람에 흔들리는 정도, 색상, 조명과 소리를 조절합니다. **Near Smoke Fade**를 높이면 카메라 바로 앞의 연기가 옅어집니다.
4. 패키지 **Samples**에서 **Timber hearth**를 불러옵니다. 조명이 있는 씬의 원점에 빈 오브젝트를 두고 **Genesis → Samples → Timber Hearth**를 추가하세요. 약 3m 거리에서 원점을 바라보도록 카메라를 맞추고 Play를 누르면 장작 여섯 개의 발화와 소화, 복원이 9초마다 반복됩니다.

## 게임에 연결하기

- **TryIgnite**에 월드 접점과 반경, 발화원 콜라이더를 전달합니다. 일반 메시에서는 **Spread Seconds**가 불이 번지는 시간을 정합니다. 트리거에는 **Fire Igniter**를 사용할 수 있습니다.
- **Extinguish**는 불을 끄고 탄 흔적을 남깁니다. **ResetFire**는 깨끗한 표면으로 되돌립니다. 플레이 중 메시나 재질을 교체했다면 **Refresh**를 호출합니다.
- **FireSpread**는 지면의 연료와 수분을 계산합니다. 일정한 시간 간격으로 **Step**을 호출하세요. 권장 간격은 0.1초, 허용 최대 간격은 0.25초입니다. **Wet**은 해당 지점 주변의 불을 끕니다.
- **FireFront**는 지면에 불길과 재를 그리고 **Firebrands**는 바람에 날리는 불씨를 최대 160개까지 추적합니다. 불씨가 처음 닿은 콜라이더가 발화할지는 호출 측에서 결정합니다. **FireField**는 여러 열원과 이동하는 표면에 맞춰 불을 그립니다. 사용이 끝난 후 각 렌더러와 불씨 시뮬레이션의 **Dispose**를 호출하세요.
- 피해와 파괴는 게임에서 처리합니다. 물리 오브젝트의 현재 상태는 **Follow**, **FollowDebris**, **ReleaseSurface**로 연결할 수 있습니다. [충돌과 지면 확산 예제](../README.md#start-from-a-hit)를 참고하세요.

## 확인할 조건

Unity 6000.3과 URP 17.3을 기준으로 합니다. 카메라나 URP 설정에서 **Depth Texture**를 켜세요. 컴퓨트 셰이더, 쓰기 가능한 3D 텍스처와 픽셀 셰이더의 임의 쓰기가 필요합니다. **DynamicFire.Supported**로 지원 여부를 확인할 수 있습니다. 여러 개를 함께 쓸 때는 Low부터 시작하세요. 임의의 버텍스 변형이나 절차적 투명도는 자동으로 재현되지 않습니다.

## 라이선스

[MIT 라이선스](../LICENSE.md)입니다. 저작권자는 Genesis Frameworks입니다.
