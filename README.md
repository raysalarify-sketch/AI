# AI Nexus Hub — 통합 AI 자산 관리 시스템

## 개요

하나의 대시보드에서 여러 AI 모델을 사용하고, 품질 검증 및 자동 환불을 지원하는 통합 플랫폼입니다.

## 핵심 기능

| 기능 | 설명 |
|---|---|
| **통합 지갑 (STK)** | 한 번 충전으로 모든 AI 모델 사용 |
| **AI 채팅** | Claude, GPT, Gemini 등 선택하여 대화 |
| **품질 자동 검증** | 답변 생성 후 Claude Haiku가 할루시네이션 체크 |
| **자동 환불** | 품질 미달 시 STK 즉시 반환 |
| **수동 환불 요청** | 사용자 요청 → AI 심사 → 자동 승인/거절 |
| **모델 비교** | 동일 프롬프트를 여러 모델에 동시 전송 후 비교 |
| **거래 내역** | 사용·환불·충전 내역 상세 추적 |
| **모델 레지스트리** | 신규 모델 자동 등록 구조 |

## 구조

```
ai-nexus/
├── backend/
│   ├── package.json
│   └── src/
│       └── index.js          # Express API 서버
└── frontend/
    └── index.html            # 단일 파일 프론트엔드
```

## 실행 방법

### 1. 백엔드 서버 시작

```bash
cd backend
npm install
ANTHROPIC_API_KEY=your_api_key_here node src/index.js
```

서버가 http://localhost:3001 에서 실행됩니다.

### 2. 프론트엔드 열기

```bash
# 간단히 브라우저에서 파일을 열거나 로컬 서버 사용
cd frontend
npx serve .
# 또는
python3 -m http.server 3000
```

http://localhost:3000 에서 앱 사용 가능

## API 엔드포인트

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/user/:userId` | 사용자 정보 + 잔액 |
| GET | `/api/models` | 모델 목록 |
| GET | `/api/transactions/:userId` | 거래 내역 |
| POST | `/api/chat` | AI 채팅 (단일 모델) |
| POST | `/api/compare` | 멀티 모델 비교 |
| POST | `/api/refund` | 환불 요청 (AI 심사) |
| POST | `/api/recharge` | 크레딧 충전 |
| GET | `/api/quality/:convId` | 품질 검증 결과 |

## 환불 로직

```
사용자 답변 수신
    ↓
[백그라운드] Claude Haiku가 품질 검증
    ├─ PASS (score ≥ 70, no hallucination) → 정상 처리
    └─ FAIL → 자동 환불 + 사용자 알림

또는

사용자가 수동으로 "환불 요청" 클릭
    ↓
Claude Haiku가 환불 사유 심사
    ├─ 타당 → 승인 + STK 반환
    └─ 부당 → 거절 + 사유 안내
```

## 실제 서비스화 시 추가 구성

- **데이터베이스**: PostgreSQL (트랜잭션 영구 저장)
- **인증**: JWT + OAuth2 (카카오/구글 로그인)
- **결제**: 토스페이먼츠 / Stripe (실제 크레딧 구매)
- **멀티 모델**: OpenAI, Google AI SDK 추가 연동
- **캐싱**: Redis (세션, 품질 검증 결과)
- **배포**: Docker + Nginx + AWS / GCP
