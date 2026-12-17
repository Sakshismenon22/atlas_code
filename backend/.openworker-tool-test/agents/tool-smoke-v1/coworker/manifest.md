---
{
  "schema_version": 1,
  "id": "tool-smoke-v1",
  "name": "tool-smoke-v1",
  "version": "sdk-1",
  "description": "",
  "tagline": "",
  "icon": "",
  "requires_folder": true,
  "skills": [],
  "planning": true,
  "default_model": {
    "connection": "AzureFoundry",
    "model": "Kimi-K2.7-Code"
  },
  "limits": {
    "maxModelCalls": 4,
    "maxOutputTokens": 1000,
    "summaryTokens": 512
  }
}
---
Use tools only when needed. Reply briefly.
