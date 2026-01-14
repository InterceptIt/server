"""
Intercept SDK - Failure Handling Test
Demonstrates Langfuse-style session behavior:
  - Traces exist independently (no forced session)
  - Sessions are OPTIONAL - only when you want to group traces
"""

import asyncio
import intercept

intercept.init(
    api_key="int_e0cbd509-8130-4316-9f74-00b3f9a3b3a0_prod_56d90abb",
    base_url="http://localhost:8080/api/v1",
    environment="development",
    debug=True,
)


@intercept.intercept(type="llm", name="gpt-4-call")
async def call_gpt(prompt: str) -> dict:
    """LLM call that succeeds."""
    await asyncio.sleep(0.1)
    span = intercept.get_current_span()
    if span:
        span.set_model("gpt-4")
        span.set_tokens(prompt=50, completion=100, total=150)
        span.set_cost(0.0045)
    return {"content": f"Response for: {prompt}", "tool_call": "search_db"}


@intercept.intercept(type="tool", name="search-database")
async def search_db(query: str):
    """Tool call that fails."""
    await asyncio.sleep(0.05)
    raise ConnectionError("DB connection refused: ECONNREFUSED")


@intercept.intercept(name="agent-flow")
async def agent_flow(query: str):
    """LLM succeeds, tool fails."""
    llm_result = await call_gpt(query)
    tool_result = await search_db(query)
    return {"llm": llm_result, "tool": tool_result}


async def main():
    print("🔍 Intercept SDK - Langfuse-style Behavior\n")

    # ========================================
    # PATTERN 1: Traces WITHOUT session (independent)
    # ========================================
    print("=" * 50)
    print("PATTERN 1: Independent traces (no session)")
    print("=" * 50)
    
    print("\n🤖 Trace 1: Standalone operation...")
    try:
        await agent_flow("Find users who signed up today")
    except ConnectionError as e:
        print(f"   Caught: {e}")

    print("\n🤖 Trace 2: Another standalone operation...")
    try:
        await agent_flow("Search for products")
    except ConnectionError as e:
        print(f"   Caught: {e}")

    # ========================================
    # PATTERN 2: Traces WITH session (grouped)
    # ========================================
    print("\n" + "=" * 50)
    print("PATTERN 2: Grouped traces (with session)")
    print("=" * 50)
    
    with intercept.session(user_id="demo-user") as session_id:
        print(f"\n📍 Session: {session_id}")
        
        print("\n🤖 Trace 3: First in session...")
        try:
            await agent_flow("Help me with Python")
        except ConnectionError as e:
            print(f"   Caught: {e}")

        print("\n🤖 Trace 4: Second in session (same group)...")
        try:
            await agent_flow("Now explain async/await")
        except ConnectionError as e:
            print(f"   Caught: {e}")

    print("\n💾 Flushing...")
    intercept.flush()
    intercept.shutdown()

    print("\n" + "=" * 50)
    print("✅ Results in Dashboard:")
    print("=" * 50)
    print("📊 Traces page: 4 traces")
    print("   - Trace 1 & 2: session_id = null (independent)")
    print("   - Trace 3 & 4: session_id = same (grouped)")
    print("📊 Sessions page: 1 session (containing Trace 3 & 4)")


if __name__ == "__main__":
    asyncio.run(main())
