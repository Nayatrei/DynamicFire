# three.js용 Dynamic Fire 스킬

three.js 장면에 이미 있는 물체에 불을 붙이는 스킬입니다. 닿은 곳에서 불이 시작해 갈래갈래 타고 오르고, 지나간 자리는 갈라진 숯이 되고, 옆 물체로 옮겨붙고, 끌 수 있습니다. 이미지나 소리 파일이 필요 없습니다.

[English](README.md)

## 설치

컴퓨터에 Node가 있으면 프로젝트 폴더에서 아래 줄을 실행하고, 쓰는 AI 도구를 고릅니다.

```bash
npx skills add https://github.com/Nayatrei/DynamicFire --skill threejs-dynamic-fire
```

이 폴더(`threejs-dynamic-fire`)를 통째로 복사해 넣어도 됩니다. Claude Code는 프로젝트의 `.claude/skills/`, Codex는 `.agents/skills/`입니다.

그다음 이렇게 시키면 됩니다.

> threejs-dynamic-fire 스킬로 이 상자를 클릭한 곳에 불이 붙게 해 줘. 타고 올라가다가 물을 뿌리면 꺼지게 해 줘.

## 스킬 없이 코드만 쓰기

`assets/fire-kit/`(TypeScript)이나 `assets/dynamic-fire.js`(빌드 없이 쓰는 파일 하나)를 복사합니다.

```js
const fires = new FireSystem(renderer, scene, camera);
const fire = fires.add(상자);
fire.ignite(맞은_위치);      // 불 붙이기
fires.update(초);            // 매 프레임, 그리기 전에
fire.extinguish();           // 끄기
```

## 알아 두기

- `WebGLRenderer`(WebGL2)에서 돌고, `WebGPURenderer`에서는 돌지 않습니다.
- 화질은 낮음, 보통, 높음 세 단계이고 휴대폰은 낮음으로 시작합니다.
- Unity판에 있는 부서짐, 지형과 마을로 번지는 불, VR은 들어 있지 않습니다.
- MIT 라이선스입니다. Genesis Frameworks.
