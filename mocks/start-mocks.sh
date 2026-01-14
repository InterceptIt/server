#!/bin/bash
# Start all mock servers for testing

echo "🚀 Starting Mock LLM Servers..."
echo ""

# Check if ports are available
if lsof -Pi :3002 -sTCP:LISTEN -t >/dev/null 2>&1 ; then
    echo "⚠️  Port 3002 (OpenAI mock) is already in use"
else
    echo "Starting OpenAI Mock Server on port 3002..."
    npx tsx server/mocks/openai-server.ts &
    OPENAI_PID=$!
    echo "  PID: $OPENAI_PID"
fi

if lsof -Pi :3003 -sTCP:LISTEN -t >/dev/null 2>&1 ; then
    echo "⚠️  Port 3003 (Anthropic mock) is already in use"
else
    echo "Starting Anthropic Mock Server on port 3003..."
    npx tsx server/mocks/anthropic-server.ts &
    ANTHROPIC_PID=$!
    echo "  PID: $ANTHROPIC_PID"
fi

echo ""
echo "✅ Mock servers started!"
echo ""
echo "To use these mocks, set environment variables:"
echo "  export OPENAI_API_BASE_URL=http://localhost:3002"
echo "  export ANTHROPIC_API_BASE_URL=http://localhost:3003"
echo ""
echo "Press Ctrl+C to stop all mock servers"

# Wait for interrupt
trap "kill $OPENAI_PID $ANTHROPIC_PID 2>/dev/null; exit" INT TERM
wait
