# 아트 파이프라인

지역 배경은 생성 이미지를 진짜 도트로 정리해 쓰고, 전구·빛 번짐·눈은 코드가 그 위에 그린다.

## 순서
1. **생성 (Higgsfield, 크레딧 승인 후)**: 4:3, 아래 공통 프롬프트 + 지역 묘사. 전구·전구줄은 **넣지 않는다**(코드가 켬).
2. **원본 보관**: `art-src/<stageId>.png` (stage id는 `src/data/stages.ts`의 id).
3. **도트 정리**: `npm run pixelate` → `public/art/<stageId>.png` (256×192 격자, 48색). 블록마다 가장 많은 색을 골라 경계를 살리고, k-means로 팔레트를 고정한다. 옵션 `--w --h --colors`.
4. **장면 연결**: `src/art/scenes.ts`의 `SCENES`에 `{ image: 'art/<id>.png', wires, slots }` 항목 추가.
5. **전구줄 좌표**: `src/art/sceneSlots.ts`에 256×192 좌표로 폴리라인을 적는다. 좌표는 브라우저 콘솔에서 16칸 격자를 겹쳐 보고 잡는다(아래 스니펫). 전구 간격은 `along(wire, 6)`.

```js
// dev 서버 페이지 콘솔에서: 배경 위에 16칸 격자 표시
const img = new Image(); img.src = '/art/home.png'; await img.decode();
const S = 4, c = document.createElement('canvas'); c.width = 256 * S; c.height = 192 * S;
const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(img, 0, 0, c.width, c.height);
x.strokeStyle = '#f0f8'; x.fillStyle = '#0f0'; x.font = '14px monospace';
for (let i = 0; i <= 256; i += 16) { x.beginPath(); x.moveTo(i * S, 0); x.lineTo(i * S, c.height); x.stroke(); x.fillText(i, i * S + 2, 12); }
for (let j = 0; j <= 192; j += 16) { x.beginPath(); x.moveTo(0, j * S); x.lineTo(c.width, j * S); x.stroke(); x.fillText(j, 2, j * S + 14); }
document.body.replaceChildren(c);
```

## 공통 프롬프트 (시안 1번 기준)
> High-quality modern indie game pixel art, … snowy winter night. Deep navy starry sky with a soft moon … Warm golden light glows from the windows … NO string lights or holiday light bulbs anywhere (they will be added later). Cinematic contrast between cold blue night and warm window light, rich limited palette, careful shading and dithering, crisp clean pixel grid, consistent pixel size, no anti-aliasing blur, no text, no UI, game background art.

- 모델: `gpt_image_2_6`(auto), 4:3, 1장 0.75크레딧
- 기준 시안: `art-src/home.png` (Higgsfield job 8ff5d437…, 남산타워가 보이는 버전)

## 현황
| 지역 | 상태 |
|---|---|
| home (우리 집) | 생성 이미지 적용 |
| desk, tree, alley | 코드 임시 장면(128×96을 2배) |
| seoul 이후 | 임시 점 지도 |
