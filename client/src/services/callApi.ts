import type { DirectoryUser, IceServerConfig } from "../types/call";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim();

export async function searchUsers(query: string): Promise<DirectoryUser[]> {
  const params = new URLSearchParams({ q: query.trim() });
  const response = await fetch(`${API_BASE_URL}/api/users/search?${params}`, {
    method: "GET",
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error("Could not load users. Please try again.");
  }

  return (await response.json()) as DirectoryUser[];
}

export async function fetchIceServers(): Promise<RTCIceServer[]> {
  const response = await fetch(`${API_BASE_URL}/api/calls/ice-servers`, {
    method: "GET",
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error("Could not load call network configuration.");
  }

  const data = (await response.json()) as { ice_servers: IceServerConfig[] };

  return data.ice_servers.map((server) => {
    const config: RTCIceServer = { urls: server.urls };
    if (server.username && server.credential) {
      config.username = server.username;
      config.credential = server.credential;
    }
    return config;
  });
}
