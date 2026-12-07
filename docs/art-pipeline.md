# 아트 파이프라인

줌 레이어마다 정사각 항공 배경 한 장을 생성해 진짜 도트로 정리해 쓴다. 전구·전선·빛 번짐·눈은 코드가 그 위에 그린다.

## 순서
1. **지도 참조 (한반도·아시아·지구)**: `npm run map-refs` → `art-src/ref/<id>.png` (512×512, 바다 파랑·육지 회색·우주 검정). 게임의 `src/data/geo.ts` 해안선을 그대로 그린 실루엣이라, 이걸 참조로 넣어 생성하면 불빛 위치와 해안선이 맞는다.
2. **생성 (Higgsfield, 크레딧 승인 후)**: 1:1. 스타일 참조는 골목 시안(`art-src/alley.png`, job 3b5f25b6…). 지도 레이어는 위 실루엣도 참조로 함께 넣는다. 전구줄은 **넣지 않는다**(코드가 켬).
3. **원본 보관**: `art-src/<layerId>.png` (1024×1024, id는 `src/data/layers.ts`).
4. **도트 정리**: `npm run pixelate -- --w 256 --h 256 --colors 48` → `public/art/<layerId>.png`. `art-src/ref/`는 읽지 않는다.
5. **연결**: `src/data/layers.ts`의 레이어에 `image: 'art/<id>.png'`.

## 구도 규칙
- 이미지 한 장이 덮는 월드 크기는 `src/data/imageFrames.ts`의 `IMAGE_FRAMES` (전구 1, 트리 6 … 아시아 279,936, 지구 700,000). 이미지 중앙 = 월드 원점(서울·첫 전구).
- **안쪽 레이어가 바깥 이미지 정중앙에 그대로 보여야 한다**: 트리 이미지 중앙엔 전구 근처 가지, 우리 집 중앙엔 트리, 골목 중앙엔 우리 집…
- 지구본 반지름은 프레임의 약 0.363 (`GLOBE_RADIUS / IMAGE_FRAMES.earth`).

## 그리기 (`src/art/layerArt.ts` `drawLayer`)
- 안쪽 레이어는 가장자리 12%를 부드럽게 투명 처리해 바깥 레이어에 녹아든다. 지구는 지구본 원(반지름 ×1.05)만 남기고 잘라, 코드가 그린 별 배경이 둘레에 보인다.
- 어두운 사본(밝기 0.45)을 깔고, 레이어의 켜진 비율(`fill`)만큼 밝은 사본을 겹친다 → 전구를 이을수록 그 지역이 밝아진다.
- 이미지가 로드되기 전이나 실패하면 코드로 그린 임시 배경을 쓴다.

## 공통 프롬프트 요지
> High-quality modern indie game pixel art, top-down aerial view, snowy Korean winter night. Deep navy and cold blue snow, warm golden window and street light. Careful shading and dithering, crisp consistent pixel grid, no text, no UI, no string lights.

- 모델: `gpt_image_2_6`, 1:1, 참조 포함 1장 0.75크레딧
- 사용: 시안 4장 + 레이어 8장 = 9크레딧 (2026-12-08)

## 현황
| 레이어 | 상태 |
|---|---|
| 전구 하나 ~ 지구 (9개) | 생성 이미지 적용 (v0.2.1) |
