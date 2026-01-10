"""
Intercept SDK Demo - Multiple Traces with Deep Nesting (5-6 levels)
"""

import os
import time
import intercept

# Initialize SDK
intercept.init(
    api_key="int_00000000-0000-0000-0000-000000000001_sk_test123",
    base_url="http://localhost:8080/api/v1",
    environment="development",
    debug=True,
)


# ============================================
# LLM CALL FUNCTIONS
# ============================================

@intercept.intercept(type="llm", name="openai-chat")
def call_openai(prompt: str) -> dict:
    """Make an OpenAI API call with token tracking."""
    from openai import OpenAI
    
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        # Return mock response if no API key
        time.sleep(0.05)
        span = intercept.get_current_span()
        if span:
            span.set_model("gpt-4o-mini")
            span.set_tokens(prompt=25, completion=15, total=40)
            span.set_cost(0.0001)
        return {
            "content": "Mock response for: " + prompt[:30],
            "tokens": {"prompt": 25, "completion": 15, "total": 40}
        }
    
    client = OpenAI(api_key=api_key)
    response = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[
            {"role": "system", "content": "You are a helpful assistant."},
            {"role": "user", "content": prompt}
        ],
        max_tokens=100,
    )
    
    span = intercept.get_current_span()
    if span:
        span.set_model("gpt-4o-mini")
        span.set_tokens(
            prompt=response.usage.prompt_tokens,
            completion=response.usage.completion_tokens,
            total=response.usage.total_tokens,
        )

    return {
        "content": response.choices[0].message.content,
        "tokens": {
            "prompt": response.usage.prompt_tokens,
            "completion": response.usage.completion_tokens,
            "total": response.usage.total_tokens,
        }
    }


@intercept.intercept(type="llm", name="claude-chat")
def call_claude(prompt: str) -> dict:
    """Simulated Claude API call."""
    time.sleep(0.03)
    span = intercept.get_current_span()
    if span:
        span.set_model("claude-3-sonnet")
        span.set_tokens(prompt=30, completion=20, total=50)
        span.set_cost(0.00015)
    return {"content": "Claude mock response", "tokens": {"total": 50}}


# ============================================
# DEPTH 6 - Deepest level functions
# ============================================

@intercept.intercept(type="tool", name="database-query")
def execute_query(query: str) -> dict:
    """Depth 6: Execute a database query."""
    time.sleep(0.02)
    return {"rows": 42, "query": query}


@intercept.intercept(type="tool", name="cache-lookup")
def cache_lookup(key: str) -> dict:
    """Depth 6: Look up value in cache."""
    time.sleep(0.01)
    return {"hit": True, "value": f"cached_{key}"}


# ============================================
# DEPTH 5 - Data processing functions
# ============================================

@intercept.intercept(name="fetch-user-data")
def fetch_user_data(user_id: str) -> dict:
    """Depth 5: Fetch user data from database."""
    time.sleep(0.02)
    db_result = execute_query(f"SELECT * FROM users WHERE id = '{user_id}'")
    cache_result = cache_lookup(f"user:{user_id}")
    return {"user_id": user_id, "db": db_result, "cache": cache_result}


@intercept.intercept(name="fetch-product-data")
def fetch_product_data(product_id: str) -> dict:
    """Depth 5: Fetch product data."""
    time.sleep(0.02)
    db_result = execute_query(f"SELECT * FROM products WHERE id = '{product_id}'")
    return {"product_id": product_id, "data": db_result}


# ============================================
# DEPTH 4 - Business logic functions
# ============================================

@intercept.intercept(name="process-user-request")
def process_user_request(request: dict) -> dict:
    """Depth 4: Process user request with data fetching."""
    time.sleep(0.03)
    user_data = fetch_user_data(request.get("user_id", "u123"))
    
    # Make an LLM call at depth 4
    llm_response = call_claude(f"Analyze user: {user_data}")
    
    return {"user": user_data, "analysis": llm_response}


@intercept.intercept(name="calculate-recommendation")
def calculate_recommendation(user_id: str) -> dict:
    """Depth 4: Calculate product recommendations."""
    time.sleep(0.02)
    user_data = fetch_user_data(user_id)
    product_data = fetch_product_data("prod_001")
    return {"recommendations": ["item1", "item2"], "based_on": user_data}


# ============================================
# DEPTH 3 - Service layer functions
# ============================================

@intercept.intercept(name="user-service")
def user_service(action: str, data: dict) -> dict:
    """Depth 3: User service layer."""
    time.sleep(0.02)
    
    if action == "analyze":
        result = process_user_request(data)
    else:
        result = calculate_recommendation(data.get("user_id", "u123"))
    
    return {"action": action, "result": result}


@intercept.intercept(name="recommendation-service")
def recommendation_service(user_id: str) -> dict:
    """Depth 3: Recommendation service."""
    time.sleep(0.02)
    recommendations = calculate_recommendation(user_id)
    
    # Add LLM enhancement
    llm_result = call_openai(f"Enhance recommendations for user {user_id}")
    
    return {"recommendations": recommendations, "enhanced": llm_result}


