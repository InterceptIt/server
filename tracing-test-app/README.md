# Tracing test app

Simple application that sends traces to the Intercept server using the project API key so you can verify tracing in the dashboard.

**API key:** `int_6176f0fc-bbec-4fb0-9ae1-c8a828b4aeaa_prod_7c764245`  
**Project ID:** `6176f0fc-bbec-4fb0-9ae1-c8a828b4aeaa`

## Prerequisites

- Python 3.9+
- Intercept server running at `http://localhost:8080`
- Intercept Python SDK (installed from the repo)

## Setup

From the **OSS repo root** (parent of `server` and `python-sdk`):

```bash
cd server/tracing-test-app
pip install -r requirements.txt
```

If you are already in `server/tracing-test-app` and `python-sdk` is at `../../python-sdk`, the same command works. Otherwise edit `requirements.txt` so the path to `python-sdk` is correct.

## Run

```bash
python app.py
```

This will:

1. Send a few **standalone traces** (no session).
2. Send traces inside a **session** (grouped under one session).
3. Flush and shutdown the SDK.

## View traces

- **Traces:** http://localhost:3000/6176f0fc-bbec-4fb0-9ae1-c8a828b4aeaa/traces  
- **Sessions:** http://localhost:3000/6176f0fc-bbec-4fb0-9ae1-c8a828b4aeaa/sessions  

Ensure the server (`http://localhost:8080`) and dashboard (`http://localhost:3000`) are running before viewing.
