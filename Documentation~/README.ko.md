<div align="center">
  <img src="../Demo~/pictures/icon.svg" alt="" width="88" />
  <h1>Dynamic Fire</h1>
  <p><strong>Unity의 어떤 메시에든 불을 붙입니다. 컴포넌트 하나, 슬라이더 하나면 됩니다.</strong><br/>
  Unity 6.3과 URP에서 쓰는 무료 패키지입니다. 불꽃, 연기, 불티, 그을음, 빛, 소리를 모두 코드로 만듭니다.</p>
  <p>
    <a href="https://nayatrei.github.io/DynamicFire/"><strong>브라우저에서 해 보기</strong></a> ·
    <a href="#바로-시작하기">바로 시작하기</a> ·
    <a href="#게임에서-불-붙이기">코드</a> ·
    <a href="#threejs에서-쓰기">three.js</a> ·
    <a href="#더-알아보기">더 알아보기</a> ·
    <a href="../LICENSE.md">MIT</a> ·
    <a href="../README.md">English</a>
  </p>
</div>

[![나무 울타리 한쪽에 불이 붙어 번지다가 꺼지고 검게 남는 모습](../Demo~/pictures/hero.webp)](https://nayatrei.github.io/DynamicFire/)

<sub>패키지 코드를 Unity 편집기 밖에서 그대로 돌려 그리고 간단한 블룸을 더한 그림입니다. 실제 모습은 프로젝트의 조명과 후처리에 따라 달라집니다. 누르면 직접 불을 붙여 보거나, 가지고 있는 .glb 모델을 태워 볼 수 있습니다.</sub>

---

## 무엇을 하나요

### 닿은 자리에서 타고 오릅니다
옆보다 위로 더 빨리 번지고, 지나간 자리는 숯이 됩니다.

![불씨가 닿고 0.7초, 1.2초, 1.9초, 4.3초 뒤의 울타리](../Demo~/pictures/climb.webp)

### 꺼도 탄 자국은 남습니다
불꽃은 1초쯤 사그라들고 연기가 흩어집니다. 되돌리기 전까지 검게 탄 나무가 그대로 남습니다.

![타는 상자와, 끄고 나서 0.6초, 1.5초, 4.5초 뒤의 모습](../Demo~/pictures/quench.webp)

### 나무가 숯이 됩니다
탄 나무는 네모난 숯으로 갈라지고, 타는 동안 그 틈이 빨갛게 빛납니다. 불이 잦아들면 재가 얇게 덮입니다.

![참나무 장작 여섯 개의 타기 전, 불씨가 닿고 1.1초와 3.8초 뒤, 다 탄 모습](../Demo~/pictures/logs.webp)

### Play를 누르지 않고 조절합니다
인스펙터에서 **Burn**을 움직이면 Scene 창에서 바로 보입니다. 0이면 원래 모습 그대로입니다.

![Burn이 0, 0.3, 0.45, 1일 때의 상자](../Demo~/pictures/slider.webp)

### 땅과 건물도 태웁니다
| ![마른 땅을 따라 둥글게 번지다가 길에서 멈추는 불](../Demo~/pictures/ground.webp) | ![헛간 앞면을 타고 오르는 불](../Demo~/pictures/barn.webp) |
| --- | --- |
| **땅불**은 바람을 따라 번지고, 탈 것이 없으면 멈추고, 젖으면 꺼집니다. [`FireSpread`](#더-알아보기) | **건물과 잔해**는 게임의 피해 시스템에 맞춰 탑니다. [`FireField`](#더-알아보기) |

---

## 바로 시작하기

**Unity 6.3**(6000.3)의 **URP 프로젝트**와 컴퓨터에 설치된 [Git](https://git-scm.com/downloads)이 필요합니다. 새로 시작한다면 Unity Hub에서 **Universal 3D**를 고르세요.

1. **Window → Package Management → Package Manager**를 열고 **+ → Install package from git URL**을 누른 뒤, 아래 주소를 붙여 넣고 **Install**을 누르세요.
   ```text
   https://github.com/Nayatrei/DynamicFire.git
   ```
2. 메시가 있는 오브젝트를 고르세요. **GameObject → 3D Object → Cube**로 만든 상자도 됩니다.
3. **Add Component → Celestial Cycle → Dynamic Fire**를 누르세요.
4. **Burn**을 1까지 올리면 Scene 창에서 불이 탑니다.

이 장작이 불씨부터 재까지 타는 모습을 보고 싶다면 Package Manager의 **Samples**에서 **Timber hearth**를 불러오세요. 빈 오브젝트에 **Celestial Cycle → Samples → Timber Hearth**를 추가하고, 카메라를 3m쯤 떨어진 곳에서 그쪽으로 향하게 한 뒤 Play를 누르면 됩니다.

[잘 안 되나요?](#더-알아보기)

## 게임에서 불 붙이기

**코드 없이.** 태울 오브젝트에 콜라이더를 답니다. 그리고 횃불로 쓸 오브젝트에 **Sphere Collider**(**Is Trigger** 켜기), **Rigidbody**(**Is Kinematic** 켜기), **Celestial Cycle → Fire Igniter**를 답니다. Play를 누르고 Scene 창에서 횃불을 끌어 오브젝트에 대 보세요.

**코드로.** 날아가서 부딪히는 물체에 아래 스크립트를 다세요.

```csharp
using Genesis.Flame;
using UnityEngine;

public sealed class Torch : MonoBehaviour
{
    void OnCollisionEnter(Collision hit)
    {
        var fire = hit.collider.GetComponentInParent<DynamicFire>();
        if (fire) fire.TryIgnite(hit.GetContact(0).point, 0.3f, null);
    }
}
```

| 호출 | 하는 일 |
| --- | --- |
| `fire.TryIgnite(point, radius, source)` | 월드 좌표에서 불을 시작합니다. 표면이 `radius`미터 안에 있어야 합니다 |
| `fire.Extinguish()` | 열은 바로 0이 되고, 불꽃은 사그라들고, 탄 자국은 남습니다 |
| `fire.ResetFire()` | 깨끗한 표면으로 되돌립니다 |
| `fire.Burn = 0.5f` | 모습만 직접 정합니다. 컷신과 미리보기에 씁니다 |
| `fire.Heat`, `fire.HeatAt(point, reach)` | 0에서 1까지의 열. 피해 계산에 씁니다 |

## AI에게 맡기기

파일을 읽을 수 있는 AI라면 어떤 것이든 연결해 줍니다. 아래 글을 붙여 넣고 마지막 문장만 바꾸세요.

```text
https://raw.githubusercontent.com/Nayatrei/DynamicFire/main/AGENTS.md 를 읽고
내 Unity 프로젝트에 Dynamic Fire를 넣어 줘. 횃불이 나무 상자에 닿으면 불이 붙고, 비가 오면 꺼지게 해 줘.
```

## three.js에서 쓰기

같은 불을 웹 게임과 웹 페이지에서도 쓸 수 있습니다. AI 코딩 도구용 스킬이고, 안에 든 코드는 스킬 없이도 쓸 수 있습니다.

![three.js에서 불씨가 닿고 2초, 5초, 8초 뒤의 판자 울타리와 불을 끈 뒤의 모습](pictures/threejs.webp)

**AI 도구로.** 프로젝트 폴더에서 아래 줄을 실행하고 쓰는 도구를 고르세요. [`Skills~/threejs-dynamic-fire`](../Skills~/threejs-dynamic-fire) 폴더를 그 도구의 스킬 폴더에 직접 복사해도 됩니다.

```bash
npx skills add https://github.com/Nayatrei/DynamicFire --skill threejs-dynamic-fire
```

```text
threejs-dynamic-fire 스킬로 상자를 클릭한 곳에 불이 붙게 해 줘. 위로 타고 오르다가 비가 오면 꺼지게 해 줘.
```

**직접.** 그 폴더의 `assets/fire-kit`을 복사하세요. 빌드 과정이 없는 페이지라면 파일 하나로 된 `assets/dynamic-fire.js`를 쓰면 됩니다.

```js
import { FireSystem } from './fire-kit';                // 또는 './dynamic-fire.js'

const fires = new FireSystem(renderer, scene, camera);  // 한 번만
const fire = fires.add(crate, { fuel: 'wood' });        // 장면에 있는 메시나 그룹
fire.ignite(hit.point);                                 // 레이캐스트가 맞은 곳

fires.update(deltaSeconds);                             // 매 프레임, 그리기 전에
fire.extinguish();                                      // 탄 자국은 남습니다
```

three.js 0.170 이상과 `WebGLRenderer`가 필요합니다. 부서지는 조각, 땅불, VR은 Unity 패키지에만 있습니다. [전체 안내](../Skills~/threejs-dynamic-fire/SKILL.md)

---

## 더 알아보기

<details>
<summary><strong>잘 안 되나요?</strong></summary>

| 이런 모습이라면 | 이렇게 해 보세요 |
| --- | --- |
| **No 'git' executable was found** | [Git](https://git-scm.com/downloads)을 설치하고 Unity와 Unity Hub를 모두 닫았다가 다시 여세요 |
| **Burn을 올려도 아무것도 안 탑니다** | 오브젝트나 그 자식에 **Mesh Renderer**나 **Skinned Mesh Renderer**가 있어야 합니다 |
| **그래도 안 탑니다** | URP 프로젝트인지 보세요. **Edit → Project Settings → Graphics**에 Universal Render Pipeline 에셋이 있어야 합니다. 빌트인과 HDRP에서는 돌아가지 않습니다 |
| **횃불을 대도 불이 안 붙습니다** | 태울 오브젝트에 콜라이더가 있어야 합니다. **Burn**은 모습만 바꿉니다. 번지는 불은 Play 중에 접촉으로 시작됩니다 |
| **나무가 쇠처럼 타거나 그 반대입니다** | 인스펙터에서 **Material**을 직접 고르세요. *Auto*는 재질과 오브젝트의 이름을 보고 정합니다 |
| **불꽃이 밋밋하거나 딱딱해 보입니다** | 씬의 **Global Volume**에 **Bloom**을 추가하세요. 이 글의 그림에도 들어 있습니다 |
| **불이 많으면 느립니다** | 여러 개를 태울 때는 **Quality**를 *Low*로 두고, 카메라가 보는 것만 올리세요 |
| **플레이 중에 메시나 재질을 바꿨습니다** | `fire.Refresh()`를 부르세요 |
| **새 버전을 받고 싶습니다** | Package Manager에서 **Dynamic Fire**를 고르고 **Update**를 누르세요 |

</details>

<details>
<summary><strong>인스펙터의 모든 설정</strong></summary>

| 설정 | 기본값 | 하는 일 |
| --- | --- | --- |
| **Burn** | 0 | 얼마나 타는지, 0에서 1까지. 모습만 바꾸고 피해를 주거나 다른 것을 태우지 않습니다 |
| **Material** | Auto | Wood, Fabric, Leaves, Oil, Stone, Metal. *Auto*는 재질마다 따로 정합니다 |
| **Quality** | Balanced | Low, Balanced, High. 아래 표를 보세요 |
| **Detail → Height** | 1 | 물체 크기에 견준 불길 높이 |
| **Flames, Smoke, Sparks, Bloom, Charring** | 1 | 각각의 세기, 0에서 2까지. Bloom은 타는 표면이 빛나는 정도입니다 |
| **Near Smoke Fade** | 0 | 카메라 바로 앞의 연기를 옅게 합니다 |
| **Turbulence, Speed** | 1 | 불꽃이 얼마나 흔들리고 얼마나 빨리 움직이는지 |
| **Tint** | 흰색 | 불꽃의 색 |
| **Light** | 0.7 | 주변을 비추는 빛 |
| **Sound, Crackle** | 0.55, 1 | 불 소리와 타닥거리는 소리의 크기 |
| **Wind** | 0, 0, 0 | 바람, 초당 미터 |
| **Include Children** | 켜짐 | 자식 오브젝트도 태웁니다. 다른 Dynamic Fire가 나오면 거기서 멈춥니다 |
| **Spread Seconds** | 3.4 | 처음 닿은 뒤 전체가 탈 때까지 걸리는 시간 |
| **Quench Seconds** | 1.1 | `Extinguish` 뒤 불꽃이 사그라드는 시간 |
| **Adaptive** | 켜짐 | 작고 먼 불은 덜 계산하고, 안 보이는 불은 멈춥니다. 스크립트로 직접 렌더링하는 카메라로 찍는다면 끄세요 |

| Quality | 초당 계산 | 불 하나의 그래픽 메모리 | 알맞은 곳 |
| --- | --- | --- | --- |
| Low | 15번 | 0.8MiB | 여러 소품, 먼 불 |
| Balanced | 30번 | 3.0MiB | 대부분의 소품 |
| High | 40번 | 9.1MiB | 카메라가 바라보는 불 |

모든 불이 함께 쓰는 3MiB가 따로 있습니다.

</details>

<details>
<summary><strong>땅불: 마른 풀, 길, 비와 바람</strong></summary>

`FireSpread`는 땅의 어디가 타는지 계산하고, `FireFront`는 그것을 그립니다. 칸마다 무엇이 있는지는 직접 정합니다.

```csharp
using Genesis.Flame;
using UnityEngine;

public sealed class Meadow : MonoBehaviour
{
    public Vector3 wind = new Vector3(1f, 0f, 0f);
    FireSpread map;
    FireFront front;
    readonly DynamicFire.Look look = new DynamicFire.Look();
    float clock;

    void OnEnable()
    {
        // 0.5m 칸을 가로세로 40개씩 깔고, 가운데에 맨땅으로 된 길을 냅니다.
        map = new FireSpread(transform.position, 40, 40, 0.5f, 7);
        for (int i = 0; i < map.Count; i++)
            map.Set(i, i % 40 == 20 ? FireSpread.Fuel.None : FireSpread.Fuel.Brush, transform.position.y);
        front = new FireFront(map, p => transform.position.y, gameObject.layer);
        map.Ignite(map.Index(transform.position + new Vector3(3f, 0f, 10f)), 0f);
    }

    void Update()
    {
        for (clock += Time.deltaTime; clock >= 0.1f; clock -= 0.1f)
        {
            map.Step(0.1f, wind, 0f, 1f);
            front.Upload();
        }
        var ear = Camera.main ? Camera.main.transform.position : transform.position;
        front.Show(wind, look, Time.deltaTime, transform, ear);
    }

    // 물이 떨어진 곳에서 부릅니다.
    public void Splash(Vector3 point) => map.Wet(point, 1.5f, 0.4f);

    void OnDisable() => front.Dispose();
}
```

평평한 땅 위의 빈 오브젝트에 달고 Play를 누르세요. 불이 바람을 따라 번지다가 길에서 멈춥니다.

</details>

<details>
<summary><strong>게임의 피해와 파괴 시스템에 연결하기</strong></summary>

패키지는 불을 그리기만 합니다. 체력, 부서짐, 복구는 게임이 맡습니다.

| 클래스 | 쓰는 곳 |
| --- | --- |
| `DynamicFire.Follow` | 불이 어디까지 왔고 얼마나 뜨거운지 게임이 알려 주면 그대로 그립니다 |
| `DynamicFire.FollowDebris` | 부서진 조각이 계속 타다가 식습니다 |
| `DynamicFire.ReleaseSurface` | 위 두 가지를 마치고 오브젝트를 돌려줍니다 |
| `FireField` | 여러 열원, 움직이는 큰 메시, 건물 전체(`ShowStructure`), 식어 가는 잔해(`Cool`) |
| `FireSpread` | 격자 위의 연료, 물, 열, 탄 정도. 0.1초 간격을 권하고 0.25초를 넘기면 안 됩니다. 타던 칸은 물을 `FireSpread.Douse`(0.3)만큼 받으면 꺼집니다 |
| `FireFront` | `FireSpread`의 땅불과 재를 그립니다 |
| `Firebrands` | 바람에 날리는 불씨를 160개까지 다룹니다. 불씨가 처음 부딪힌 것을 알려 주고, 불이 붙을지는 게임이 정합니다 |

`FireField`, `FireFront`, `Firebrands`는 쓰던 오브젝트가 꺼질 때 `Dispose`를 부르세요.

</details>

<details>
<summary><strong>어디서 돌아가고, 어디서 아직 안 돌려 봤나요</strong></summary>

- **필요한 것:** Unity 6000.3, URP 17.3, 컴퓨트 셰이더를 지원하는 그래픽 카드. 실행 중에는 `DynamicFire.Supported`로 확인합니다.
- **안 되는 곳:** 빌트인 파이프라인, HDRP, WebGL 빌드. 웹에서는 [three.js 버전](#threejs에서-쓰기)을 쓰세요. [브라우저 데모](https://nayatrei.github.io/DynamicFire/)도 그것으로 만들었습니다.
- **만들어 두었지만 기기에서는 안 돌려 본 곳:** VR 헤드셋(싱글 패스 인스턴스드), Mac, iPhone, iPad. 셰이더 컴파일은 됩니다.
- **three.js 버전**은 three.js 0.170, 0.184, 0.188로 소프트웨어 렌더러에서 확인했습니다. 휴대폰과 그래픽 카드에서의 속도는 아직 재지 않았습니다.
- **Depth Texture**는 URP 에셋에서 꺼져 있어도 됩니다. 불이 타는 동안 패키지가 직접 요청합니다. 프로젝트가 따로 준비한다면 `DynamicFire.RequestDepthTexture = false`로 두세요.
- **크기:** 내려받는 크기는 약 13MB입니다. 거의 다 예제와 브라우저 데모이고, 둘 다 게임에는 들어가지 않습니다.
- **표면:** 구멍이 뚫린 잎과 천도 탑니다. 버텍스를 움직이거나 스스로 구멍을 내는 셰이더라면 같은 자리에 평범한 메시를 두고 그것을 태우세요.

</details>

<details>
<summary><strong>패키지를 고치려면</strong></summary>

- **테스트:** `Packages/manifest.json`에 `"testables": ["com.genesisframeworks.dynamicfire"]`를 넣고 **Window → General → Test Runner**에서 실행합니다.
- **데모 페이지:** `Demo~`에 있고 스킬의 코드로 돌아갑니다. `Skills~/threejs-dynamic-fire/assets/dynamic-fire.js`를 `Demo~/vendor`에 복사하고 `python3 -m http.server -d Demo~`를 실행한 뒤 http://localhost:8000 을 여세요. Unity는 `~`로 끝나는 폴더를 읽지 않습니다.
- **three.js 버전:** `Skills~/threejs-dynamic-fire`에 있고, TypeScript 원본은 그 안의 `assets`에 있습니다.
- **기여자와 AI를 위한 안내:** [AGENTS.md](../AGENTS.md). **바뀐 점:** [CHANGELOG.md](../CHANGELOG.md).

</details>

---

## 라이선스

[MIT](../LICENSE.md), © 2027 Genesis Frameworks. 무료 게임과 유료 게임에 모두 쓸 수 있습니다. 라이선스 글을 함께 두세요.

예제와 데모의 참나무 장작은 저희 스크립트로 계산해 만들었습니다. 사진이나 스캔, 다른 에셋을 쓰지 않아서 같은 라이선스로 쓸 수 있습니다.

브라우저 데모에는 [three.js](https://threejs.org)(MIT)와 글꼴 [Archivo](https://github.com/Omnibus-Type/Archivo)(SIL Open Font License 1.1)도 들어 있습니다. Unity 패키지의 코드에는 들어 있지 않습니다.