# ============================================
# DEPTH 2 - Controller/Handler functions
# ============================================

@intercept.intercept(name="api-handler")
def api_handler(endpoint: str, payload: dict) -> dict:
    """Depth 2: API endpoint handler."""
    time.sleep(0.02)
    
    if endpoint == "/users/analyze":
        result = user_service("analyze", payload)
    elif endpoint == "/recommendations":
        result = recommendation_service(payload.get("user_id", "u456"))
    else:
        result = {"error": "Unknown endpoint"}
    
    return {"endpoint": endpoint, "response": result}


@intercept.intercept(name="webhook-handler")
def webhook_handler(event: dict) -> dict:
    """Depth 2: Webhook event handler."""
    time.sleep(0.02)
    
    # Process webhook with LLM
    llm_analysis = call_openai(f"Analyze webhook event: {event.get('type')}")
    user_result = user_service("process", event)
    
    return {"event": event, "analysis": llm_analysis, "processed": user_result}


# ============================================
# DEPTH 1 - Top-level trace functions (ROOT)
# ============================================

@intercept.intercept(name="trace-1-user-analysis")
def trace_user_analysis(user_id: str) -> dict:
    """TRACE 1: Complete user analysis flow (depth 6)."""
    time.sleep(0.05)
    
    # Call LLM at root level
    initial_analysis = call_openai(f"Initial analysis for user {user_id}")
    
    # Go through API handler (depth chain begins)
    api_result = api_handler("/users/analyze", {"user_id": user_id})
    
    return {
        "trace": "user-analysis",
        "user_id": user_id,
        "initial": initial_analysis,
        "result": api_result
    }


@intercept.intercept(name="trace-2-recommendation-flow")
def trace_recommendation_flow(user_id: str) -> dict:
    """TRACE 2: Product recommendation flow (depth 6)."""
    time.sleep(0.05)
    
    api_result = api_handler("/recommendations", {"user_id": user_id})
    
    # Additional LLM call
    summary = call_claude(f"Summarize recommendations for {user_id}")
    
    return {
        "trace": "recommendation-flow",
        "result": api_result,
        "summary": summary
    }


@intercept.intercept(name="trace-3-webhook-processing")
def trace_webhook_processing(event_type: str) -> dict:
    """TRACE 3: Webhook event processing (depth 6)."""
    time.sleep(0.05)
    
    webhook_result = webhook_handler({
        "type": event_type,
        "user_id": "webhook_user",
        "data": {"amount": 99.99}
    })
    
    return {
        "trace": "webhook-processing",
        "event_type": event_type,
        "result": webhook_result
    }


@intercept.intercept(name="trace-4-batch-operation")
def trace_batch_operation(items: list) -> dict:
    """TRACE 4: Batch processing with multiple parallel-like operations."""
    time.sleep(0.05)
    
    results = []
    for i, item in enumerate(items):
        # Each item goes through the full depth
        user_result = user_service("process", {"user_id": f"batch_user_{i}", "item": item})
        results.append(user_result)
    
    # Final LLM aggregation
    final_summary = call_openai(f"Summarize batch of {len(items)} items")
    
    return {
        "trace": "batch-operation",
        "items_processed": len(items),
        "results": results,
        "summary": final_summary
    }


# ============================================
# MAIN EXECUTION
# ============================================

if __name__ == "__main__":
    print("🔍 Intercept SDK Demo - Multiple Traces with Deep Nesting\n")
    print("Creating 4 traces with depth 5-6 each...\n")
    
    # TRACE 1: User Analysis (depth 6)
    print("📊 Trace 1: User Analysis Flow")
    result1 = trace_user_analysis("user_12345")
    print(f"   → Completed: {result1['trace']}\n")
    
    # TRACE 2: Recommendation Flow (depth 6)
    print("🎯 Trace 2: Recommendation Flow")
    result2 = trace_recommendation_flow("user_67890")
    print(f"   → Completed: {result2['trace']}\n")
    
    # TRACE 3: Webhook Processing (depth 6)
    print("🔔 Trace 3: Webhook Processing")
    result3 = trace_webhook_processing("purchase_completed")
    print(f"   → Completed: {result3['trace']}\n")
    
    # TRACE 4: Batch Operation (depth 6, multiple branches)
    print("📦 Trace 4: Batch Operation")
    result4 = trace_batch_operation(["item_a", "item_b", "item_c"])
    print(f"   → Completed: {result4['trace']} ({result4['items_processed']} items)\n")

    # Flush and shutdown
    print("💾 Flushing data to server...")
    intercept.flush()
    intercept.shutdown()
    
    print("\n✅ Created 4 traces with 5-6 depth levels each!")
    print("📈 Check dashboard at http://localhost:3000")
