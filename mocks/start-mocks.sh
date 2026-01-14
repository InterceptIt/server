#!/bin/bash
# Start all mock servers for testing

# Check for --force flag to auto-kill existing servers
FORCE_KILL=false
if [ "$1" = "--force" ] || [ "$1" = "-f" ]; then
    FORCE_KILL=true
fi

echo "🚀 Starting Mock LLM Servers..."
echo ""

OPENAI_PID=""
ANTHROPIC_PID=""
SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

# Function to check if process is a mock server
is_mock_server() {
    local pid=$1
    local port=$2
    # Check if it's a tsx/node process running our mock server
    local cmd=$(ps -p $pid -o command= 2>/dev/null)
    if echo "$cmd" | grep -q "openai-server\|anthropic-server\|mocks/"; then
        return 0
    fi
    return 1
}

# Function to kill process on port
kill_port() {
    local port=$1
    local name=$2
    local pid=$(lsof -ti:$port 2>/dev/null)
    if [ -n "$pid" ]; then
        # Check if it's our mock server
        if is_mock_server $pid $port; then
            echo "Stopping existing $name mock server on port $port (PID: $pid)..."
            kill $pid 2>/dev/null
            sleep 1
            # Force kill if still running
            if lsof -ti:$port >/dev/null 2>&1; then
                kill -9 $pid 2>/dev/null
                sleep 1
            fi
            echo "  ✓ Stopped"
        else
            echo "⚠️  Port $port is in use by a different process (PID: $pid)"
            if [ "$FORCE_KILL" = false ]; then
                read -p "Kill this process and start mock server? (y/n) " -n 1 -r
                echo
                if [[ $REPLY =~ ^[Yy]$ ]]; then
                    kill $pid 2>/dev/null
                    sleep 1
                    if lsof -ti:$port >/dev/null 2>&1; then
                        kill -9 $pid 2>/dev/null
                        sleep 1
                    fi
                else
                    echo "Skipping $name mock server startup"
                    return 1
                fi
            else
                echo "Force killing process on port $port..."
                kill -9 $pid 2>/dev/null
                sleep 1
            fi
        fi
    fi
    return 0
}

# Check and handle OpenAI mock server
if lsof -Pi :3002 -sTCP:LISTEN -t >/dev/null 2>&1 ; then
    if kill_port 3002 "OpenAI"; then
        # Port is now free, continue to start
        :
    else
        # User chose not to kill, skip
        echo "Skipping OpenAI mock server startup"
    fi
fi

if ! lsof -Pi :3002 -sTCP:LISTEN -t >/dev/null 2>&1 ; then
    echo "Starting OpenAI Mock Server on port 3002..."
    cd "$SCRIPT_DIR" && npx tsx mocks/openai-server.ts > /tmp/openai-mock.log 2>&1 &
    OPENAI_PID=$!
    sleep 2
    if kill -0 $OPENAI_PID 2>/dev/null && curl -s http://localhost:3002/health >/dev/null 2>&1; then
        echo "  ✓ OpenAI mock server started (PID: $OPENAI_PID)"
    else
        echo "  ✗ Failed to start OpenAI mock server"
        echo "  Check logs: tail -f /tmp/openai-mock.log"
        OPENAI_PID=""
    fi
else
    echo "⚠️  Port 3002 still in use, skipping OpenAI mock server"
fi

# Check and handle Anthropic mock server
if lsof -Pi :3003 -sTCP:LISTEN -t >/dev/null 2>&1 ; then
    if kill_port 3003 "Anthropic"; then
        # Port is now free, continue to start
        :
    else
        # User chose not to kill, skip
        echo "Skipping Anthropic mock server startup"
    fi
fi

if ! lsof -Pi :3003 -sTCP:LISTEN -t >/dev/null 2>&1 ; then
    echo "Starting Anthropic Mock Server on port 3003..."
    cd "$SCRIPT_DIR" && npx tsx mocks/anthropic-server.ts > /tmp/anthropic-mock.log 2>&1 &
    ANTHROPIC_PID=$!
    sleep 2
    if kill -0 $ANTHROPIC_PID 2>/dev/null && curl -s http://localhost:3003/health >/dev/null 2>&1; then
        echo "  ✓ Anthropic mock server started (PID: $ANTHROPIC_PID)"
    else
        echo "  ✗ Failed to start Anthropic mock server"
        echo "  Check logs: tail -f /tmp/anthropic-mock.log"
        ANTHROPIC_PID=""
    fi
else
    echo "⚠️  Port 3003 still in use, skipping Anthropic mock server"
fi

echo ""
echo "✅ Mock servers status:"
if curl -s http://localhost:3002/health >/dev/null 2>&1; then
    echo "  ✓ OpenAI mock: http://localhost:3002 (running)"
else
    echo "  ✗ OpenAI mock: not running"
fi

if curl -s http://localhost:3003/health >/dev/null 2>&1; then
    echo "  ✓ Anthropic mock: http://localhost:3003 (running)"
else
    echo "  ✗ Anthropic mock: not running"
fi

echo ""
echo "To use these mocks, set environment variables:"
echo "  export OPENAI_API_BASE_URL=http://localhost:3002"
echo "  export ANTHROPIC_API_BASE_URL=http://localhost:3003"
echo ""

# Cleanup function
cleanup() {
    echo ""
    echo "Stopping mock servers..."
    if [ -n "$OPENAI_PID" ]; then
        kill $OPENAI_PID 2>/dev/null
    fi
    if [ -n "$ANTHROPIC_PID" ]; then
        kill $ANTHROPIC_PID 2>/dev/null
    fi
    # Also kill any processes on the ports
    lsof -ti:3002 2>/dev/null | xargs kill 2>/dev/null
    lsof -ti:3003 2>/dev/null | xargs kill 2>/dev/null
    echo "Mock servers stopped"
    exit 0
}

trap cleanup INT TERM

# Keep script running if servers were started
if [ -n "$OPENAI_PID" ] || [ -n "$ANTHROPIC_PID" ]; then
    echo "Press Ctrl+C to stop all mock servers"
    wait
else
    echo "No new servers started. Exiting."
fi
