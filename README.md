# PDF Signature Studio

PDF에 서명 이미지를 올리고, 서명자 이름과 사용 기록까지 로컬에서 관리하는 브라우저 기반 문서 도구입니다. 반복적으로 신청서, 확인서, 계약서류에 서명을 넣어야 하는 사무 흐름을 빠르게 처리하기 위해 만들었습니다.

![PDF Signature Studio preview](docs/assets/portfolio-preview.svg)

## Portfolio Snapshot

- **Problem**: 매번 PDF를 열고, 서명 이미지를 찾아 붙이고, 누가 어떤 서명을 썼는지 따로 기록하는 과정이 반복됩니다.
- **Solution**: 서명 이미지를 이름과 매칭해 보관하고, PDF 위에서 직접 배치한 뒤 서명 완료본을 다운로드합니다.
- **Privacy**: PDF와 서명 이미지는 서버로 전송하지 않고 브라우저 안에서 처리합니다.
- **Status**: 로컬 실행, PDF 미리보기, 서명 배치, 다운로드, 사용 기록 저장까지 구현 완료.

## Key Features

- PDF 업로드 후 페이지별 미리보기
- 서명 이미지 업로드 및 이름 매칭 저장
- 저장된 서명 보관함에서 선택
- PDF 위 클릭 배치, 드래그 이동, 우하단 핸들 크기 조정
- 서명 투명도 조절
- 서명 삽입 PDF 다운로드
- 출력 파일명, 서명자, 배치 개수, 생성 시각 사용 기록 저장

## Tech Stack

| Area | Stack |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| PDF Preview | PDF.js |
| PDF Editing | pdf-lib |
| Local Data | IndexedDB |
| UI | CSS, lucide-react |

## Architecture

```mermaid
flowchart LR
  A[PDF Upload] --> B[PDF.js Preview]
  C[Signature Image Upload] --> D[IndexedDB Signature Library]
  D --> E[Place / Drag / Resize]
  B --> E
  E --> F[pdf-lib Embed Image]
  F --> G[Signed PDF Download]
  G --> H[IndexedDB Usage Log]
```

## Run Locally

```bash
npm install
npm run dev
```

기본 주소는 `http://127.0.0.1:5173`입니다.

## Validation

```bash
npm run build
```

현재 빌드 검증과 로컬 브라우저 렌더링 확인을 통과했습니다.

## Notes

- README 이미지는 실제 개인정보나 실제 서명이 아닌 샘플 데이터 기반 포트폴리오 프리뷰입니다.
- 서명 이미지와 사용 기록은 현재 브라우저의 IndexedDB에 저장됩니다.
- 브라우저를 바꾸거나 사이트 데이터를 삭제하면 저장된 서명 보관함도 함께 사라질 수 있습니다.
