import os



import httpx


def configured():
    return bool(os.getenv("CORPORATE_AI_URL") and os.getenv("CORPORATE_AI_MODEL"))

def completion(system, text, schema=None):
    if not configured(): raise RuntimeError("NOT_CONFIGURED")
    payload = {"model": os.environ["CORPORATE_AI_MODEL"],
               "messages": [{"role": "system", "content": system}, {"role": "user", "content": text}], "temperature": 0,
               "max_tokens": 600}
    if schema: payload["response_format"] = {"type": "json_schema",
                                             "json_schema": {"name": "classification", "schema": schema}}
    headers = {"Authorization": "Bearer " + os.environ["AI_TOKEN"]} if os.getenv("AI_TOKEN") else {}
    with httpx.Client(timeout=25, trust_env=False) as client:
        response = client.post(os.environ["CORPORATE_AI_URL"].rstrip("/") + "/chat/completions", headers=headers,
                               json=payload)
        response.raise_for_status()
        return response.json()["choices"][0]["message"]["content"]
