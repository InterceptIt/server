#!/usr/bin/env python3
"""
Simple tracing test: one agent-turn trace with LLM + MCP (tool, resource, prompt).
Set OPENAI_API_KEY in the environment.
MCP usage shows on: http://localhost:3000/<project_id>/mcp
"""

import os
import time
import intercept

API_KEY = "int_86dde7df-1399-4315-a84a-ca1772fe3133_prod_7f909e83"
BASE_URL = "http://localhost:8080/api/v1"
MCP_SERVER = "tracing-test-server"

intercept.init(
    api_key=API_KEY,
    base_url=BASE_URL,
    environment="development",
    debug=True,
)


# --- MCP spans (metadata keys match server: mcp.server.name, mcp.tool.name, etc.) ---

@intercept.intercept(
    type="mcp_tool",
    name="mcp.tool.search",
    metadata={"mcp.server.name": MCP_SERVER, "mcp.tool.name": "search"},
)
def mcp_search_tool(query: str) -> list[str]:
    """MCP tool: search. Shows under MCP > Tools."""
    time.sleep(0.05)
    return [f"Result 1 for {query}", f"Result 2 for {query}"]


@intercept.intercept(
    type="mcp_tool",
    name="mcp.tool.lookup",
    metadata={"mcp.server.name": MCP_SERVER, "mcp.tool.name": "lookup"},
)
def mcp_lookup_tool(key: str) -> str:
    """MCP tool: lookup. Shows under MCP > Tools."""
    time.sleep(0.03)
    return f"value_for_{key}"


@intercept.intercept(
    type="mcp_tool",
    name="mcp.tool.fetch",
    metadata={"mcp.server.name": MCP_SERVER, "mcp.tool.name": "fetch"},
)
def mcp_fetch_tool(url: str) -> dict:
    """MCP tool: fetch. Shows under MCP > Tools."""
    time.sleep(0.04)
    return {"url": url, "status": 200, "size": 1024}


@intercept.intercept(
    type="mcp_resource",
    name="mcp.resource.read",
    metadata={"mcp.server.name": MCP_SERVER, "mcp.resource.uri": "config://app/settings.json"},
)
def mcp_read_resource() -> str:
    """Simulate MCP resource read. Shows under MCP Overview > Operations by Type > Resources."""
    time.sleep(0.03)
    return '{"theme": "dark", "lang": "en"}'


@intercept.intercept(
    type="mcp_prompt",
    name="mcp.prompt.get",
    metadata={"mcp.server.name": MCP_SERVER, "mcp.prompt.name": "summarize"},
)
def mcp_get_prompt() -> str:
    """Simulate MCP prompt retrieval. Shows under MCP Overview > Operations by Type > Prompts."""
    time.sleep(0.02)
    return "Summarize the following text in one sentence."


@intercept.intercept(name="agent-turn")
def agent_turn(user_message: str) -> str:
    """One trace: 3 MCP tool calls + resource + prompt + LLM. All show in Traces and MCP Overview."""
    results = mcp_search_tool(user_message)
    lookup_val = mcp_lookup_tool("user_prefs")
    _ = mcp_fetch_tool("https://api.example/config")
    _ = mcp_read_resource()
    _ = mcp_get_prompt()
    context = ", ".join(results[:2]) + f" | {lookup_val}"
    response = call_llm(f"Context: {context}\nUser: {user_message}")
    return response.get("content", "")


@intercept.intercept(type="llm", name="openai-chat")
def call_llm(prompt: str) -> dict:
    """Real OpenAI chat call. Records model, tokens, cost on the span."""
    from openai import OpenAI

    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        # No key: mock response, still record tokens/cost on span
        span = intercept.get_current_span()
        if span:
            span.set_model("gpt-4o-mini")
            span.set_tokens(prompt=50, completion=120, total=170)
            span.set_cost(0.0008)
        return {"content": "Set OPENAI_API_KEY to use real OpenAI.", "model": "gpt-4o-mini"}

    client = OpenAI(api_key=api_key)
    resp = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[{"role": "user", "content": prompt}],
        max_tokens=150,
    )
    msg = resp.choices[0].message
    usage = resp.usage

    span = intercept.get_current_span()
    if span and usage:
        span.set_model(resp.model or "gpt-4o-mini")
        span.set_tokens(
            prompt=usage.prompt_tokens,
            completion=usage.completion_tokens,
            total=usage.total_tokens,
        )
        span.set_cost(0.0008)  # example; can compute from model pricing

    return {"content": (msg.content or ""), "model": resp.model}


def main():
    print("Intercept trace test – one agent-turn with LLM")
    print("OPENAI_API_KEY:", "set" if os.environ.get("OPENAI_API_KEY") else "not set (mock response)")
    print()

    # Run inside a session so traces show up under Sessions in the dashboard
    with intercept.session(user_id="tracing-test-app") as session_id:
        print("Session:", session_id)
        out = agent_turn("Say hello in one sentence.")
        print("Response:", out[:200] + ("..." if len(out) > 200 else ""))

    intercept.flush()
    intercept.shutdown()
    project_id = "86dde7df-1399-4315-a84a-ca1772fe3133"
    print("\nDone.")
    print("  Traces:   http://localhost:3000/" + project_id + "/traces")
    print("  Sessions: http://localhost:3000/" + project_id + "/sessions")
    print("  MCP:      http://localhost:3000/" + project_id + "/mcp")


if __name__ == "__main__":
    main()
