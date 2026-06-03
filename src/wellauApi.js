const API_BASE_URL = "https://wellau.com/api/v1";

export function unwrapApiResponse(payload) {
  if (payload && typeof payload === "object" && "code" in payload && "data" in payload) {
    if (payload.code === 0) {
      return payload.data;
    }
    throw new Error(payload.message || "Wellau API 返回错误");
  }
  return payload;
}

export async function requestWellau(path, { token, method = "GET", body } = {}) {
  const headers = {
    "Content-Type": "application/json"
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `HTTP ${response.status}`);
  }

  return unwrapApiResponse(payload);
}

export async function listKeysByPlatform(token, platforms) {
  const platformSet = new Set(Array.isArray(platforms) ? platforms : [platforms]);
  const pageSize = 100;
  const items = [];

  for (let page = 1; page <= 100; page += 1) {
    const data = await requestWellau(`/keys?page=${page}&page_size=${pageSize}&sort_by=created_at&sort_order=desc`, { token });
    const pageItems = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
    items.push(...pageItems);

    if (Array.isArray(data) || pageItems.length < pageSize || (data?.pages && page >= data.pages)) {
      break;
    }
  }

  return items.filter((item) => item?.key && item?.status === "active" && platformSet.has(item?.group?.platform));
}

export async function listOpenAIKeys(token) {
  return listKeysByPlatform(token, "openai");
}

export async function listAnthropicKeys(token) {
  return listKeysByPlatform(token, ["anthropic", "claude"]);
}
