"""
Intercept SDK - Failure Handling Test (Async) with Sessions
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


@intercept.intercept(name="agent-llm-success-tool-fail")
async def agent_flow(query: str):
    """LLM succeeds, tool fails."""
    llm_result = await call_gpt(query)
    tool_result = await search_db(query)
    return {"llm": llm_result, "tool": tool_result}


async def main():
    print("❌ Failure Handling Test (Async) with Sessions\n")

    # Use a session to group traces
    with intercept.session(user_id="test-user-001") as session_id:
        print(f"📍 Session ID: {session_id}\n")

        print("🤖 Test 1: LLM + Tool failure...")
        try:
            await agent_flow("Find users who signed up today")
        except ConnectionError as e:
            print(f"   Caught: {e}\n")

        print("🤖 Test 2: Another failing operation in same session...")
        try:
            await agent_flow("Search for products")
        except ConnectionError as e:
            print(f"   Caught: {e}\n")

    print("💾 Flushing...")
    intercept.flush()
    intercept.shutdown()
    
    print("\n✅ Done! Check dashboard:")
    print("   → Sessions page should show 1 session with 2 traces")
    print("   → Each trace: LLM span (success) + Tool span (error)")


if __name__ == "__main__":
    asyncio.run(main())
