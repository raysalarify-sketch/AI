#!/bin/bash
# AI Nexus Hub 빠른 시작 스크립트

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  AI NEXUS HUB — 시작 스크립트"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [ -z "$ANTHROPIC_API_KEY" ]; then
  echo ""
  echo "⚠  ANTHROPIC_API_KEY 환경변수가 설정되지 않았습니다."
  echo ""
  read -p "Anthropic API 키를 입력하세요: " key
  export ANTHROPIC_API_KEY="$key"
fi

echo ""
echo "📦 패키지 설치 중..."
cd "$(dirname "$0")/backend"
npm install --silent

echo "🚀 백엔드 서버 시작 중..."
node src/index.js &
BACKEND_PID=$!
echo "   → 백엔드: http://localhost:3001 (PID: $BACKEND_PID)"

cd ../frontend
if command -v python3 &> /dev/null; then
  echo "🌐 프론트엔드 서버 시작 중..."
  python3 -m http.server 3000 &>/dev/null &
  FRONTEND_PID=$!
  echo "   → 프론트엔드: http://localhost:3000 (PID: $FRONTEND_PID)"
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  ✅ 브라우저에서 http://localhost:3000 을 여세요"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "종료하려면 Ctrl+C 를 누르세요"

wait
